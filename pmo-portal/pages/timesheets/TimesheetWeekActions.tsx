import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { getISOWeek } from 'date-fns/getISOWeek';
import { cn } from '@/src/components/shadcn/cn';
import { formatNumberExact } from '@/src/lib/format';
import { MobileActionStrip } from '@/src/components/templates/MobileActionStrip';
import { FormFooter } from '@/src/components/blocks/form';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';

type Props = {
  mode: 'desktop' | 'mobile';
  total: number;
  weekStartDate: Date;
  hasRows: boolean;
  statusText?: string | null;
  /** The last save of this very buffer failed (Target State 10): the bar turns destructive and offers a retry. */
  saveFailed?: boolean;
  dirty: boolean;
  editValid: boolean;
  invalidHours?: boolean;
  duplicateRows?: boolean;
  spkMessage?: string;
  canSubmit: boolean;
  hasHours: boolean;
  hasEntries: boolean;
  saving: boolean;
  submitting: boolean;
  deleting: boolean;
  isReconciling: boolean;
  onSave: () => void;
  onSubmit: () => void;
};

export function TimesheetWeekActions({ mode, total, weekStartDate, hasRows, statusText, saveFailed = false, dirty, editValid, invalidHours, duplicateRows, spkMessage, canSubmit, hasHours, hasEntries, saving, submitting, deleting, isReconciling, onSave, onSubmit }: Props) {
  const { t } = useTranslation(['common', 'timesheets']);
  const reasonId = useId();
  const reason = invalidHours ? t('timesheets:footer.fixHoursToSubmit', 'Fix the hours marked in red first')
    : isReconciling ? t('timesheets:reconcile.message', 'Refresh this week before continuing.')
    : spkMessage ?? (!editValid
    ? duplicateRows ? t('timesheets:duplicateRows', 'Choose a different work order or discipline for each row.') : t('timesheets:footer.fixHoursToSubmit', 'Fix the hours marked in red first')
    : !hasRows ? t('timesheets:footer.addHoursToSubmit', 'Add a row and enter hours to submit')
    : !canSubmit ? t('timesheets.enterHoursToSubmit', 'Enter hours to submit') : undefined);
  const week = getISOWeek(weekStartDate);
  // With no hours yet the button names only the week: "Submit week 51" (a count of zero names nothing).
  const label = total > 0
    ? t('timesheets:submitHoursWeek', { defaultValue: 'Submit {{hours}} hours for week {{week}}', hours: formatNumberExact(total), week })
    : t('timesheets:submitWeekNamed', { defaultValue: 'Submit week {{week}}', week });
  const saveLabel = saveFailed ? t('timesheets:retrySave', 'Retry save') : saving ? t('timesheets:saveState.savingShort', 'Saving') : t('timesheets.saveDraft', 'Save draft');
  if (mode === 'mobile') return (
    <MobileActionStrip
      total={total}
      submitLabel={label}
      reason={reason}
      statusText={statusText}
      saveFailed={saveFailed}
      canSave={dirty && editValid && !saving && !deleting && !isReconciling}
      canSubmit={canSubmit && !submitting && !deleting && !isReconciling}
      showSubmitHint={!hasHours && !hasEntries}
      saving={saving}
      submitting={submitting}
      onSave={onSave}
      onSubmit={onSubmit}
    />
  );
  // Desktop: the shared sticky form footer (R2-c2c) — the ONE place for the week's actions,
  // pinned to the viewport bottom for long weeks. Save is secondary, Submit the primary (rightmost).
  // VD-06: the save status lives HERE (once — the page no longer repeats it at the top).
  return (
    <FormFooter
      testId="timesheets-footer"
      className="mt-3 rounded-card border border-border px-3.5"
      hint={<>
        <span
          id={reason && reason === statusText ? reasonId : undefined}
          data-testid="timesheets-save-status"
          role="status"
          className={cn('text-control', saveFailed && statusText != null ? 'text-destructive-text' : 'text-muted-foreground')}
        >
          {saveFailed && statusText != null && <Icon name="alert" aria-hidden className="mr-1 inline-block size-3.5" />}
          {statusText ?? ''}
        </span>
        {reason != null && reason !== statusText && <>{statusText ? <span aria-hidden="true"> · </span> : null}<span id={reasonId}>{reason}</span></>}
      </>}
    >
      <Button variant="outline" onClick={onSave} disabled={!dirty || !editValid || saving || deleting || isReconciling} loading={saving}>
        {saveLabel}
      </Button>
      <Button variant="primary" onClick={onSubmit} disabled={!canSubmit || submitting || deleting || isReconciling} loading={submitting} aria-describedby={reason ? reasonId : undefined}>
        {label}
      </Button>
    </FormFooter>
  );
}
