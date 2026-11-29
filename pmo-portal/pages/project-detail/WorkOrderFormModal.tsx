import { TaxRateFields } from '@/src/components/ui/TaxRateFields';
import { useStandaloneTaxFields } from '@/src/hooks/useStandaloneTaxFields';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  EntityFormModal,
  type SubmitError,
  TextField,
  TextArea,
  NumberField,
  SelectField,
  FormSection,
  FormGrid,
  Combobox,
  useEntityForm,
} from '@/src/components/ui';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { currencySymbol, formatMoneyInputValue, parseMoneyInputAtScale } from '@/src/lib/format';
import { validateWorkOrderAmount } from './workOrderAmountValidation';
import { useTaxTreatmentOptions } from '@/src/hooks/useTaxTreatmentOptions';
import type { WorkOrderRow, WorkOrderInput, WorkOrderPatch } from '@/src/lib/db/workOrders';
import { DateField } from '@/src/components/ui/DateField';
import type { WorkOrderProjectChoice } from '@/src/hooks/useWorkOrderProjectChoices';
import { useWorkOrderLists } from '@/src/hooks/useWorkOrderLists';
import type { WorkOrderListEntry } from '@/src/lib/db/workOrderLists';

/**
 * Create / edit a work order's BODY (#566).
 *
 * ⚑ THE TWO MODES ARE NOT THE SAME FORM, and the difference is a server control rather than a
 * layout choice:
 *   • CREATE is a plain INSERT over `0193 §5`'s grant, which DOES include `order_value` and the
 *     tax pair — and both tax columns are NOT NULL with no default, so origination is the one
 *     moment the basis can be stated on the same write as the value.
 *   • EDIT is a plain UPDATE over `0197 §5(a)`'s SHORTER grant, which does NOT. The value and its
 *     basis left the client UPDATE grant when the basis became an input to the over-commit
 *     control; they move through `set_work_order_value` afterwards, which re-stamps the witness
 *     the issue SoD reads. So this form simply does not show them in edit mode — showing a
 *     disabled field would imply a permission that does not exist anywhere.
 *
 * ⚑ NO COMPILED-IN TAX TREATMENT (OD-TAX-1). The only starting treatment is the chosen project's
 * own stated one (#3175); with none, the select starts blank and submit stays blocked until the
 * user chooses.
 *
 * ⚑ THE TAX BASIS IS THE PROJECT'S (#3175). A project with a recorded rate gives the order its rate
 * and base read-only, so the tax amount is calculated, not typed. A different basis for one order
 * is a deliberate override behind its own button. A project with no rate keeps the manual path.
 */

interface FormValues {
  projectId: string;
  title: string;
  clientPoNumber: string;
  description: string;
  orderValue: string;
  taxTreatment: string;
  taxAmount: string;
  orderDate: string;
  startDate: string;
  endDate: string;
  areaId: string;
  groupId: string;
}

/** Live entries, plus the one the work order already names (archived or not) so it never silently drops. */
const pickerOptions = (all: WorkOrderListEntry[], current: string | null | undefined) =>
  all.filter((e) => !e.archived_at || e.id === current).map((e) => ({ value: e.id, label: e.name }));

