/* Shared controller and controls intentionally live together so responsive queues cannot diverge. */
/* eslint-disable react-refresh/only-export-components */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { useToast } from '@/src/components/blocks/Toast';
import { usePermission } from '@/src/auth/usePermission';
import { useTimesheetMutations } from '@/src/hooks/useTimesheetApproval';
import { timesheetActions, type TimesheetAwaitingApproval } from '@/src/lib/db/timesheetTransition';
import { TimesheetStatus } from '../../types';
import { formatDay, formatNumberMax2 } from '@/src/lib/format';

export type BulkController = ReturnType<typeof useTimesheetBulkApprove>;

/** The one week label for every approvals surface — translated, never duplicated per view. */
export function weekLabel(weekStart: string, t: TFunction): string {
  const [y, m, d] = weekStart.split('-').map(Number);
  return `${t('approvals.weekOf', 'Week of')} ${formatDay(new Date(y, (m ?? 1) - 1, d ?? 1))}`;
}

export function useTimesheetBulkApprove(sheets: TimesheetAwaitingApproval[], eligibleFromQueue = false, report?: (headline: string, detail: string, tone: 'success' | 'warning') => void) {
  const { t } = useTranslation();
  const { approve, settleBatch } = useTimesheetMutations();
  const { toast } = useToast();
  const announce = report ?? ((headline: string, detail: string, tone: 'success' | 'warning') => toast(headline, detail, tone));
  const may = usePermission();
  const isApprover = eligibleFromQueue || may('transition', 'approval');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [failedIds, setFailedIds] = useState<string[]>([]);

  const approvableIds = useMemo(
    () => new Set(sheets.filter((sheet) => Array.isArray(sheet.entries) && timesheetActions(sheet.status as TimesheetStatus, false, isApprover).approve).map((sheet) => sheet.id)),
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
    setSelected(new Set());
    setFailedIds([]);
  };
  const toggleSelected = (id: string) => setSelected((previous) => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleSelectAll = () => setSelected(allSelected ? new Set() : new Set(approvableIds));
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
      announce(
        t('approvals.bulk.toast.allOk.headline', 'Timesheets approved'),
        t('approvals.bulk.toast.allOk.detail', '{{count}} approved', { count: ok }),
        'success',
      );
    } else if (ok === 0) {
      announce(
        t('approvals.bulk.toast.noneOk.headline', "Couldn't approve"),
        t('approvals.bulk.toast.noneOk.detail', '{{count}} failed (separation of duties or stale)', { count: failed }),
        'warning',
      );
    } else {
      announce(
        t('approvals.bulk.toast.partial.headline', 'Partially approved'),
        t('approvals.bulk.toast.partial.detail', '{{ok}} approved, {{failed}} failed (separation of duties or stale)', { ok, failed }),
        'warning',
      );
    }
  };
  return { total: sheets.length, selecting: effectiveSelected.size > 0, selected, effectiveSelected, approvableIds, allSelected, someSelected, failedIds, toggleSelected, toggleSelectAll, exitSelection, confirmOpen, setConfirmOpen, running, commit };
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
                {sheet.owner?.full_name ?? t('approvals.unknownOwner', 'Unknown')} · {weekLabel(sheet.week_start_date, t)} · <span className="tabular">{formatNumberMax2(sheet.entries.reduce((sum, entry) => sum + entry.hours, 0))}</span> {t('approvals.bulk.hoursUnit', 'h')}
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
