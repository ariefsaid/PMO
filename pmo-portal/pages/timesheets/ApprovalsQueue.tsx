import { useDecisionSuccess, useQueueReasonCopy } from '@/src/components/blocks/decisionOutcomeContext';
import { DecisionBar } from '@/src/components/blocks/DecisionBar';
import { useDecisionEvidenceBlocked } from '@/src/components/blocks/decisionBarContext';
import { InlinePreviewPanel } from '@/src/components/blocks/InlinePreviewPanel';
import { WeekHoursTable } from './WeekHoursTable';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { timesheetRowKey } from '@/src/lib/timesheet-edit';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ApprovalRow } from '@/src/components/blocks/ApprovalRow';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import type { TimesheetDay, TimesheetGridRow } from '@/src/components/blocks/TimesheetGrid';
import { ConfirmDialog, ReasonDialog } from '@/src/components/blocks/dialogs';
import { Card } from '@/src/components/blocks/Card';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { TimesheetStatus } from '../../types';
import { usePermission } from '@/src/auth/usePermission';
import { useTimesheetsAwaitingApproval, useTimesheetMutations } from '@/src/hooks/useTimesheetApproval';
import { timesheetActions } from '@/src/lib/db/timesheetTransition';
import { TimesheetBulkControls, useTimesheetBulkApprove, weekLabel as bulkWeekLabel } from './TimesheetBulkApprove';
import type { TimesheetAwaitingApproval } from '@/src/lib/db/timesheetTransition';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { statusLabel } from '@/src/lib/status/statusMap';
import { formatNumberExact, formatWeekday } from '@/src/lib/format';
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
 * OE08R01-001 — the one individual approve/return controller, shared by the queue and the preview.
 * Each component keeps its OWN instance (independent `pending` slot and current loading behavior);
 * the flow itself — the confirm copy, the mutation choice, the success/error toasts — exists once.
 */
