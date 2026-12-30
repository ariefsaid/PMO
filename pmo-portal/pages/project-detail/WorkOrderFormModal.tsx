import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { type SubmitError, FormSection, FormGrid, useEntityForm } from '@/src/components/blocks/form';
import { NumberField, TextField, TextArea, SelectField, Combobox } from '@/src/components/blocks/fields';
import { useTaxTreatmentOptions } from '@/src/hooks/useTaxTreatmentOptions';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { currencySymbol, formatMoneyInputValue, parseMoneyInputAtScale } from '@/src/lib/format';
import { validateWorkOrderAmount } from './workOrderAmountValidation';
import { parseStandaloneTaxFacts, parseTaxBaseFraction } from '@/src/lib/taxTreatment';
import { TaxBasisLabel } from '@/src/components/blocks/figures';
import type { WorkOrderRow, WorkOrderInput, WorkOrderPatch } from '@/src/lib/db/workOrders';
import { DateField } from '@/src/components/blocks/fields';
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
 * New drafts inherit configured project facts; tax setup belongs on the project.
 */

interface FormValues {
  projectId: string;
  title: string;
  clientPoNumber: string;
  description: string;
  orderValue: string;
  orderDate: string;
  startDate: string;
  endDate: string;
  areaId: string;
  groupId: string;
  shortName: string;
  workOrderTypeId: string;
}

/** The longest short name the database accepts (3183). */
const SHORT_NAME_MAX = 40;

/** Live entries, plus the one the work order already names (archived or not) so it never silently drops. */
const pickerOptions = (all: WorkOrderListEntry[], current: string | null | undefined) =>
  all.filter((e) => !e.archived_at || e.id === current).map((e) => ({ value: e.id, label: e.name }));