const validate = (
  v: FormValues,
  t: TFunction,
  isEdit: boolean,
  needsProject: boolean,
): Partial<Record<keyof FormValues, string>> => {
  const errors: Partial<Record<keyof FormValues, string>> = {};
  if (needsProject && !v.projectId) {
    errors.projectId = t('projectDetail.workOrderForm.errors.projectRequired', 'Choose the project this work order belongs to');
  }
  if (!v.title.trim()) {
    errors.title = t('projectDetail.workOrderForm.errors.titleRequired', 'A title is required');
  }
  if (isEdit) return errors;

  const issues = validateWorkOrderAmount(v.orderValue, v.taxTreatment, v.taxAmount);
  if (issues.value) {
    errors.orderValue = t(
      'projectDetail.workOrderForm.errors.value',
      'Enter the order value as a non-negative amount with at most 2 decimal places',
    );
  }
  if (issues.taxTreatment) {
    errors.taxTreatment = t(
      'projectDetail.workOrderForm.errors.treatmentRequired',
      'Choose whether the order value already includes tax',
    );
  }
  if (issues.taxAmount === 'taxAmount') {
    errors.taxAmount = t(
      'projectDetail.workOrderForm.errors.taxAmount',
      'Enter the tax amount (0 if there is no tax)',
    );
  }
  if (issues.taxAmount === 'inclusiveTaxTooLarge') {
    errors.taxAmount = t(
      'projectDetail.workOrderForm.errors.inclusiveTaxTooLarge',
      'An inclusive order value already contains its tax, so the tax cannot be larger than the value itself',
    );
  }
  return errors;
};

interface WorkOrderFormModalProps {
  /** null = create a Draft; a row = edit that Draft's body. */
  workOrder: WorkOrderRow | null;
  currencySymbolPrefix: string;
  onClose: () => void;
  /** Create only. Receives the chosen project when `project` is supplied. */
  onCreate?: (input: WorkOrderInput, projectId?: string) => Promise<void>;
  /** Edit only. */
  onUpdate?: (id: string, patch: WorkOrderPatch) => Promise<void>;
  /**
   * Create only (the Work orders page and a project's Work orders tab): adds the Project field first.
   * `lockedId` presets it and locks it (opened from one project's tab); without it the person chooses.
   */
  project?: { options: WorkOrderProjectChoice[]; lockedId?: string };
}

const rateText = (rate: number | null | undefined) => (rate == null ? '' : formatMoneyInputValue(rate));
const baseText = (tax: WorkOrderProjectChoice['tax']) => `${tax?.numerator ?? 1}/${tax?.denominator ?? 1}`;

