import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, FormSection, type SubmitError } from '@/src/components/blocks/form';
import { NumberField, TextArea, TextField } from '@/src/components/blocks/fields';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatMoneyInputValue, parseMoneyInputAtScale } from '@/src/lib/format';
import type { BoqItemRow, ProgressAssessmentInput } from '@/src/lib/db/progressBilling';
import { fractionToPercentInput, openedAssessmentQuantities, percentToFraction } from '@/src/lib/progressBilling';
import { useStaleSaveError } from '@/src/components/blocks/form/staleSave';
import { quantityText } from '@/src/lib/stockFormat';

/**
 * Record a progress ASSESSMENT (#766, DD-PBL-2/3): the quantity done to date on every BoQ line for one month.
 * Operational only — it sets #765's percent complete for that month and never creates an invoice. Every line is
 * sent (blank = 0) because the server treats a missing line as nothing done.
 */
export interface ProgressAssessmentModalProps {
  boqItems: BoqItemRow[];
  /** The latest assessment's quantities, used as the starting values. */
  assessedByBoqItem: Record<string, number>;
  /** The month of the latest assessment the summary named (`YYYY-MM-DD`), null when none exists, `undefined` when the summary is not loaded. */
  assessmentMonth?: string | null;
  /** `YYYY-MM`, or a first-of-month date (`YYYY-MM-01`); only the month part is used. */
  defaultMonth: string;
  onClose: () => void;
  onSave: (input: Omit<ProgressAssessmentInput, 'projectId'>) => Promise<void>;
  onError: (err: unknown) => void;
}


const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const ProgressAssessmentModal: React.FC<ProgressAssessmentModalProps> = ({
  boqItems, assessedByBoqItem, assessmentMonth, defaultMonth, onClose, onSave, onError,
}) => {
  const { t } = useTranslation('project');
  // What the form showed for its month when it opened. A colleague's later save is refused as an older copy (#3797), never merged away.
  const [opened] = useState(() => ({ month: defaultMonth.slice(0, 7), assessmentMonth, assessed: assessedByBoqItem }));
  const staleSaveError = useStaleSaveError(onClose);
  const [month, setMonth] = useState(defaultMonth.slice(0, 7));
  const [quantities, setQuantities] = useState<Record<string, string>>(() => Object.fromEntries(
    boqItems.map((line) => [line.id, assessedByBoqItem[line.id] === undefined ? ''
      : line.earning_basis === 'lump_sum' ? fractionToPercentInput(assessedByBoqItem[line.id]) : formatMoneyInputValue(assessedByBoqItem[line.id])]),
  ));
  const [note, setNote] = useState('');
  const [openedQuantities] = useState(quantities);
  const dirty = month !== opened.month || note !== ''
    || Object.keys(quantities).some((id) => quantities[id] !== (openedQuantities[id] ?? ''));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!MONTH_PATTERN.test(month.trim())) errs.month = t('projectDetail.billing.assessment.errors.month', 'Choose a month');
    const lines: ProgressAssessmentInput['quantities'] = [];
    for (const line of boqItems) {
      const raw = (quantities[line.id] ?? '').trim();
      if (raw === '') { lines.push({ boqItemId: line.id, quantityToDate: 0 }); continue; }
      if (line.earning_basis === 'lump_sum') {
        const pct = parseMoneyInputAtScale(raw, 1);
        if (pct === null || pct < 0 || pct > 100) {
          errs[line.id] = t('projectTabs:contractQuantities.billing.assessment.errors.percent', 'Enter a percentage from 0 to 100 with at most 1 decimal place');
        } else {
          lines.push({ boqItemId: line.id, quantityToDate: percentToFraction(pct) });
        }
        continue;
      }
      const quantity = parseMoneyInputAtScale(raw, 3);
      if (quantity === null || quantity < 0) {
        errs[line.id] = t('projectDetail.billing.assessment.errors.quantity', { example: quantityText('225.9'), defaultValue: 'Each quantity done to date must be 0 or more with at most 3 decimal places, for example {{example}}' });
      } else {
        lines.push({ boqItemId: line.id, quantityToDate: quantity });
      }
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setSaving(true);
    setSaveError(null);
    const expected = openedAssessmentQuantities(opened.month, month.trim(), opened.assessmentMonth, opened.assessed);
    void onSave({ month: `${month.trim()}-01`, quantities: lines, note: note.trim() || null, ...(expected ? { expected } : {}) })
      .catch((err: unknown) => {
        const { headline, detail } = classifyMutationError(err, undefined, { suppressCapture: true });
        setSaveError(staleSaveError(err, { headline, detail }));
        onError(err);
      })
      .finally(() => setSaving(false));
  };

  return (
    <EntityFormModal
      open
      width="lg"
      title={t('projectDetail.billing.assessment.title', 'Record progress')}
      submitLabel={t('projectDetail.billing.assessment.save', 'Save progress')}
      onSubmit={handleSubmit}
      submitError={saveError}
      onClose={onClose}
      loading={saving}
      dirty={dirty}
    >
      <FormSection legend={t('projectDetail.billing.assessment.title', 'Record progress')}>
        <FormGrid>
          <TextField id="assessment-month" type="month" label={t('projectDetail.billing.assessment.month', 'Month')} required
            value={month} onChange={setMonth} error={errors.month} />
          {boqItems.map((line) => (
            <NumberField key={line.id} id={`assessment-qty-${line.id}`}
              label={line.earning_basis === 'lump_sum'
                ? t('projectTabs:contractQuantities.billing.assessment.percentToDate', '{{item}}: % done to date', { item: `${line.item_code} — ${line.description}` })
                : t('projectDetail.billing.assessment.quantityToDate', '{{item}}: done to date ({{unit}})',
                  { item: `${line.item_code} — ${line.description}`, unit: line.unit })}
              value={quantities[line.id] ?? ''}
              onChange={(value) => setQuantities((current) => ({ ...current, [line.id]: value }))}
              error={errors[line.id]} localeAware />
          ))}
          <TextArea id="assessment-note" label={t('projectDetail.billing.assessment.note', 'Note (optional)')}
            value={note} onChange={setNote} maxLength={500} rows={2} fullWidth />
        </FormGrid>
      </FormSection>
      <p className="mt-3 text-sm text-muted-foreground">{t('projectDetail.billing.assessment.subtitle', 'Quantities done to date for the month. This is the operational assessment. It never creates an invoice.')}</p>
    </EntityFormModal>
  );
};

export default ProgressAssessmentModal;
