import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, FormSection, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { NumberField, Combobox, SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatMoneyInputValue, parseMoneyInputAtScale } from '@/src/lib/format';
import { useErpItemOptions } from '@/src/hooks/useErpItemOptions';
import type { BoqItemInput, BoqItemRow } from '@/src/lib/db/progressBilling';
import type { EarningBasis } from '@/src/lib/progressBilling';
import RatePicker, { type PricingChoice } from './RatePicker';
import { quantityText } from '@/src/lib/stockFormat';

/**
 * Add or edit one bill-of-quantities line (#766). Rates exclude tax (DD-PBL-6). A lump-sum line is one lot earned by percent; its quantity is fixed at 1 (ADR-0091). When ERPNext owns the revenue
 * domain the item is picked from the ERP catalogue (the line becomes an invoice line); otherwise it is typed.
 */
interface FormValues {
  itemCode: string; description: string; unit: string; quantity: string; rate: string;
  /** '' = derive from the unit (lot / ls / lump sum ⇒ lump sum); a value is an explicit choice. */
  basis: '' | EarningBasis;
  lineNo: string;
}

const LUMP_SUM_UNITS = ['lot', 'ls', 'lump sum'];
/** Mirrors the CLI's defaultContractLineBasis (ADR-0091): the unit suggests the basis, never forces it. */
const defaultBasis = (unit: string): EarningBasis => (LUMP_SUM_UNITS.includes(unit.trim().toLowerCase()) ? 'lump_sum' : 'unit_rate');
const effectiveBasis = (v: Pick<FormValues, 'basis' | 'unit'>): EarningBasis => v.basis || defaultBasis(v.unit);

export interface BoqItemFormModalProps {
  /** null = add a line; a row = edit it. */
  item: BoqItemRow | null;
  currencySymbolPrefix: string;
  onClose: () => void;
  onSave: (input: BoqItemInput, pricing?: PricingChoice) => Promise<void>;
  projectId?: string;
  today?: string;
  currency?: string;
  onError: (err: unknown) => void;
  /** Extra fields the caller owns (#2669: the line's discipline, saved on its own). */
  extra?: React.ReactNode;
  /** The project's lines, so a catalogue item that already has a line offers that line first. */
  existingLines?: BoqItemRow[];
  onEditExisting?: (line: BoqItemRow) => void;
}

