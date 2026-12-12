import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { Card } from '@/src/components/blocks/Card';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';

import { Toolbar } from '@/src/components/templates/table';
type Props = {
  weekRangeLabel: string;
  projectCount?: number;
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

export function TimesheetWeekToolbar({ weekRangeLabel, projectCount, isApprover, canReview = false, pendingCount, busy, stepWeek, pendingWeekDelta, discardHasInvalid, onCancelDiscard, onConfirmDiscard }: Props) {
  const { t } = useTranslation(['common', 'timesheets']);
  const showSwitcher = isApprover || canReview;
  // ── Page head + toolbar (shared by both views) ──────────────────────────────
  const stepper = (
        <span className="ml-auto inline-flex items-center gap-0.5">
          <Button
            variant="outline"
            size="icon"
            aria-label={t('timesheets.previousWeek', 'Previous week')}
            disabled={busy}
            onClick={() => stepWeek(-1)}
          >
            <Icon name="back" />
          </Button>
          <span className="px-2 text-control font-medium tabular text-foreground">{weekRangeLabel}</span>
          <Button variant="outline" size="icon" aria-label={t('timesheets.nextWeek', 'Next week')} disabled={busy} onClick={() => stepWeek(1)}>
            <Icon name="chev" />
          </Button>
        </span>
  );
  return (
    <>
      <Card className="mb-4">
      <PageHeader framed countAsLine className="border-b" title={t('timesheets.title', 'Timesheets')}
        count={projectCount === undefined ? undefined : t('timesheets:weekProjectCount', { count: projectCount, defaultValue: '{{count}} projects' })} />

      {showSwitcher ? (
      <Toolbar flat className="border-b-0">
        {/* CW-6: the approvals queue has ONE home at /approvals. Approvers get a cross-link
            there (scoped to timesheets) instead of an in-page queue tab — so this page no longer
            competes as a second approvals surface. HR Officers get a read-only Review timesheets doorway. */}
        <nav
          aria-label={t('uxs28.nav.label', 'Timesheet views')}
          className="inline-flex items-center gap-1"
        >
          <span
            aria-current="page"
            className="inline-flex h-8 items-center rounded-md bg-accent px-2.5 text-control font-semibold text-foreground"
          >
            {t('uxs28.nav.myTime', 'My time')}
          </span>
          {isApprover ? (
            <Link
              to="/approvals?scope=timesheets"
              className="touch-target inline-flex h-8 items-center rounded-md px-2.5 text-control font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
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
              className="touch-target inline-flex h-8 items-center rounded-md px-2.5 text-control font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              {t('timesheets:review.navLink', 'Review timesheets')}
            </Link>
          )}
        </nav>
        {stepper}
      </Toolbar>
      ) : <div className="flex justify-end px-3 py-2">{stepper}</div>}
      </Card>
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
