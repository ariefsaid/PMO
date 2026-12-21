import { useTranslation } from 'react-i18next';
import { MobileActionStrip } from '@/src/components/templates/MobileActionStrip';
import { FormFooter } from '@/src/components/blocks/form';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';

type Props = {
  mode: 'desktop' | 'mobile';
  total: number;
  dirty: boolean;
  editValid: boolean;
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

export function TimesheetWeekActions({ mode, total, dirty, editValid, duplicateRows, spkMessage, canSubmit, hasHours, hasEntries, saving, submitting, deleting, isReconciling, onSave, onSubmit }: Props) {
  const { t } = useTranslation(['common', 'timesheets']);
  if (mode === 'mobile') return (
    <MobileActionStrip
      total={total}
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
      hint={spkMessage ?? (!editValid
        ? duplicateRows ? t('timesheets:duplicateRows', 'Choose a different work order or discipline for each row.') : t('timesheets:footer.fixHoursToSubmit', 'Fix the hours marked in red to submit')
        : !canSubmit ? t('timesheets.enterHoursToSubmit', 'Enter hours to submit') : undefined)}
    >
      <Button variant="outline" onClick={onSave} disabled={!dirty || !editValid || saving || deleting || isReconciling} loading={saving}>
        <Icon name="check" aria-hidden />{t('timesheets.saveDraft', 'Save draft')}
      </Button>
      <Button variant="primary" onClick={onSubmit} disabled={!canSubmit || submitting || deleting || isReconciling} loading={submitting}>
        <Icon name="check" aria-hidden />{t('timesheets.submitWeek', 'Submit week')}
      </Button>
    </FormFooter>
  );
}