const BoqItemFormModal: React.FC<BoqItemFormModalProps> = ({ item, currencySymbolPrefix, onClose, onSave, onError, projectId, today, currency, extra, existingLines, onEditExisting }) => {
  const { t } = useTranslation('project');
  const erpItems = useErpItemOptions('sales');
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const [pricing, setPricing] = useState<PricingChoice | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const validate = useCallback((v: FormValues) => {
    const errors: Partial<Record<keyof FormValues, string>> = {};
    const required = t('projectDetail.billing.boqForm.errors.required', 'Required');
    if (!v.itemCode.trim()) errors.itemCode = required;
    if (!v.description.trim()) errors.description = required;
    if (!v.unit.trim()) errors.unit = required;
    const quantity = parseMoneyInputAtScale(v.quantity, 3);
    if (effectiveBasis(v) !== 'lump_sum' && (quantity === null || quantity <= 0)) errors.quantity = t('projectDetail.billing.boqForm.errors.quantity', { example: quantityText('225.9'), defaultValue: 'Enter a quantity above 0 with at most 3 decimal places, for example {{example}}' });
    const rate = parseMoneyInputAtScale(v.rate, 2);
    if (rate === null || rate < 0) errors.rate = t('projectDetail.billing.boqForm.errors.rate', 'Enter a rate of 0 or more with at most 2 decimal places');
    if (v.lineNo.trim() !== '' && !/^\d{1,9}$/.test(v.lineNo.trim())) {
      errors.lineNo = t('projectTabs:contractQuantities.billing.boqForm.errors.lineNo', 'Enter a whole line number, or leave it blank');
    }
    return errors;
  }, [t]);

  const form = useEntityForm<FormValues>({
    initialValues: item
      ? { itemCode: item.item_code, description: item.description, unit: item.unit,
          quantity: formatMoneyInputValue(Number(item.quantity)), rate: formatMoneyInputValue(Number(item.rate)),
          basis: item.earning_basis as EarningBasis, lineNo: item.line_no === null ? '' : String(item.line_no) }
      : { itemCode: '', description: '', unit: '', quantity: '', rate: '', basis: '', lineNo: '' },
    validate,
    idPrefix: 'boq-item',
    module: 'billing',
    // quantity is required by validate() instead: a lump-sum line has none to type.
    requiredFields: ['itemCode', 'description', 'unit', 'rate'],
  });
  const setFormRate = form.setValue;
  useEffect(() => { if (pricing) setFormRate('rate', pricing.rate === null ? '' : formatMoneyInputValue(pricing.rate)); }, [pricing, setFormRate]);
  // Choosing a catalogue rate fills code, description and unit from the item; the person can still change them.
  const pickedItemId = pricing?.itemId;
  const pickedItem = pricing?.item;
  useEffect(() => {
    if (!pickedItemId || !pickedItem) return;
    setFormRate('itemCode', pickedItem.itemCode);
    setFormRate('description', pickedItem.description);
    setFormRate('unit', pickedItem.unit);
  }, [pickedItemId, pickedItem, setFormRate]);
  const existingForPick = pickedItemId && !item
    ? (existingLines ?? []).find((line) => line.catalogue_item_id === pickedItemId || (pickedItem ? line.item_code === pickedItem.itemCode : false))
    : undefined;
  const itemField = form.fieldProps('itemCode');
  const descriptionField = form.fieldProps('description');
  const unitField = form.fieldProps('unit');
  const quantityField = form.fieldProps('quantity');
  const rateField = form.fieldProps('rate');
  const basisField = form.fieldProps('basis');
  const lineNoField = form.fieldProps('lineNo');
  const lumpSum = effectiveBasis(form.values) === 'lump_sum';

  const checked = { itemCode: itemField, description: descriptionField, unit: unitField, quantity: quantityField, rate: rateField, lineNo: lineNoField };
  const errorSummary = (() => {
    const items = (Object.keys(checked) as Array<keyof typeof checked>)
      .filter((key) => form.errors[key])
      .map((key) => ({ fieldId: checked[key].id, message: form.errors[key] as string }));
    return items.length > 0 ? items : undefined;
  })();

  const basisOptions = [
    { value: 'unit_rate', label: t('projectTabs:contractQuantities.billing.boqForm.basisUnitRate', 'Unit rate: quantity × rate') },
    { value: 'lump_sum', label: t('projectTabs:contractQuantities.billing.boqForm.basisLumpSum', 'Lump sum: 1 lot, earned by percent') },
  ];
  const itemLabel = erpItems.connected
    ? t('projectDetail.billing.boqForm.item', 'ERP item')
    : t('projectDetail.billing.boqForm.itemCode', 'Item code');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void form.handleSubmit(async (values) => {
      const basis = effectiveBasis(values);
      const quantity = basis === 'lump_sum' ? 1 : parseMoneyInputAtScale(values.quantity, 3);
      const rate = parseMoneyInputAtScale(values.rate, 2);
      if (quantity === null || rate === null) return;
      try {
        const input = {
          itemCode: values.itemCode.trim(), description: values.description.trim(), unit: values.unit.trim(),
          quantity, rate, earningBasis: basis,
          lineNo: values.lineNo.trim() === '' ? null : Number(values.lineNo.trim()),
        };
        if (pricing) await onSave(input, pricing);
        else await onSave(input);
      } catch (err) {
        const { headline, detail } = classifyMutationError(err, undefined, { suppressCapture: true });
        setSaveError({ headline, detail });
        onError(err);
      }
    });
  };

  return (
    <EntityFormModal
      open
      width="lg"
      title={item
        ? t('projectDetail.billing.boqForm.titleEdit', 'Edit bill of quantities line')
        : t('projectDetail.billing.boqForm.titleNew', 'Add a bill of quantities line')}
      submitLabel={t('projectDetail.billing.boqForm.save', 'Save line')}
      onSubmit={handleSubmit}
      submitError={saveError}
      onClose={onClose}
      loading={form.isSubmitting}
      dirty={form.isDirty}
      submitDisabled={!form.isComplete || (pricing !== null && (pricing.rate === null || !pricing.variantId || !pricing.asOf))}
      errorSummary={errorSummary}
    >
      <FormSection legend={t('projectDetail.billing.boqForm.legend', 'Line')}>
        {projectId && today && currency && <RatePicker retryKey={retryKey} projectId={projectId} today={today} currency={currency} onChange={setPricing} initial={item?.catalogue_item_id && item.catalogue_variant_id && item.catalogue_priced_as_of ? { itemId: item.catalogue_item_id, variantId: item.catalogue_variant_id, asOf: item.catalogue_priced_as_of } : undefined} />}
        {existingForPick && onEditExisting && (
          <div role="status" data-testid="boq-existing-line" className="flex flex-wrap items-center gap-2 text-sm">
            <span>{t('projectDetail.billing.boqForm.existingLine', 'This item already has a line: {{code}}. Edit that line instead of adding a second one.', { code: existingForPick.item_code })}</span>
            <Button variant="outline" size="sm" onClick={() => onEditExisting(existingForPick)}>{t('projectDetail.billing.boqForm.editExisting', 'Edit that line')}</Button>
          </div>
        )}
        <FormGrid>
          {erpItems.connected ? (
            <Combobox searchSurface="erp-item-picker" module="projects" label={itemLabel} required value={itemField.value || null}
              onChange={(value) => itemField.onChange(value)} loadOptions={erpItems.loadOptions} error={itemField.error} />
          ) : (
            <TextField id={itemField.id} label={itemLabel} required value={itemField.value}
              onChange={itemField.onChange} onBlur={itemField.onBlur} error={itemField.error} />
          )}
          <TextField id={descriptionField.id} label={t('projectDetail.billing.boqForm.description', 'Description')} required
            value={descriptionField.value} onChange={descriptionField.onChange} onBlur={descriptionField.onBlur}
            error={descriptionField.error} fullWidth />
          <TextField id={unitField.id} label={t('projectDetail.billing.boqForm.unit', 'Unit')} required
            value={unitField.value} onChange={unitField.onChange} onBlur={unitField.onBlur} error={unitField.error} />
          <SelectField id={basisField.id} label={t('projectTabs:contractQuantities.billing.boqForm.basis', 'Earned by')}
            value={basisField.value || defaultBasis(unitField.value)}
            onChange={(value) => basisField.onChange(value as EarningBasis)} onBlur={basisField.onBlur} options={basisOptions} />
          {!lumpSum && (
            <NumberField id={quantityField.id} label={t('projectDetail.billing.boqForm.quantity', 'Quantity')} required
              value={quantityField.value} onChange={quantityField.onChange} onBlur={quantityField.onBlur}
              error={quantityField.error} localeAware />
          )}
          <div>
          <NumberField id={rateField.id} label={t('projectDetail.billing.boqForm.rate', 'Rate (excl. tax)')} required
            prefix={currencySymbolPrefix} readOnly={pricing !== null} value={rateField.value} onChange={rateField.onChange} onBlur={rateField.onBlur}
            error={rateField.error} localeAware />
          {pricing && pricing.rate === null && <div role="status" className="mt-2 text-sm text-muted-foreground"><span>{t('rateCatalogue.unpriced', 'Unpriced')}</span> — <span>{t('rateCatalogue.unpricedReason', 'No rate for this location on this date.')}</span> <Button variant="outline" onClick={() => setRetryKey((key) => key + 1)}>{t('rateCatalogue.retry', 'Retry')}</Button></div>}
          </div>
          <TextField id={lineNoField.id} label={t('projectTabs:contractQuantities.billing.boqForm.lineNo', 'Line no. (optional)')}
            value={lineNoField.value} onChange={lineNoField.onChange} onBlur={lineNoField.onBlur} error={lineNoField.error} />
        </FormGrid>
        {extra}
      </FormSection>
      <p className="mt-3 text-sm text-muted-foreground">{t('projectDetail.billing.boqForm.subtitle', 'Rates exclude tax. Work orders take quantities from a line when you allocate it.')}</p>
    </EntityFormModal>
  );
};

export default BoqItemFormModal;
