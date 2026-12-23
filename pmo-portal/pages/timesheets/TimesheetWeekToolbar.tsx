import { sectionLinkClass } from '@/src/components/blocks/Tabs';
import React, { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';

import { Toolbar } from '@/src/components/templates/table';
type Props = {
  weekRangeLabel: string;
  /** ISO week number of the shown week, for the flat header's `Week <w> · <n> rows` line. */
  weekNumber?: number;
  /** Row count of the shown week; undefined while the week is still loading or failed. */
  rowCount?: number;
  /** The sheet's status for the inline pill (`Draft` when the week has no sheet yet). */
  status?: string | null;
  /** The owner's ERP push badge node (rendered inline beside the pill). */
  pushBadge?: React.ReactNode;
  /** Who a Submitted week waits for (already-localized node carrying its own testid). */
  waitingFor?: React.ReactNode;
  /** Retry control for a failed approval-route read. */
  waitingRetry?: React.ReactNode;
  isApprover: boolean;
  /** Read-only review doorway for the HR Officer job role (2042 / 1124d-rolescreens). */
  canReview?: boolean;
  /** Known count of sheets awaiting approval; null while the read has not landed (no count shown). */
  pendingCount: number | null;
  busy: boolean;
  stepWeek: (delta: number) => void;
  pendingWeekDelta: number | null;
  /** The buffer holds hours that are not valid and so can never be saved as typed. */
  discardHasInvalid: boolean;
  onCancelDiscard: () => void;
  onConfirmDiscard: () => void;
};

export function TimesheetWeekToolbar({ weekRangeLabel, weekNumber, rowCount, status, pushBadge, waitingFor, waitingRetry, isApprover, canReview = false, pendingCount, busy, stepWeek, pendingWeekDelta, discardHasInvalid, onCancelDiscard, onConfirmDiscard }: Props) {
  const { t } = useTranslation(['common', 'timesheets']);
  const showSwitcher = isApprover || canReview;
  const headerRef = useRef<HTMLDivElement>(null);
  // VD-12: publish this header band's viewport bottom so phone toasts sit BELOW the week
  // stepper (the toast host reads --toast-phone-top-inset, falling back to the app header).
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const update = () => {
      document.documentElement.style.setProperty('--toast-phone-top-inset', `${Math.ceil(el.getBoundingClientRect().bottom + 8)}px`);
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => {
        window.removeEventListener('resize', update);
        document.documentElement.style.removeProperty('--toast-phone-top-inset');
      };
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      document.documentElement.style.removeProperty('--toast-phone-top-inset');
    };
  }, []);
  // ── Page head + toolbar (shared by both views) ──────────────────────────────
  const stepper = (
        <span className="ml-auto inline-flex items-center gap-0.5 max-sm:flex max-sm:w-full max-sm:justify-between">
          <Button
            variant="outline"
            size="icon"
            aria-label={t('timesheets.previousWeek', 'Previous week')}
            disabled={busy}
            onClick={() => stepWeek(-1)}
          >
            <Icon name="back" />
          </Button>
          <span className="px-2 text-control font-medium tabular text-foreground max-sm:flex-1 max-sm:text-center">{weekRangeLabel}</span>
          <Button variant="outline" size="icon" aria-label={t('timesheets.nextWeek', 'Next week')} disabled={busy} onClick={() => stepWeek(1)}>
            <Icon name="chev" />
          </Button>
        </span>
  );
  return (
    <>
      {/* VD-05: the page head sits flat on the canvas — title, inline status pill, week number
          and row count on one band, with the week stepper right-aligned on the same band. */}
      <div ref={headerRef}>
        <PageHeader
          title={t('timesheets.title', 'Timesheets')}
          titleAddon={
            <span data-testid="timesheets-entry-header" className="inline-flex min-w-0 flex-wrap items-center gap-2">
              {status != null && <StatusPill record="timesheet" state={status} />}
              {pushBadge}
            </span>
          }
          subtitleLine={<>
            {weekNumber != null && rowCount != null && (
              <span className="tabular-nums">{t('timesheets:weekRowCount', 'Week {{week}} · {{count}} rows', { week: weekNumber, count: rowCount })}</span>
            )}
            {waitingFor}
            {waitingRetry}
          </>}
          action={stepper}
        />
      </div>
      {showSwitcher && (
      <Toolbar flat className="mb-3">
        {/* CW-6: the approvals queue has ONE home at /approvals. Approvers get a cross-link
            there (scoped to timesheets) instead of an in-page queue tab — so this page no
            longer competes as a second approvals surface. HR Officers get a read-only Review timesheets doorway. */}
        <nav
          aria-label={t('uxs28.nav.label', 'Timesheet views')}
          className="inline-flex items-center gap-0.5"
        >
          <span
            aria-current="page"
            className={sectionLinkClass({ isActive: true })}
          >
            {t('uxs28.nav.myTime', 'My time')}
          </span>
          {isApprover ? (
            <Link
              to="/approvals?scope=timesheets"
              className={sectionLinkClass({ isActive: false })}
            >
              {canReview
                ? pendingCount !== null && pendingCount > 0
                  ? t('uxs28.nav.teamReviewAwaiting', 'Team review · {{n}} awaiting', { n: String(pendingCount) })
                  : t('uxs28.nav.teamReview', 'Team review')
                : pendingCount !== null && pendingCount > 0
                  ? t('timesheets:approvalQueue.navLinkAwaiting', 'Timesheet approvals · {{n}} awaiting', { n: String(pendingCount) })
                  : t('timesheets:approvalQueue.navLink', 'Timesheet approvals')}
            </Link>
          ) : (
            <Link
              to="/timesheets/review"
              className={sectionLinkClass({ isActive: false })}
            >
              {t('timesheets:review.navLink', 'Review timesheets')}
            </Link>
          )}
        </nav>
      </Toolbar>
      )}
      {pendingWeekDelta !== null && (
        <ConfirmDialog
          open tone="destructive"
          title={t('timesheets:discardWeek.title', 'Discard unsaved changes?')}
          description={discardHasInvalid
            ? t('timesheets:discardWeek.descriptionInvalid', 'Some hours are not valid and cannot be saved. Moving to another week discards everything you typed in this one.')
            : t('timesheets:discardWeek.description', 'Your unsaved hours for this week will be discarded.')}
          confirmLabel={t('timesheets:discardWeek.confirm', 'Discard changes')}
          onCancel={onCancelDiscard}
          onConfirm={onConfirmDiscard}
        />
      )}
    </>
  );

}
