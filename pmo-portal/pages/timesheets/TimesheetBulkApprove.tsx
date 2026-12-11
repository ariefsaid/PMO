/* Shared controller and controls intentionally live together so responsive queues cannot diverge. */
/* eslint-disable react-refresh/only-export-components */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { usePermission } from '@/src/auth/usePermission';
import { useTimesheetMutations } from '@/src/hooks/useTimesheetApproval';
import { timesheetActions, type TimesheetAwaitingApproval } from '@/src/lib/db/timesheetTransition';
import { TimesheetStatus } from '../../types';
import { formatDay, formatNumberExact } from '@/src/lib/format';

export type BulkController = ReturnType<typeof useTimesheetBulkApprove>;

/** The one week label for every approvals surface — translated, never duplicated per view. */
export function weekLabel(weekStart: string, t: TFunction): string {
  const [y, m, d] = weekStart.split('-').map(Number);
  return `${t('approvals.weekOf', 'Week of')} ${formatDay(new Date(y, (m ?? 1) - 1, d ?? 1))}`;
}

export function useTimesheetBulkApprove(sheets: TimesheetAwaitingApproval[], eligibleFromQueue = false) {
  const { t } = useTranslation();
  const { approve, settleBatch } = useTimesheetMutations();
  const { toast } = useToast();
  const may = usePermission();
  const isApprover = eligibleFromQueue || may('transition', 'approval');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [failedIds, setFailedIds] = useState<string[]>([]);

  const approvableIds = useMemo(
    () => new Set(sheets.filter((sheet) => timesheetActions(sheet.status as TimesheetStatus, false, isApprover).approve).map((sheet) => sheet.id)),
    [sheets, isApprover],
  );
  const effectiveSelected = useMemo(
    () => new Set([...selected].filter((id) => approvableIds.has(id))),
    [selected, approvableIds],
  );
  useEffect(() => {
    setSelected((previous) => {
      const next = new Set([...previous].filter((id) => approvableIds.has(id)));
      return next.size === previous.size ? previous : next;
    });
  }, [approvableIds]);
  useEffect(() => {
    if (confirmOpen && effectiveSelected.size === 0) setConfirmOpen(false);
  }, [confirmOpen, effectiveSelected]);
  const allSelected = approvableIds.size > 0 && effectiveSelected.size === approvableIds.size;
  const someSelected = effectiveSelected.size > 0 && !allSelected;
  const exitSelection = () => {
    setSelecting(false);
    setSelected(new Set());
    setFailedIds([]);
  };
  const toggleSelected = (id: string) => setSelected((previous) => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleSelectAll = () => setSelected(effectiveSelected.size > 0 ? new Set() : new Set(approvableIds));
  const commit = async () => {
    const ids = sheets.filter((sheet) => effectiveSelected.has(sheet.id)).map((sheet) => sheet.id);
    if (ids.length === 0) { setConfirmOpen(false); return; }
    setRunning(true);
    const results = await Promise.allSettled(ids.map((id) => approve.mutateAsync({ id, batch: true })));
    const okIds = ids.filter((_, i) => results[i].status === 'fulfilled');
    const failedNow = ids.filter((_, i) => results[i].status === 'rejected');
    const ok = okIds.length;
    const failed = failedNow.length;
    try {
      await settleBatch(okIds);
    } catch {
      // Cache refresh is best-effort; the outcome toast below must still show.
    } finally {
      setRunning(false);
      setConfirmOpen(false);
    }
    if (failed === 0) exitSelection();
    else {
      // Keep only the failed weeks selected so one more Approve retries them, not the successes.
      setFailedIds(failedNow);
      setSelected(new Set(failedNow));
    }
    if (failed === 0) {
      toast(
        t('approvals.bulk.toast.allOk.headline', 'Timesheets approved'),
        t('approvals.bulk.toast.allOk.detail', '{{count}} approved', { count: ok }),
        'success',
      );
    } else if (ok === 0) {
      toast(
        t('approvals.bulk.toast.noneOk.headline', "Couldn't approve"),
        t('approvals.bulk.toast.noneOk.detail', '{{count}} failed (separation of duties or stale)', { count: failed }),
        'warning',
      );
    } else {
      toast(
        t('approvals.bulk.toast.partial.headline', 'Partially approved'),
        t('approvals.bulk.toast.partial.detail', '{{ok}} approved, {{failed}} failed (separation of duties or stale)', { ok, failed }),
        'warning',
      );
    }
  };
  return { total: sheets.length, selecting, setSelecting, selected, effectiveSelected, approvableIds, allSelected, someSelected, failedIds, toggleSelected, toggleSelectAll, exitSelection, confirmOpen, setConfirmOpen, running, commit };
}

export function TimesheetBulkSelect({ controller }: { controller: BulkController }) {
  const { t } = useTranslation();
  if (!controller.approvableIds.size || controller.selecting) return null;
  return (
    <Button variant="outline" size="sm" onClick={() => controller.setSelecting(true)}>
      <Icon name="check" />
      {t('procurement:approvalQueue.selectTimesheets', 'Select timesheets')}
    </Button>
  );
}

export function TimesheetBulkToolbar({ controller, sheets }: { controller: BulkController; sheets: TimesheetAwaitingApproval[] }) {
  const { t } = useTranslation();
  if (!controller.selecting) return null;
  const n = controller.effectiveSelected.size;
  const eligible = controller.approvableIds.size;
  const failedShown = sheets.filter((sheet) => controller.failedIds.includes(sheet.id) && controller.effectiveSelected.has(sheet.id));
  const scope = eligible === controller.total
    ? (eligible === 1
      ? t('uxs18.bulk.scopeOne', 'The 1 timesheet in this queue can be approved.')
      : t('uxs18.bulk.scopeAll', 'All {{count}} timesheets in this queue can be approved together.', { count: eligible }))
    : t('uxs18.bulk.scopeSome', '{{eligible}} of {{total}} timesheets in this queue can be approved together.', { eligible, total: controller.total });
  return (
    <div role="group" aria-label={t('approvals.bulk.groupLabel', 'Bulk approve')} className="mb-3 flex flex-wrap items-center gap-2.5 rounded-lg bg-primary/[0.06] px-3 py-2.5">
      <p className="basis-full text-control text-muted-foreground">{scope}</p>
      {failedShown.length > 0 && (
        <div role="alert" aria-label={t('timesheets:approvalQueue.bulkFailedLabel', 'These weeks could not be approved')} className="basis-full text-control text-destructive">
          <p>{t('timesheets:approvalQueue.bulkFailedLead', 'These weeks could not be approved (separation of duties or stale). They stay selected so you can retry.')}</p>
          <ul>
            {failedShown.map((sheet) => (
              <li key={sheet.id}>{sheet.owner?.full_name ?? t('approvals.unknownOwner', 'Unknown')} · {weekLabel(sheet.week_start_date, t)}</li>
            ))}
          </ul>
        </div>
      )}
      <Checkbox
        checked={controller.allSelected ? true : controller.someSelected ? 'mixed' : false}
        onChange={controller.toggleSelectAll}
        label={t('approvals.bulk.selectAll', 'Select all approvable weeks')}
      />
      <span className="inline-flex items-center rounded-full bg-secondary px-2 py-0.5 text-control font-semibold tabular text-muted-foreground">
        {t('approvals.bulk.selectedCount', '{{count}} selected', { count: n })}
      </span>
      <span className="flex-1" />
      <Button variant="primary" size="sm" disabled={n === 0 || controller.running} loading={controller.running} onClick={() => controller.setConfirmOpen(true)}>
        <Icon name="check" />
        {t('approvals.bulk.approveN', 'Approve {{count}}', { count: n })}
      </Button>
      <Button variant="outline" size="sm" onClick={controller.exitSelection} disabled={controller.running}>
        {t('approvals.bulk.clear', 'Clear')}
      </Button>
    </div>
  );
}

export function TimesheetBulkConfirm({ controller, sheets }: { controller: BulkController; sheets: TimesheetAwaitingApproval[] }) {
  const { t } = useTranslation();
  if (!controller.confirmOpen || controller.effectiveSelected.size === 0) return null;
  const n = controller.effectiveSelected.size;
  const title = n === 1
    ? t('approvals.bulk.confirmTitleOne', 'Approve 1 timesheet?')
    : t('approvals.bulk.confirmTitleMany', 'Approve {{count}} timesheets?', { count: n });
  return (
    <ConfirmDialog
      open
      tone="default"
      title={title}
      description={(
        <span className="block">
          {t('approvals.bulk.confirmDescription', "This approves the selected weeks. You can't approve your own timesheet. Separation of duties is enforced.")}
          <span className="mt-2 block space-y-0.5">
            {sheets.filter((sheet) => controller.effectiveSelected.has(sheet.id)).map((sheet) => (
              <span key={sheet.id} className="block text-control">
                {sheet.owner?.full_name ?? t('approvals.unknownOwner', 'Unknown')} · {weekLabel(sheet.week_start_date, t)} · <span className="tabular">{formatNumberExact(sheet.entries.reduce((sum, entry) => sum + entry.hours, 0))}</span> {t('approvals.bulk.hoursUnit', 'h')}
              </span>
            ))}
          </span>
        </span>
      )}
      confirmLabel={t('approvals.bulk.approveN', 'Approve {{count}}', { count: n })}
      loading={controller.running}
      onCancel={() => controller.setConfirmOpen(false)}
      onConfirm={controller.commit}
    />
  );
}

export function TimesheetBulkControls({ controller, sheets }: { controller: BulkController; sheets: TimesheetAwaitingApproval[] }) {
  return <><TimesheetBulkSelect controller={controller} /><TimesheetBulkToolbar controller={controller} sheets={sheets} /><TimesheetBulkConfirm controller={controller} sheets={sheets} /></>;
}