const WorkOrderFormModal: React.FC<WorkOrderFormModalProps> = ({
  workOrder,
  currencySymbolPrefix,
  onClose,
  onCreate,
  onUpdate,
  project,
}) => {
  const { t } = useTranslation('project');
  const isEdit = !!workOrder;
  const needsProject = !isEdit && Boolean(project);

  const initialProject = project?.options.find((o) => o.value === project.lockedId) ?? null;
  const validateWithT = useCallback((v: FormValues) => validate(v, t, isEdit, needsProject), [t, isEdit, needsProject]);

  const form = useEntityForm<FormValues>({
    initialValues: {
      projectId: project?.lockedId ?? '',
      title: workOrder?.title ?? '',
      clientPoNumber: workOrder?.client_po_number ?? '',
      description: workOrder?.description ?? '',
      // On create the treatment starts as the project's own, else blank (OD-TAX-1). In edit mode these
      // three are not rendered at all; they stay in the shape so one validator covers both modes.
      orderValue: '',
      taxTreatment: (!workOrder && initialProject?.tax?.treatment) || '',
      taxAmount: '',
      orderDate: workOrder?.order_date ?? '',
      startDate: workOrder?.start_date ?? '',
      endDate: workOrder?.end_date ?? '',
      areaId: workOrder?.area_id ?? '',
      groupId: workOrder?.group_id ?? '',
    },
    validate: validateWithT,
    idPrefix: 'work-order-form',
    module: 'work-orders',
    requiredFields: isEdit
      ? ['title']
      : [...(needsProject ? (['projectId'] as const) : []), 'title', 'orderValue', 'taxTreatment', 'taxAmount'],
  });

  const projectField = form.fieldProps('projectId');
  const chosenProject = project?.options.find((o) => o.value === form.values.projectId) ?? null;
  const moneyPrefix = chosenProject ? currencySymbol(chosenProject.currency) : currencySymbolPrefix;
  const titleField = form.fieldProps('title');
  const poField = form.fieldProps('clientPoNumber');
  const descField = form.fieldProps('description');
  const valueField = form.fieldProps('orderValue');
  const treatmentField = form.fieldProps('taxTreatment');
  const taxField = form.fieldProps('taxAmount');
  const basis = chosenProject?.tax;
  const taxFields = useStandaloneTaxFields(form.values.orderValue, form.values.taxTreatment, form.values.taxAmount, (v) => form.setValue('taxAmount', v), rateText(initialProject?.tax?.rate), baseText(initialProject?.tax));
  const [override, setOverride] = useState(false);
  const projectHasRate = basis?.rate != null;
  const { setRateRaw, setBaseRaw } = taxFields;
  const { setValue } = form;
  const resetToProjectBasis = useCallback(() => {
    setOverride(false);
    setRateRaw(rateText(basis?.rate));
    setBaseRaw(baseText(basis));
  }, [basis, setRateRaw, setBaseRaw]);
  // A newly chosen project brings its own basis and treatment; the first render already has the preset one.
  const shownProject = useRef(form.values.projectId);
  useEffect(() => {
    if (shownProject.current === form.values.projectId) return;
    shownProject.current = form.values.projectId;
    resetToProjectBasis();
    if (basis?.treatment) setValue('taxTreatment', basis.treatment);
  }, [form.values.projectId, basis, resetToProjectBasis, setValue]);
  const orderDateField = form.fieldProps('orderDate');
  const startField = form.fieldProps('startDate');
  const endField = form.fieldProps('endDate');
  const areaField = form.fieldProps('areaId');
  const groupField = form.fieldProps('groupId');
  // #2668: the pickers exist only while the organisation keeps such a list (FR-WAG-007).
  const lists = useWorkOrderLists();
  const showAreas = lists.liveAreas.length > 0 || Boolean(workOrder?.area_id);
  const showGroups = lists.liveGroups.length > 0 || Boolean(workOrder?.group_id);
  const areaOptions = pickerOptions(lists.areas, workOrder?.area_id);
  const groupOptions = pickerOptions(lists.groups, workOrder?.group_id);

  // Domain + prose from the one shared source, so this form, the value modal and the
  // contract-value editor cannot drift apart on what the two treatments are or say.
  const { options: taxOptions, placeholder: taxPlaceholder } = useTaxTreatmentOptions();

  const errorSummary = (() => {
    const items: { fieldId: string; message: string }[] = [];
    if (form.errors.projectId) items.push({ fieldId: projectField.id, message: form.errors.projectId });
    if (form.errors.title) items.push({ fieldId: titleField.id, message: form.errors.title });
    if (form.errors.orderValue) items.push({ fieldId: valueField.id, message: form.errors.orderValue });
    if (form.errors.taxTreatment)
      items.push({ fieldId: treatmentField.id, message: form.errors.taxTreatment });
    if (form.errors.taxAmount) items.push({ fieldId: taxField.id, message: form.errors.taxAmount });
    return items.length > 0 ? items : undefined;
  })();

  const blankToNull = (s: string) => (s.trim() === '' ? null : s.trim());

  // #559 / AC-ERR-001: a rejected save must leave PERSISTENT evidence in the dialog. The toast
  // auto-dismisses after 4s, ~700px from where the user is looking, after which the modal is
  // indistinguishable from a pristine form with data in it — so the save looks like it worked.
  const [saveError, setSaveError] = useState<SubmitError | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void form.handleSubmit(async (values) => {
      try {
        if (isEdit && workOrder) {
          await onUpdate?.(workOrder.id, {
            title: values.title.trim(),
            clientPoNumber: blankToNull(values.clientPoNumber),
            description: blankToNull(values.description),
            orderDate: blankToNull(values.orderDate),
            startDate: blankToNull(values.startDate),
            endDate: blankToNull(values.endDate),
            ...(showAreas ? { areaId: blankToNull(values.areaId) } : {}),
            ...(showGroups ? { groupId: blankToNull(values.groupId) } : {}),
          });
          return;
        }
        // Re-parse with the same scale-2 locale parser used by validation before persisting.
        const value = parseMoneyInputAtScale(values.orderValue, 2);
        const tax = taxFields.facts;
        if (value === null || tax === null) return;
        const input: WorkOrderInput = {
          title: values.title.trim(),
          clientPoNumber: blankToNull(values.clientPoNumber),
          description: blankToNull(values.description),
          orderValue: value,
          taxTreatment: tax.taxTreatment,
          taxAmount: tax.taxAmount,
          taxRate: tax.taxRate, taxBaseNumerator: tax.taxBaseNumerator, taxBaseDenominator: tax.taxBaseDenominator,
          orderDate: blankToNull(values.orderDate),
          startDate: blankToNull(values.startDate),
          endDate: blankToNull(values.endDate),
          ...(showAreas ? { areaId: blankToNull(values.areaId) } : {}),
          ...(showGroups ? { groupId: blankToNull(values.groupId) } : {}),
          ...(chosenProject ? { currency: chosenProject.currency } : {}),
        };
        if (needsProject) await onCreate?.(input, values.projectId);
        else await onCreate?.(input);
      } catch (err) {
        const { headline, detail } = classifyMutationError(err);
        setSaveError({ headline, detail });
      }
    });
  };

  return (
    <EntityFormModal
      open
      width="lg"
      title={
        isEdit
          ? t('projectDetail.workOrderForm.editTitle', 'Edit work order')
          : t('projectDetail.workOrderForm.newTitle', 'New work order')
      }
      submitLabel={
        isEdit
          ? t('projectDetail.workOrderForm.save', 'Save work order')
          : t('projectDetail.workOrderForm.create', 'Create draft')
      }
      onSubmit={handleSubmit}
      submitError={saveError}
      onClose={onClose}
      loading={form.isSubmitting}
      dirty={form.isDirty}
      submitDisabled={!form.isComplete || (!isEdit && taxFields.facts === null)}
      errorSummary={errorSummary}
    >
      <FormSection legend={t('projectDetail.workOrderForm.detailsLegend', 'The client’s order')}>
        <FormGrid>
          {needsProject && project && (
            <div className="col-span-full">
              <Combobox
                id={projectField.id}
                label={t('projectDetail.workOrderForm.project', 'Project')}
                noun="project"
                placeholder={t('projectDetail.workOrderForm.projectPlaceholder', 'Choose a project')}
                required={!project.lockedId}
                value={form.values.projectId || null}
                selectedOption={chosenProject}
                onChange={(v) => form.setValue('projectId', v)}
                loadOptions={async () => project.options}
                disabled={Boolean(project.lockedId)}
                error={projectField.error}
                helper={project.options.length === 0 ? t('projectDetail.workOrderForm.noProjects', 'There is no project to add a work order to yet.') : undefined}
              />
            </div>
          )}
          <TextField
            id={poField.id}
            label={t('projectDetail.workOrderForm.clientPoNumber', 'Client reference')}
            value={poField.value}
            onChange={poField.onChange}
            onBlur={poField.onBlur}
            helper={t(
              'projectDetail.workOrderForm.clientPoHelper',
              'The number on the client’s work order or PO. Ours is issued by the system.',
            )}
          />
          <DateField
            id={orderDateField.id}
            label={t('projectDetail.workOrderForm.orderDate', 'Order date')}
            value={orderDateField.value}
            onChange={orderDateField.onChange}
            onBlur={orderDateField.onBlur}
          />
          <TextField
            id={titleField.id}
            label={t('projectDetail.workOrderForm.title', 'Title')}
            required
            value={titleField.value}
            onChange={titleField.onChange}
            onBlur={titleField.onBlur}
            error={titleField.error}
            placeholder={t(
              'projectDetail.workOrderForm.titlePlaceholder',
              'e.g. Phase 1 fabrication',
            )}
            fullWidth
          />
          <DateField
            id={startField.id}
            label={t('projectDetail.workOrderForm.startDate', 'Start date')}
            value={startField.value}
            onChange={startField.onChange}
            onBlur={startField.onBlur}
          />
          <DateField
            id={endField.id}
            label={t('projectDetail.workOrderForm.endDate', 'End date')}
            value={endField.value}
            onChange={endField.onChange}
            onBlur={endField.onBlur}
          />
          {showAreas && (
            <SelectField
              id={areaField.id}
              label={t('projectDetail.workOrderForm.area', 'Area')}
              value={areaField.value}
              onChange={areaField.onChange}
              onBlur={areaField.onBlur}
              options={[{ value: '', label: t('projectDetail.workOrderForm.noArea', 'No area') }, ...areaOptions]}
              data-testid="wo-area"
            />
          )}
          {showGroups && (
            <SelectField
              id={groupField.id}
              label={t('projectDetail.workOrderForm.group', 'Group')}
              value={groupField.value}
              onChange={groupField.onChange}
              onBlur={groupField.onBlur}
              options={[{ value: '', label: t('projectDetail.workOrderForm.noGroup', 'No group') }, ...groupOptions]}
              data-testid="wo-group"
            />
          )}
          <TextArea
            id={descField.id}
            label={t('projectDetail.workOrderForm.description', 'Scope')}
            value={descField.value}
            onChange={descField.onChange}
            onBlur={descField.onBlur}
            fullWidth
            rows={3}
          />
        </FormGrid>
      </FormSection>

      {!isEdit && (
        <FormSection legend={t('projectDetail.workOrderForm.valueLegend', 'Value and tax basis')}>
          <FormGrid>
            <NumberField
              id={valueField.id}
              label={t('projectDetail.workOrderForm.orderValue', 'Order value')}
              required
              prefix={moneyPrefix}
              value={valueField.value}
              onChange={valueField.onChange}
              onBlur={valueField.onBlur}
              error={valueField.error}
              localeAware
              data-testid="wo-order-value"
            />
            <SelectField
              id={treatmentField.id}
              label={t('projectDetail.workOrderForm.taxTreatment', 'Tax treatment')}
              required
              value={treatmentField.value}
              onChange={treatmentField.onChange}
              onBlur={treatmentField.onBlur}
              error={treatmentField.error}
              placeholder={taxPlaceholder}
              options={taxOptions}
              data-testid="wo-tax-treatment"
            />
            <div className="col-span-full">
              <TaxRateFields fields={taxFields} fromProject={projectHasRate && !override ? t('projectDetail.workOrderForm.basisFromProject', 'From the project.') : undefined} />
              {projectHasRate && (
                <button type="button" className="mt-1 text-sm text-primary underline underline-offset-2"
                  onClick={override ? resetToProjectBasis : () => setOverride(true)} data-testid="wo-tax-basis-override">
                  {override
                    ? t('projectDetail.workOrderForm.useProjectBasis', 'Use the project’s tax basis')
                    : t('projectDetail.workOrderForm.overrideBasis', 'Use a different tax basis for this order')}
                </button>
              )}
            </div>
            <NumberField
              id={taxField.id}
              label={t('projectDetail.workOrderForm.taxAmount', 'Tax amount')}
              required
              prefix={moneyPrefix}
              value={taxField.value}
              readOnly={taxFields.hasRate}
              onChange={taxField.onChange}
              onBlur={taxField.onBlur}
              error={taxField.error}
              helper={t('projectDetail.workOrderForm.taxAmountHelper', 'Enter 0 if there is no tax.')}
              localeAware
              data-testid="wo-tax-amount"
            />
          </FormGrid>
        </FormSection>
      )}
      <p className="mt-3 text-sm text-muted-foreground">{isEdit
          ? t(
              'projectDetail.workOrderForm.editSubtitle',
              'Only a draft can be edited. The value and its tax basis are set separately, so the person who set them is recorded.',
            )
          : t(
              'projectDetail.workOrderForm.newSubtitle',
              'Record the client’s purchase order against the project’s contract. It starts as a draft and draws down the contract only once it is issued.',
            )}</p>
    </EntityFormModal>
  );
};

export default WorkOrderFormModal;
