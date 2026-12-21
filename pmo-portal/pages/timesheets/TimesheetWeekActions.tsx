import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { getISOWeek } from 'date-fns/getISOWeek';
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

export function TimesheetWeekActions({ mode, total, weekStartDate, hasRows, statusText, dirty, editValid, invalidHours, duplicateRows, spkMessage, canSubmit, hasHours, hasEntries, saving, submitting, deleting, isReconciling, onSave, onSubmit }: Props) {
  const { t } = useTranslation(['common', 'timesheets']);
  const reasonId = useId();
  const reason = invalidHours ? t('timesheets:footer.fixHoursToSubmit', 'Fix the hours marked in red to submit')
    : isReconciling ? t('timesheets:reconcile.message', 'Refresh this week before continuing.')
    : spkMessage ?? (!editValid
    ? duplicateRows ? t('timesheets:duplicateRows', 'Choose a different work order or discipline for each row.') : t('timesheets:footer.fixHoursToSubmit', 'Fix the hours marked in red to submit')
    : !hasRows ? t('timesheets:footer.addHoursToSubmit', 'Add a row and enter hours to submit')
    : !canSubmit ? t('timesheets.enterHoursToSubmit', 'Enter hours to submit') : undefined);
  const label = t('timesheets:submitHoursWeek', { defaultValue: 'Submit {{hours}} hours for week {{week}}', hours: formatNumberExact(total), week: getISOWeek(weekStartDate) });
  if (mode === 'mobile') return (
    <MobileActionStrip
      total={total}
      submitLabel={label}
      reason={reason}
      statusText={statusText}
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
  return (
    <FormFooter
      testId="timesheets-footer"
      className="px-3.5"
      hint={reason ? <span id={reasonId}>{reason}</span> : statusText ?? undefined}
    >
      <Button variant="outline" onClick={onSave} disabled={!dirty || !editValid || saving || deleting || isReconciling} loading={saving}>
        <Icon name="check" aria-hidden />{t('timesheets.saveDraft', 'Save draft')}
      </Button>
      <Button variant="primary" onClick={onSubmit} disabled={!canSubmit || submitting || deleting || isReconciling} loading={submitting} aria-describedby={reason ? reasonId : undefined}>
        <Icon name="check" aria-hidden />{label}
      </Button>
    </FormFooter>
  );
}