function useApprovalDecision(onDecided?: () => string | void, blocked = false, isIdBlocked?: (id: string) => boolean) {
  const { t } = useTranslation(['common', 'timesheets']);
  const { approve, reject } = useTimesheetMutations();
  const { toast } = useToast();
  const decided = useDecisionSuccess();
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const pendingBlocked = blocked || Boolean(pending && isIdBlocked?.(pending.id));
  useEffect(() => { if (pendingBlocked) { setPending(null); setDecisionError(null); } }, [pendingBlocked]);

  const request = (kind: PendingApproval['kind'], id: string, name: string) => {
    setDecisionError(null);
    if (kind === 'return') safeTrack(() => trackJobStarted('PM-3')); // the reason dialog opens
    setPending({ kind, id, name });
  };
  const cancel = () => { setPending(null); setDecisionError(null); };

  const commit = async (reason?: string) => {
    if (!pending || blocked || isIdBlocked?.(pending.id)) return;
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

  // The SAME mutation instances `commit` drives, exported so the queue rows and preview buttons
  // show the in-flight state (two `useTimesheetMutations()` calls would create two instances and
  // the buttons would never spin).
  return { pending, request, cancel, commit, commitLoading, decisionError, approve, reject };
}

/** OE08R01-001 — the shared approve/return confirmation, rendered by both placements. */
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
                <span className="tabular font-medium text-foreground">{total === null ? '—' : formatNumberExact(total)} {total === null ? '' : t('approvals.bulk.hoursUnit', 'h')}</span>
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

/**
 * The manager/admin approval queue — the Timesheets "Approvals queue" toggle body,
 * and the timesheet section of the `/approvals` inbox.
 */
export const ApprovalsQueue: React.FC = () => {
  const { t } = useTranslation(['common', 'timesheets']);
  const { data: queue, isPending, isError, refetch } = useTimesheetsAwaitingApproval();
  const sourceUnavailable = isPending || isError || !Array.isArray(queue);
  const decision = useApprovalDecision(undefined, sourceUnavailable, (id) => !queue?.some((sheet) => sheet.id === id && Array.isArray(sheet.entries)));
  const { approve, reject } = decision;
  const may = usePermission();
  const isApprover = may('transition', 'approval');

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const sheets = useMemo(() => sourceUnavailable ? [] : queue ?? [], [queue, sourceUnavailable]);
  const bulk = useTimesheetBulkApprove(sheets);
  const { selecting, selected, approvableIds } = bulk;
  // CF-AP-4 starts once per visit: the queue shows with at least one waiting sheet.
  const apStarted = useRef(false);
  const hasWaitingSheet = sheets.length > 0;
  useEffect(() => {
    if (!hasWaitingSheet || apStarted.current) return;
    apStarted.current = true;
    safeTrack(() => trackJobStarted('CF-AP-4'));
  }, [hasWaitingSheet]);

  if (isPending) {
    return (
      <ListState variant="loading" shape="table" rows={4} framed frameTestId="approvals-loading" />
    );
  }

  if (isError) {
    return (
      <ListState
        variant="error"
        title={t('timesheets:approvalQueue.loadError', 'The approval queue could not be loaded.')}
        sub={t('timesheets:approvalQueue.loadErrorSub', 'Something went wrong fetching timesheets awaiting your approval.')}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2.5">
        <h2 className="text-sm font-semibold">{t('timesheets:approvalQueue.heading', 'Team approvals queue')}</h2>
        <span className="flex-1" />
        {sheets.length > 0 && (
          <StatusPill variant="overdue" aria-label={t('timesheets:approvalQueue.awaiting', '{{total}} awaiting you', { total: formatNumberExact(sheets.length) })}>
            {t('timesheets:approvalQueue.awaiting', '{{total}} awaiting you', { total: formatNumberExact(sheets.length) })}
          </StatusPill>
        )}
        <TimesheetBulkControls controller={bulk} sheets={sheets} />
      </div>

      {sheets.length === 0 ? (
        <div data-testid="approvals-empty">
          <ListState
            variant="empty"
            icon="check"
            title={t('timesheets:approvalQueue.empty', 'Nothing awaiting you')}
          />
        </div>
      ) : (
        <div>
          {sheets.map((sheet) => {
            const evidenceMissing = !Array.isArray(sheet.entries);
            const total = evidenceMissing ? null : sumHours(sheet);
            const actions = timesheetActions(sheet.status as TimesheetStatus, false, isApprover);
            const name = sheet.owner?.full_name ?? t('approvals.unknownOwner', 'Unknown');
            const isExpanded = expanded.has(sheet.id);
            const panelId = `ts-breakdown-${sheet.id}`;
            const canSelect = approvableIds.has(sheet.id);
            return (
              <div key={sheet.id} data-week-start={sheet.week_start_date}>
                <ApprovalRow
                  name={name}
                  subtitle={<span>{bulkWeekLabel(sheet.week_start_date, t)} · <span className="tabular">{total === null ? '—' : formatNumberExact(total)}</span> {total === null ? '' : t('approvals.bulk.hoursUnit', 'h')}</span>}
                  onActivate={() => toggleExpanded(sheet.id)}
                  status={<StatusPill record="timesheet" state={sheet.status} />}
                  disclosure={
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-expanded={isExpanded}
                      aria-controls={panelId}
                      aria-label={t('timesheets:approvalQueue.showHours', 'Show hours for {{name}}', { name })}
                      onClick={() => toggleExpanded(sheet.id)}
                      className={
                        isExpanded
                          ? '[&_svg]:rotate-90 [&_svg]:transition-transform'
                          : '[&_svg]:transition-transform'
                      }
                    >
                      <Icon name="chev" />
                    </Button>
                  }
                >
                  {canSelect && (
                    <Checkbox
                      checked={selected.has(sheet.id)}
                      onChange={() => bulk.toggleSelected(sheet.id)}
                      disabled={bulk.running}
                      label={t('approvals.bulk.rowSelect', "Select {{owner}}'s {{week}}", { owner: name, week: bulkWeekLabel(sheet.week_start_date, t) })}
                    />
                  )}
                  {actions.reject && !selecting && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => decision.request('return', sheet.id, name)}
                      loading={reject.isPending}
                      disabled={evidenceMissing}
                    >
                      {t('timesheets:approvalQueue.return', 'Return')}
                    </Button>
                  )}
                  {actions.approve && !selecting && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => decision.request('approve', sheet.id, name)}
                      loading={approve.isPending}
                      disabled={evidenceMissing}
                    >
                      <Icon name="check" />
                      {t('timesheets:approvalQueue.approve', 'Approve')}
                    </Button>
                  )}
                </ApprovalRow>

                {isExpanded && (
                  <InlinePreviewPanel compact id={panelId}>
                    <TimesheetApprovalPreview sheet={sheet} surface="inline" onRetryEvidence={() => void refetch()} />
                  </InlinePreviewPanel>
                )}
              </div>
            );
          })}
        </div>
      )}

      {decision.pending && (
        <ApprovalDecisionConfirm
          pending={decision.pending}
          loading={decision.commitLoading}
          error={decision.decisionError}
          onCancel={decision.cancel}
          onConfirm={(reason) => decision.commit(reason)}
        />
      )}


    </Card>
  );
};
