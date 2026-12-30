import { useDecisionSuccess, useQueueReasonCopy } from '@/src/components/blocks/decisionOutcomeContext';
import { DecisionBar } from '@/src/components/blocks/DecisionBar';
import { useDecisionEvidenceBlocked } from '@/src/components/blocks/decisionBarContext';
import { WeekHoursTable } from './WeekHoursTable';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { timesheetRowKey } from '@/src/lib/timesheet-edit';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { TimesheetDay, TimesheetGridRow } from '@/src/components/blocks/TimesheetGrid';
import { ConfirmDialog, ReasonDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { TimesheetStatus } from '../../types';
import { usePermission } from '@/src/auth/usePermission';
import { useTimesheetMutations } from '@/src/hooks/useTimesheetApproval';
import { timesheetActions } from '@/src/lib/db/timesheetTransition';
import { weekLabel as bulkWeekLabel } from './TimesheetBulkApprove';
import type { TimesheetAwaitingApproval } from '@/src/lib/db/timesheetTransition';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { statusLabel } from '@/src/lib/status/statusMap';
import { formatNumberMax2, formatWeekday } from '@/src/lib/format';
import { safeTrack, trackJobStarted } from '@/src/lib/analytics';

/** Sum a sheet's entry hours (entries are number-normalised at the DAL boundary). */
function sumHours(sheet: TimesheetAwaitingApproval): number {
  return sheet.entries.reduce((sum, e) => sum + e.hours, 0);
}

function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

function buildGrid(sheet: TimesheetAwaitingApproval, t: TFunction): { days: TimesheetDay[]; rows: TimesheetGridRow[] } {
  const [y, m, d] = sheet.week_start_date.split('-').map(Number);
  const weekStart = new Date(y, (m ?? 1) - 1, d ?? 1);
  const weekDates = Array.from({ length: 7 }).map((_, i) => {
    const dt = new Date(weekStart);
    dt.setDate(dt.getDate() + i);
    return dt;
  });
  const dateStrings = weekDates.map(isoDate);

  const days: TimesheetDay[] = weekDates.map((dt) => {
    const dow = dt.getDay();
    return {
      label: formatWeekday(dt),
      dateNum: String(dt.getDate()),
      weekend: dow === 0 || dow === 6,
    };
  });

  const map = new Map<string, TimesheetGridRow>();
  for (const e of sheet.entries) {
    const key = timesheetRowKey(e.project_id, e.work_order_id, e.discipline_id);
    let row = map.get(key);
    if (!row) {
      row = {
        id: key,
        projectId: e.project_id,
        ...(e.discipline?.name ? { disciplineLabel: e.discipline.name } : {}),
        ...(e.work_order ? { workOrderLabel: [e.work_order.wo_number, e.work_order.title].filter(Boolean).join(' · ') } : {}),
        project: e.project ? projectDisplayName(e.project) : t('timesheets:approvalQueue.unknownProject', 'Unknown Project'),
        projectLegalName: e.project?.name,
        code: e.project?.code ?? null,
        hours: [0, 0, 0, 0, 0, 0, 0],
      };
      map.set(key, row);
    }
    const dayIdx = dateStrings.indexOf(e.entry_date);
    if (dayIdx >= 0) row.hours[dayIdx] += e.hours;
  }
  const rows = Array.from(map.values()).sort((a, b) => a.project.localeCompare(b.project));
  return { days, rows };
}

type PendingApproval = { kind: 'approve' | 'return'; id: string; name: string };

/**
 * OE08R01-001 — the one individual approve/return controller behind the preview: the confirm copy,
 * the mutation choice and the success/error toasts.
 */
function useApprovalDecision(onDecided?: () => string | void, blocked = false) {
  const { t } = useTranslation(['common', 'timesheets']);
  const { approve, reject } = useTimesheetMutations();
  const { toast } = useToast();
  const decided = useDecisionSuccess();
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  useEffect(() => { if (blocked) { setPending(null); setDecisionError(null); } }, [blocked]);

  const request = (kind: PendingApproval['kind'], id: string, name: string) => {
    setDecisionError(null);
    if (kind === 'return') safeTrack(() => trackJobStarted('PM-3')); // the reason dialog opens
    setPending({ kind, id, name });
  };
  const cancel = () => { setPending(null); setDecisionError(null); };

  const commit = async (reason?: string) => {
    if (!pending || blocked) return;
    setDecisionError(null);
    const mutation = pending.kind === 'approve' ? approve : reject;
    const okHeadline = pending.kind === 'approve'
      ? t('timesheets:approvalQueue.approved', 'Timesheet approved')
      : statusLabel('timesheet', 'Rejected', t);
    const okDetail =
      pending.kind === 'approve'
        ? t('timesheets:approvalQueue.approvedDetail', "{{name}}'s week approved", { name: pending.name })
        : t('timesheets:approvalQueue.returnedDetail', 'Sent back to {{name}} for changes', { name: pending.name });
    // The reason rides in the transition's `notes`; the server stores it as the timesheet's rejection reason and sends it to the person.
    try {
      await mutation.mutateAsync(
        pending.kind === 'return' ? { id: pending.id, notes: reason } : { id: pending.id },
      );
      setPending(null);
      const nextTitle = onDecided?.();
      decided(okHeadline, nextTitle ? `${okDetail}. ${t('timesheets:approvalQueue.nextItem', 'Next: {{title}}', { title: nextTitle })}` : okDetail);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setDecisionError(detail ? joinSentences(headline, detail) : headline);
      toast(headline, detail, 'warning');
    }
  };

  const commitLoading = pending ? (pending.kind === 'approve' ? approve.isPending : reject.isPending) : false;

  // The SAME mutation instances `commit` drives, exported so the preview buttons
  // show the in-flight state (two `useTimesheetMutations()` calls would create two instances and
  // the buttons would never spin).
  return { pending, request, cancel, commit, commitLoading, decisionError, approve, reject };
}

/** OE08R01-001 — the approve/return confirmation. */
const ApprovalDecisionConfirm: React.FC<{
  pending: PendingApproval;
  loading: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (reason?: string) => void | Promise<void>;
}> = ({ pending, loading, error, onCancel, onConfirm }) => {
  const { t } = useTranslation(['common', 'timesheets']);
  const reasonCopy = useQueueReasonCopy('return', pending.name);
  if (pending.kind === 'return') {
    return (
      <ReasonDialog
        open
        kind="return"
        actionsInlineOnMobile
        {...reasonCopy}
        subject={t('timesheets:approvalQueue.returnSubject', "{{name}}'s timesheet", { name: pending.name })}
        loading={loading}
        error={error}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
  }
  return (
    <ConfirmDialog
      open
      tone="default"
      title={t('timesheets:approvalQueue.approveTitle', "Approve {{name}}'s week?", { name: pending.name })}
      description={t('timesheets:approvalQueue.approveDescription', "This approves {{name}}'s submitted week. You can't approve your own timesheet — separation of duties is enforced.", { name: pending.name })}
      confirmLabel={t('timesheets:approvalQueue.approve', 'Approve')}
      loading={loading}
      error={error}
      onCancel={onCancel}
      onConfirm={() => onConfirm()}
    />
  );
};

export interface TimesheetApprovalPreviewProps {
  sheet: TimesheetAwaitingApproval;
  surface?: 'panel' | 'inline';
  eligibleFromQueue?: boolean;
  /** The approvals queue already shows the shared evidence header, so the preview skips its own. */
  headerShown?: boolean;
  onDecided?: () => string | void;
  viewerId?: string;
  onRetryEvidence: () => void;
}

export const TimesheetApprovalPreview: React.FC<TimesheetApprovalPreviewProps> = ({
  sheet,
  surface = 'panel',
  eligibleFromQueue = false,
  headerShown = false,
  onDecided,
  viewerId,
  onRetryEvidence,
}) => {
  const { t } = useTranslation(['common', 'timesheets']);
  const evidenceMissing = !Array.isArray(sheet.entries);
  const sourceBlocked = useDecisionEvidenceBlocked();
  const decision = useApprovalDecision(onDecided, evidenceMissing || sourceBlocked);
  const { approve, reject } = decision;
  const may = usePermission();
  const isApprover = eligibleFromQueue || may('transition', 'approval');
  const actions = timesheetActions(sheet.status as TimesheetStatus, false, isApprover);
  const total = evidenceMissing ? null : sumHours(sheet);
  const name = sheet.owner?.full_name ?? t('approvals.unknownOwner', 'Unknown');
  const { days, rows } = buildGrid(evidenceMissing ? { ...sheet, entries: [] } : sheet, t);
  const isInline = surface === 'inline';
  const ownSheet = Boolean(viewerId && sheet.user_id === viewerId);

  // OE08R01-002 — the approve/return buttons are built once; the panel and inline wrappers
  // below place the SAME element, preserving each surface's styles.
  const actionButtons = (
    <>
      {actions.reject && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => decision.request('return', sheet.id, name)}
          loading={reject.isPending}
          disabled={ownSheet || evidenceMissing || sourceBlocked}
        >
          {t('timesheets:approvalQueue.return', 'Return')}
        </Button>
      )}
      {actions.approve && (
        <Button
          variant="primary"
          size="sm"
          onClick={() => decision.request('approve', sheet.id, name)}
          loading={approve.isPending}
          disabled={ownSheet || evidenceMissing || sourceBlocked}
        >
          <Icon name="check" />
          {t('timesheets:approvalQueue.approve', 'Approve')}
        </Button>
      )}
    </>
  );
  const hasDecisionActions = Boolean(actions.approve || actions.reject);

  return (
    <>
      <div className={isInline ? 'space-y-2.5' : 'flex h-full flex-col'}>
        {ownSheet && <p role="status" className="text-control text-muted-foreground">{t('timesheets:approvalQueue.ownSheet', 'You submitted this timesheet. Another user must approve it.')}</p>}
        {!headerShown && (
        <div className={isInline ? undefined : 'border-b border-border pb-4'}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-control text-muted-foreground">
                <span>{bulkWeekLabel(sheet.week_start_date, t)}</span>
                <span className="tabular font-medium text-foreground">{total === null ? '—' : formatNumberMax2(total)} {total === null ? '' : t('approvals.bulk.hoursUnit', 'h')}</span>
                <StatusPill record="timesheet" state={sheet.status} />
              </div>
              <h2 className="text-lg font-semibold tracking-[-0.01em]">{name}</h2>
            </div>
          </div>
        </div>
        )}

        <div className={isInline ? undefined : 'min-h-0 flex-1 overflow-y-auto pt-4'}>
          {evidenceMissing ? <ListState variant="error" title={t('timesheets:approvalQueue.evidenceFailure', 'Decision evidence could not be loaded.')} onRetry={onRetryEvidence} /> : rows.length === 0 ? (
            <p className="px-2 py-3 text-control text-muted-foreground">{t('timesheets:approvalQueue.noHours', 'No hours recorded for this week.')}</p>
          ) : (
            <WeekHoursTable days={days} rows={rows} />
          )}
        </div>

        {hasDecisionActions && (
          <DecisionBar><div role="group" aria-label={t('timesheets:approvalQueue.decisionFor', 'Decision for {{name}}', { name })} className="flex w-full flex-wrap items-center justify-end gap-2">{evidenceMissing && <span className="text-control text-muted-foreground">{t('timesheets:approvalQueue.evidenceNotLoaded', 'Evidence has not loaded.')}</span>}{actionButtons}</div></DecisionBar>
        )}
      </div>

      {decision.pending && (
        <ApprovalDecisionConfirm
          pending={decision.pending}
          loading={decision.commitLoading}
          error={decision.decisionError}
          onCancel={decision.cancel}
          onConfirm={(reason) => decision.commit(reason)}
        />
      )}
    </>
  );
};