/** The same rule for the work order types, which carry one label. */
const typeOptions = (all: { id: string; label: string; archived_at: string | null }[], current: string | null | undefined) =>
  all.filter((e) => !e.archived_at || e.id === current).map((e) => ({ value: e.id, label: e.label }));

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
  if (v.shortName.trim().length > SHORT_NAME_MAX) {
    errors.shortName = t('projectDetail.workOrderForm.errors.shortNameLimit', 'A short name has at most {{max}} characters', { max: SHORT_NAME_MAX });
  }
  if (isEdit) return errors;

  // Only the value can be wrong here: the tax is calculated, and Create stays disabled until it can be.
  const issues = validateWorkOrderAmount(v.orderValue, '', '');
  if (issues.value) {
    errors.orderValue = t(
      'projectDetail.workOrderForm.errors.value',
      'Enter the order value as a non-negative amount with at most 2 decimal places',
    );
  }
  // #3485: same rule as the database check on work_orders (end_date >= start_date when both are set).
  if (v.startDate && v.endDate && v.endDate < v.startDate) {
    errors.endDate = t('projectDetail.workOrderForm.errors.endBeforeStart', 'End date must be on or after the start date.');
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
  project?: { options: WorkOrderProjectChoice[]; lockedId?: string; refresh?: () => Promise<void> };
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
  // The words of a refused save.
  useTranslation('refusals');
  const isEdit = !!workOrder;
  const needsProject = !isEdit && Boolean(project);

  const [orderTax, setOrderTax] = useState<{projectId: string; treatment?: string; base?: string}>();
  const { options: taxOptions, placeholder: taxPlaceholder } = useTaxTreatmentOptions();
  const calculateTax = useCallback((projectId: string, amount: string) => {
    const basis = project?.options.find((o) => o.value === projectId)?.tax;
    const custom = orderTax?.projectId === projectId ? orderTax : undefined;
    return basis?.rate != null ? parseStandaloneTaxFacts(custom?.treatment ?? basis.treatment ?? '', '', amount, rateText(basis.rate), custom?.base ?? baseText(basis)) : null;
  }, [project, orderTax]);
  const validateWithT = useCallback((v: FormValues) => validate(v, t, isEdit, needsProject), [t, isEdit, needsProject]);

  const form = useEntityForm<FormValues>({
    initialValues: {
      projectId: project?.lockedId ?? '',
      title: workOrder?.title ?? '',
      clientPoNumber: workOrder?.client_po_number ?? '',
      description: workOrder?.description ?? '',
      // Not rendered in edit mode; it stays in the shape so one validator covers both modes.
      orderValue: '',
      orderDate: workOrder?.order_date ?? '',
      startDate: workOrder?.start_date ?? '',
      endDate: workOrder?.end_date ?? '',
      areaId: workOrder?.area_id ?? '',
      groupId: workOrder?.group_id ?? '',
      shortName: workOrder?.short_name ?? '',
      workOrderTypeId: workOrder?.work_order_type_id ?? '',
    },
    validate: validateWithT,
    idPrefix: 'work-order-form',
    module: 'work-orders',
    requiredFields: isEdit
      ? ['title']
      : [...(needsProject ? (['projectId'] as const) : []), 'title', 'orderValue'],
  });

  const projectField = form.fieldProps('projectId');
  const chosenProject = project?.options.find((o) => o.value === form.values.projectId) ?? null;
  const moneyPrefix = chosenProject ? currencySymbol(chosenProject.currency) : currencySymbolPrefix;
  const titleField = form.fieldProps('title');
  const poField = form.fieldProps('clientPoNumber');
  const descField = form.fieldProps('description');
  const valueField = form.fieldProps('orderValue');
  const basis = chosenProject?.tax;
  const projectTaxReady = basis?.rate != null && parseStandaloneTaxFacts(basis.treatment ?? '', '', '0', rateText(basis.rate), baseText(basis)) !== null;
  const taxFacts = projectTaxReady ? calculateTax(form.values.projectId, form.values.orderValue) : null;
  const customTax = orderTax?.projectId === form.values.projectId ? orderTax : undefined;
  const updateTax = (patch: {treatment?: string; base?: string}) => setOrderTax({ ...customTax, projectId: form.values.projectId, ...patch });
  const orderDateField = form.fieldProps('orderDate');
  const startField = form.fieldProps('startDate');
  const endField = form.fieldProps('endDate');
  const areaField = form.fieldProps('areaId');
  const groupField = form.fieldProps('groupId');
  const shortNameField = form.fieldProps('shortName');
  const typeField = form.fieldProps('workOrderTypeId');
  // #2668: the pickers exist only while the organisation keeps such a list (FR-WAG-007).
  const lists = useWorkOrderLists();
  const showAreas = lists.liveAreas.length > 0 || Boolean(workOrder?.area_id);
  const showGroups = lists.liveGroups.length > 0 || Boolean(workOrder?.group_id);
  const areaOptions = pickerOptions(lists.areas, workOrder?.area_id);
  const groupOptions = pickerOptions(lists.groups, workOrder?.group_id);
  // #3952: the type picker shows only while the organisation keeps a live type, or the work order already names one.
  const showTypes = (lists.liveTypes ?? []).length > 0 || Boolean(workOrder?.work_order_type_id);
  const workOrderTypeOptions = typeOptions(lists.types ?? [], workOrder?.work_order_type_id);

  const errorSummary = (() => {
    const items: { fieldId: string; message: string }[] = [];
    if (form.errors.projectId) items.push({ fieldId: projectField.id, message: form.errors.projectId });
    if (form.errors.title) items.push({ fieldId: titleField.id, message: form.errors.title });
    if (form.errors.orderValue) items.push({ fieldId: valueField.id, message: form.errors.orderValue });
    if (form.errors.shortName) items.push({ fieldId: shortNameField.id, message: form.errors.shortName });
    if (form.errors.endDate) items.push({ fieldId: endField.id, message: form.errors.endDate });
    return items.length > 0 ? items : undefined;
  })();

  const blankToNull = (s: string) => (s.trim() === '' ? null : s.trim());
  // Only a value that changed is sent, so a save that touched neither makes no extra call (the writer admits the same people as
  // the area and group). A new work order with an empty short name and no type sends neither; an edit that clears one sends null.
  const shortNameAndType = (values: FormValues) => {
    const shortName = blankToNull(values.shortName);
    const typeId = blankToNull(values.workOrderTypeId);
    const shortNameChanged = shortName !== (workOrder?.short_name ?? null);
    const typeChanged = typeId !== (workOrder?.work_order_type_id ?? null);
    return {
      ...(shortNameChanged ? { shortName } : {}),
      ...(showTypes && typeChanged ? { workOrderTypeId: typeId } : {}),
    };
  };

  // #559 / AC-ERR-001: a rejected save must leave PERSISTENT evidence in the dialog. The toast
  // auto-dismisses after 4s, ~700px from where the user is looking, after which the modal is
  // indistinguishable from a pristine form with data in it — so the save looks like it worked.
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const [refreshingTax, setRefreshingTax] = useState(false);
  const [refreshTaxFailed, setRefreshTaxFailed] = useState<string | null>(null);
  const refreshProjectTax = async () => {
    if (!project?.refresh || refreshingTax) return;
    setRefreshingTax(true);
    setRefreshTaxFailed(null);
    try { await project.refresh(); }
    catch { setRefreshTaxFailed(form.values.projectId); }
    finally { setRefreshingTax(false); }
  };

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
            ...shortNameAndType(values),
          });
          return;
        }
        // Re-parse with the same scale-2 locale parser used by validation before persisting.
        const value = parseMoneyInputAtScale(values.orderValue, 2);
        const tax = taxFacts;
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
          ...shortNameAndType(values),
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
      submitDisabled={!form.isComplete || (!isEdit && (taxFacts === null || refreshingTax))}
      errorSummary={errorSummary}
    >
      <FormSection legend={t('projectDetail.workOrderForm.detailsLegend', 'The client’s order')}>
        <FormGrid>
          {needsProject && project && (
            <div className="col-span-full">
              <Combobox searchSurface="project-picker" module="workOrders"
                id={projectField.id}
                label={t('projectDetail.workOrderForm.project', 'Project')}
                noun="project"
                placeholder={t('projectDetail.workOrderForm.projectPlaceholder', 'Choose a project')}
                required={!project.lockedId}
                value={form.values.projectId || null}
                selectedOption={chosenProject}
                onChange={(v) => { setOrderTax(undefined); form.setValue('projectId', v); }}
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
            error={endField.error}
          />
          {showAreas && (
            <Combobox searchSurface="work-order-area-picker" module="workOrders"
              id={areaField.id}
              label={t('projectDetail.workOrderForm.area', 'Area')}
              noun="area"
              value={areaField.value || null}
              selectedOption={areaOptions.find((o) => o.value === areaField.value) ?? null}
              onChange={areaField.onChange}
              clearable
              onClear={() => areaField.onChange('')}
              placeholder={t('projectDetail.workOrderForm.noArea', 'No area')}
              loadOptions={() => Promise.resolve(areaOptions)}
            />
          )}
          {showGroups && (
            <Combobox searchSurface="work-order-group-picker" module="workOrders"
              id={groupField.id}
              label={t('projectDetail.workOrderForm.group', 'Group')}
              noun="group"
              value={groupField.value || null}
              selectedOption={groupOptions.find((o) => o.value === groupField.value) ?? null}
              onChange={groupField.onChange}
              clearable
              onClear={() => groupField.onChange('')}
              placeholder={t('projectDetail.workOrderForm.noGroup', 'No group')}
              loadOptions={() => Promise.resolve(groupOptions)}
            />
          )}
          <TextField
            id={shortNameField.id}
            label={t('projectDetail.workOrderForm.shortName', 'Short name')}
            value={shortNameField.value}
            onChange={shortNameField.onChange}
            onBlur={shortNameField.onBlur}
            error={shortNameField.error}
            helper={t('projectDetail.workOrderForm.shortNameHelper', 'A name of up to {{max}} characters.', { max: SHORT_NAME_MAX })}
          />
          {showTypes && (
            <Combobox searchSurface="work-order-type-picker" module="workOrders"
              id={typeField.id}
              label={t('projectDetail.workOrderForm.type', 'Type')}
              noun="type"
              value={typeField.value || null}
              selectedOption={workOrderTypeOptions.find((o) => o.value === typeField.value) ?? null}
              onChange={typeField.onChange}
              clearable
              onClear={() => typeField.onChange('')}
              placeholder={t('projectDetail.workOrderForm.noType', 'No type')}
              loadOptions={() => Promise.resolve(workOrderTypeOptions)}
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
            {projectTaxReady && <>
              <SelectField id="work-order-form-taxTreatment" label={t('projectDetail.workOrderForm.taxTreatment', 'Tax treatment')}
                required value={customTax?.treatment ?? basis?.treatment ?? ''} onChange={(treatment) => updateTax({treatment})}
                options={taxOptions} placeholder={taxPlaceholder} data-testid="wo-tax-treatment" />
              <div className="col-span-full">
                <button type="button" className="min-h-11 text-primary-text underline underline-offset-2" data-testid="wo-tax-basis-override"
                  onClick={() => updateTax({base: customTax?.base === undefined ? baseText(basis) : undefined})}>
                  {customTax?.base === undefined
                    ? t('projectDetail.workOrderForm.overrideBasis', 'Use a different tax basis for this order')
                    : t('projectDetail.workOrderForm.useProjectBasis', 'Use the project’s tax basis')}
                </button>
                {customTax?.base !== undefined && <TextField label={t('tax.fields.base', 'Tax base (DPP)')}
                  value={customTax.base} onChange={(base) => updateTax({base})}
                  error={!parseTaxBaseFraction(customTax.base)
                    ? t('tax.fields.baseError', 'Use a positive fraction no greater than 1, such as 11/12.') : undefined} />}
              </div>
            </>}
            <div className="col-span-full text-sm text-foreground" role="status">
              {projectTaxReady ? <>
                <TaxBasisLabel treatment={customTax?.treatment ?? basis?.treatment} taxRate={basis?.rate} taxBaseNumerator={taxFacts?.taxBaseNumerator ?? basis?.numerator} taxBaseDenominator={taxFacts?.taxBaseDenominator ?? basis?.denominator} />
                {taxFacts && <p>{t('projectDetail.workOrderForm.calculatedTax', 'Tax: {{currency}} {{amount}}', {currency: moneyPrefix, amount: formatMoneyInputValue(taxFacts.taxAmount)})}</p>}
              </> : chosenProject ? <>
                <p>{t('projectDetail.workOrderForm.setupMissing', 'Project tax is not configured. Ask Finance, an Executive or an Admin to set it up.')}</p>
                <div className="flex flex-wrap items-center gap-x-3">
                <a className="inline-flex min-h-11 items-center text-primary-text underline underline-offset-2" href={`/projects/${encodeURIComponent(chosenProject.value)}?edit=contract-value`} target="_blank" rel="noopener noreferrer">{t('projectDetail.workOrderForm.openTaxSetup', 'Open project tax setup (new tab)')}</a>
                {project?.refresh && <button type="button" className="min-h-11 text-primary-text underline underline-offset-2 disabled:opacity-60" disabled={refreshingTax} onClick={() => { void refreshProjectTax(); }}>
                  {refreshingTax ? t('projectDetail.workOrderForm.refreshingTax', 'Refreshing project tax…') : t('projectDetail.workOrderForm.refreshTax', 'Refresh project tax')}
                </button>}
                </div>
                {refreshTaxFailed === form.values.projectId && <p role="alert">{t('projectDetail.workOrderForm.refreshTaxFailed', 'Could not refresh project tax. Try again.')}</p>}
              </> : <p>{t('projectDetail.workOrderForm.chooseProjectTax', 'Choose a project to see its tax setup.')}</p>}
            </div>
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
