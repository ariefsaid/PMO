/**
 * PanelEditorForm — EntityFormModal-based panel editor (I4, FR-VB-031..035, OD-VB-3).
 *
 * All option lists are derived from ENTITY_WHITELIST and registry.keys() so it is
 * impossible to construct an off-whitelist QuerySpec via the UI (NFR-VB-SEC-001).
 *
 * Props:
 *   open           — whether the modal is open (owner state)
 *   initialPanel   — null (add mode) | PanelSpec (edit mode)
 *   onConfirm(p)   — called with the assembled PanelSpec when the form is submitted
 *   onClose()      — called when the modal is closed (cancel/discard)
 */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { rowActionName } from '@/src/lib/ui/rowActionName';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, FormSection, FieldError } from '@/src/components/blocks/form';
import { DateField, SelectField, TextField, type SelectOption } from '@/src/components/blocks/fields';
import {
  ENTITY_WHITELIST,
  MAX_PANEL_COLUMN_SPAN,
  MAX_QUERY_LIMIT,
  VALID_FILTER_OPS,
} from '@/src/lib/viewspec/types';
import { registry } from '@/src/lib/viewspec/registry';
import type {
  PanelSpec,
  QuerySpec,
  WhitelistedEntity,
  AggregateFn,
  FilterClause,
} from '@/src/lib/viewspec/types';

// ── Types ─────────────────────────────────────────────────────────────────────

interface FilterRow {
  column: string;
  op: string;
  value: string;
}

interface FormState {
  primitive: string;
  entity: WhitelistedEntity | '';
  selectedColumns: string[];
  filters: FilterRow[];
  groupBy: string;
  aggregateFn: AggregateFn | '';
  aggregateColumn: string;
  aggregateAlias: string;
  timeRangeColumn: string;
  timeRangeFrom: string;
  timeRangeTo: string;
  orderByColumn: string;
  orderByDir: 'asc' | 'desc';
  limit: string;
  label: string;
  colSpan: string;
}

function emptyForm(): FormState {
  return {
    primitive: '',
    entity: '',
    selectedColumns: [],
    filters: [],
    groupBy: '',
    aggregateFn: '',
    aggregateColumn: '',
    aggregateAlias: '',
    timeRangeColumn: '',
    timeRangeFrom: '',
    timeRangeTo: '',
    orderByColumn: '',
    orderByDir: 'asc',
    limit: '',
    label: '',
    colSpan: '',
  };
}

function panelToForm(panel: PanelSpec): FormState {
  const qs = panel.querySpec;
  return {
    primitive: panel.primitive,
    entity: qs.entity,
    selectedColumns: [...qs.select],
    filters: (qs.filters ?? []).map((f) => ({
      column: f.column,
      op: f.op,
      value: Array.isArray(f.value) ? (f.value as string[]).join(',') : String(f.value),
    })),
    groupBy: qs.groupBy ?? '',
    aggregateFn: qs.aggregate?.fn ?? '',
    aggregateColumn: qs.aggregate?.column ?? '',
    aggregateAlias: qs.aggregate?.alias ?? '',
    timeRangeColumn: qs.timeRange?.column ?? '',
    timeRangeFrom: qs.timeRange?.from ?? '',
    timeRangeTo: qs.timeRange?.to ?? '',
    orderByColumn: qs.orderBy?.column ?? '',
    orderByDir: qs.orderBy?.dir ?? 'asc',
    limit: qs.limit !== undefined ? String(qs.limit) : '',
    label: (panel.props?.label as string | undefined) ?? '',
    colSpan: panel.layout?.colSpan !== undefined ? String(panel.layout.colSpan) : '',
  };
}

// Filter ops minus date-range (date-range is only via the time-range compound field)
const FORM_FILTER_OPS: SelectOption[] = Array.from(VALID_FILTER_OPS)
  .filter((op) => op !== 'date-range')
  .map((op) => ({ value: op, label: op }));

const PROJECT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// undefined omits the optional field, and null marks a draft value the author needs to fix.
function parseOptionalWholeNumber(draft: string, max: number): number | undefined | null {
  const value = draft.trim();
  if (value === '') return undefined;
  const number = Number(value);
  return /^\d+$/.test(value) && number >= 1 && number <= max ? number : null;
}

interface PanelEditorFormProps {
  open: boolean;
  /** null = add mode; PanelSpec = edit mode (pre-populated) */
  initialPanel: PanelSpec | null;
  onConfirm: (panel: PanelSpec) => void;
  onClose: () => void;
}

const PanelEditorForm: React.FC<PanelEditorFormProps> = ({
  open,
  initialPanel,
  onConfirm,
  onClose,
}) => {
  const { t } = useTranslation(['common', 'viewBuilder']);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [initialState, setInitialState] = useState<FormState>(emptyForm);

  // Reset or pre-populate when the modal opens
  useEffect(() => {
    if (!open) return;
    const next = initialPanel ? panelToForm(initialPanel) : emptyForm();
    setForm(next);
    setInitialState(next);
  }, [open, initialPanel]);

  const dirty = JSON.stringify(form) !== JSON.stringify(initialState);

  const entityEntry =
    form.entity !== '' ? ENTITY_WHITELIST[form.entity] : null;

  // When entity changes, reset all entity-dependent fields (FR-VB-033)
  const handleEntityChange = (entity: string) => {
    setForm((prev) => ({
      ...emptyForm(),
      primitive: prev.primitive,
      entity: entity as WhitelistedEntity | '',
      label: prev.label,
      colSpan: prev.colSpan,
    }));
  };

  const toggleColumn = (col: string) => {
    setForm((prev) => ({
      ...prev,
      selectedColumns: prev.selectedColumns.includes(col)
        ? prev.selectedColumns.filter((c) => c !== col)
        : [...prev.selectedColumns, col],
    }));
  };

  const addFilter = () => {
    setForm((prev) => ({
      ...prev,
      filters: [...prev.filters, { column: '', op: 'eq', value: '' }],
    }));
  };

  const removeFilter = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      filters: prev.filters.filter((_, i) => i !== idx),
    }));
  };

  const updateFilter = (idx: number, key: keyof FilterRow, value: string) => {
    setForm((prev) => {
      const next = [...prev.filters];
      next[idx] = { ...next[idx], [key]: value };
      return { ...prev, filters: next };
    });
  };

  // tasks entity: requires a project_id eq|in filter (FR-VB-032 §4, AC-VB-006)
  const isProjectIdFilterValid = (filter: FilterRow) => {
    if (filter.column !== 'project_id' || (filter.op !== 'eq' && filter.op !== 'in')) return false;
    const values = filter.op === 'in'
      ? filter.value.split(',').map((value) => value.trim())
      : [filter.value.trim()];
    return values.length > 0 && values.every((value) => PROJECT_ID_PATTERN.test(value));
  };

  const hasInvalidProjectFilter = form.filters.some(
    (filter) => filter.column === 'project_id' && (filter.op === 'eq' || filter.op === 'in') && !isProjectIdFilterValid(filter),
  );
  const hasIncompleteFilter = form.filters.some((filter) => !filter.column || !filter.op || !filter.value.trim());
  const tasksFilterSatisfied =
    form.entity !== 'tasks' ||
    (form.filters.some(isProjectIdFilterValid) && !hasInvalidProjectFilter);

  const limit = parseOptionalWholeNumber(form.limit, MAX_QUERY_LIMIT);
  const colSpan = parseOptionalWholeNumber(form.colSpan, MAX_PANEL_COLUMN_SPAN);
  const isFormComplete =
    limit !== null &&
    colSpan !== null &&
    form.primitive !== '' &&
    form.entity !== '' &&
    form.selectedColumns.length > 0 &&
    tasksFilterSatisfied &&
    !hasIncompleteFilter;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!isFormComplete) return;

    // Build QuerySpec
    const filters: FilterClause[] = form.filters
      .filter((f) => f.column && f.op && f.value)
      .map((f) => ({
        column: f.column,
        op: f.op as FilterClause['op'],
        value: f.op === 'in' ? f.value.split(',').map((v) => v.trim()) : f.value,
      }));

    const qs: QuerySpec = {
      entity: form.entity as WhitelistedEntity,
      select: [...form.selectedColumns],
      ...(filters.length > 0 && { filters }),
      ...(form.groupBy && { groupBy: form.groupBy }),
      ...(form.aggregateFn && form.aggregateColumn && form.aggregateAlias && {
        aggregate: {
          fn: form.aggregateFn as AggregateFn,
          column: form.aggregateColumn,
          alias: form.aggregateAlias,
        },
      }),
      ...(form.timeRangeColumn && form.timeRangeFrom && form.timeRangeTo && {
        timeRange: {
          column: form.timeRangeColumn,
          from: form.timeRangeFrom,
          to: form.timeRangeTo,
        },
      }),
      ...(form.orderByColumn && {
        orderBy: { column: form.orderByColumn, dir: form.orderByDir },
      }),
      ...(limit !== undefined && { limit }),
    };

    const id = initialPanel?.id ?? crypto.randomUUID().slice(0, 8);

    const layout = { ...initialPanel?.layout };
    if (colSpan !== undefined) layout.colSpan = colSpan;
    else delete layout.colSpan;

    const props = { ...initialPanel?.props };
    if (form.label) props.label = form.label;
    else delete props.label;

    const panel: PanelSpec = {
      ...initialPanel,
      id,
      primitive: form.primitive,
      querySpec: qs,
    };
    if (Object.keys(layout).length > 0) panel.layout = layout;
    else delete panel.layout;
    if (Object.keys(props).length > 0) panel.props = props;
    else delete panel.props;

    onConfirm(panel);
  };

  const primitiveOptions: SelectOption[] = registry
    .keys()
    .map((name) => ({ value: name, label: name }));

  const entityOptions: SelectOption[] = Object.keys(ENTITY_WHITELIST).map((e) => ({
    value: e,
    label: e,
  }));

  const allCols = entityEntry
    ? Array.from(entityEntry.allowedColumns).sort()
    : [];

  const groupableCols: SelectOption[] = entityEntry
    ? Array.from(entityEntry.groupableColumns)
        .sort()
        .map((c) => ({ value: c, label: c }))
    : [];

  const aggregateColOptions: SelectOption[] = (() => {
    if (!entityEntry || !form.aggregateFn) return [];
    const cols =
      form.aggregateFn === 'count'
        ? Array.from(entityEntry.allowedColumns)
        : Array.from(entityEntry.numericColumns);
    return cols.sort().map((c) => ({ value: c, label: c }));
  })();

  const dateColOptions: SelectOption[] = entityEntry
    ? Array.from(entityEntry.dateColumns)
        .sort()
        .map((c) => ({ value: c, label: c }))
    : [];

  const allowedColOptions: SelectOption[] = entityEntry
    ? Array.from(entityEntry.allowedColumns)
        .sort()
        .map((c) => ({ value: c, label: c }))
    : [];

  // C4 (GLM view-builder-new #16): the label used to come from `viewBuilder.aggregate.<fn>`, but the
  // catalogue's `aggregate` entry is a STRING, so every lookup missed and an author read the raw
  // function identifier ('count', 'avg'). One literal key per function fixes the miss; averaging is
  // "Average" and the extremes are "Lowest"/"Highest", because the screen speaks plain words.
  const aggregateFnLabel = (fn: AggregateFn): string => {
    switch (fn) {
      case 'count':
        return t('viewBuilder:aggregateFn.count', 'Count');
      case 'sum':
        return t('viewBuilder:aggregateFn.sum', 'Sum');
      case 'avg':
        return t('viewBuilder:aggregateFn.average', 'Average');
      case 'min':
        return t('viewBuilder:aggregateFn.lowest', 'Lowest');
      case 'max':
        return t('viewBuilder:aggregateFn.highest', 'Highest');
    }
  };
  const aggregateFns: SelectOption[] = (['count', 'sum', 'avg', 'min', 'max'] as const).map((fn) => ({
    value: fn,
    label: aggregateFnLabel(fn),
  }));
  const directionOptions: SelectOption[] = [
    { value: 'asc', label: t('viewBuilder.ascending', 'Ascending') },
    { value: 'desc', label: t('viewBuilder.descending', 'Descending') },
  ];

  // Warn if $current_team is entered in any filter value
  const hasTeamToken = form.filters.some((f) => f.value === '$current_team');

  return (
    <EntityFormModal
      open={open}
      title={initialPanel ? t('viewBuilder.editPanelTitle', 'Edit panel') : t('viewBuilder.addPanelTitle', 'Add panel')}
      subtitle={t('viewBuilder.configurePanel', "Configure this panel's data source")}
      submitLabel={initialPanel ? t('viewBuilder.updatePanel', 'Update panel') : t('viewBuilder.addPanelTitle', 'Add panel')}
      onSubmit={handleSubmit}
      onClose={onClose}
      submitDisabled={!isFormComplete}
      dirty={dirty}
      width="lg"
    >
      <FormGrid>
        {/* Primitive selector */}
        <SelectField
          label={t('viewBuilder.primitive', 'Primitive')}
          required
          value={form.primitive}
          options={[{ value: '', label: t('viewBuilder.selectPrimitive', '— select a primitive —') }, ...primitiveOptions]}
          onChange={(v) => setForm((p) => ({ ...p, primitive: v }))}
        />

        {/* Entity selector */}
        <SelectField
          label={t('viewBuilder.entity', 'Entity')}
          required
          value={form.entity}
          options={[{ value: '', label: t('viewBuilder.selectEntity', '— select an entity —') }, ...entityOptions]}
          onChange={handleEntityChange}
        />

        {/* tasks required-filter note (FR-VB-032 §4) */}
        {form.entity === 'tasks' && (
          <div className="col-span-2">
            <FieldError>{t('viewBuilder.tasksRequireProjectFilter', 'Tasks panels need a project filter.')}</FieldError>
          </div>
        )}

        {/* Select columns — multi-checkbox (FR-VB-032 §3) */}
        {form.entity !== '' && (
          <FormSection legend={t('viewBuilder.selectColumnsRequired', 'Select columns *')} className="col-span-full">
            <fieldset aria-label={t('viewBuilder.selectColumns', 'Select columns')} className="flex flex-wrap gap-2 border-0 p-0 m-0">
              {allCols.map((col) => (
                <label key={col} className="flex cursor-pointer items-center gap-1.5 text-[13px]">
                  <input
                    type="checkbox"
                    checked={form.selectedColumns.includes(col)}
                    onChange={() => toggleColumn(col)}
                    aria-label={col}
                  />
                  {col}
                </label>
              ))}
            </fieldset>
          </FormSection>
        )}

        {/* Filters */}
        {form.entity !== '' && (
          <FormSection legend={t('viewBuilder.filters', 'Filters')} className="col-span-full">
            {form.filters.map((f, idx) => (
              <div key={idx} className="mb-2 flex flex-wrap items-end gap-2">
                <SelectField
                  label={t('viewBuilder.filterColumn', 'Filter column')}
                  value={f.column}
                  options={[
                    { value: '', label: t('viewBuilder.columnPlaceholder', '— column —') },
                    ...allCols.map((c) => ({ value: c, label: c })),
                  ]}
                  onChange={(v) => updateFilter(idx, 'column', v)}
                />
                <SelectField
                  label={t('viewBuilder.filterOperator', 'Filter operator')}
                  value={f.op}
                  options={FORM_FILTER_OPS}
                  onChange={(v) => updateFilter(idx, 'op', v)}
                />
                <TextField
                  label={t('viewBuilder.filterValue', 'Filter value')}
                  value={f.value}
                  onChange={(v) => updateFilter(idx, 'value', v)}
                  error={
                    form.entity === 'tasks' &&
                    f.column === 'project_id' &&
                    (f.op === 'eq' || f.op === 'in') &&
                    !isProjectIdFilterValid(f)
                      ? t('viewBuilder:invalidProjectFilter', 'Choose a valid project.')
                      : undefined
                  }
                />
                <button
                  type="button"
                  aria-label={rowActionName(`${t('viewBuilder.removeFilter', 'Remove filter')} ${idx + 1}`, f.column)}
                  onClick={() => removeFilter(idx)}
                  className="self-end pb-0.5 text-[12px] text-destructive-text hover:underline"
                >
                  {t('viewBuilder.remove', 'Remove')}
                </button>
              </div>
            ))}
            {hasTeamToken && (
              <FieldError>
                {t('viewBuilder.currentTeamWarning', 'This team filter needs a team chosen, or preview fails.')}
              </FieldError>
            )}
            {hasIncompleteFilter && (
              <FieldError>{t('viewBuilder:incompleteFilter', 'Complete or remove each filter row before saving.')}</FieldError>
            )}
            <button
              type="button"
              aria-label={t('viewBuilder.addFilter', '+ Add filter')}
              onClick={addFilter}
              className="text-[12px] font-medium text-primary-text hover:underline"
            >
              {t('viewBuilder.addFilter', '+ Add filter')}
            </button>
          </FormSection>
        )}

        {/* Group by */}
        {form.entity !== '' && (
          <SelectField
            label={t('viewBuilder.groupBy', 'Group by')}
            value={form.groupBy}
            options={[{ value: '', label: t('viewBuilder.none', '— none —') }, ...groupableCols]}
            onChange={(v) => setForm((p) => ({ ...p, groupBy: v }))}
          />
        )}

        {/* Aggregate */}
        {form.entity !== '' && (
          <FormSection legend={t('viewBuilder.aggregate', 'Aggregate')} className="col-span-full">
            <div className="flex flex-wrap gap-2">
              <SelectField
                label={t('viewBuilder.aggregateFunction', 'Aggregate function')}
                value={form.aggregateFn}
                options={[{ value: '', label: t('viewBuilder.none', '— none —') }, ...aggregateFns]}
                onChange={(v) =>
                  setForm((p) => ({
                    ...p,
                    aggregateFn: v as AggregateFn | '',
                    aggregateColumn: '',
                  }))
                }
              />
              {form.aggregateFn && (
                <>
                  <SelectField
                    label={t('viewBuilder.aggregateColumn', 'Aggregate column')}
                    value={form.aggregateColumn}
                    options={[{ value: '', label: t('viewBuilder.select', '— select —') }, ...aggregateColOptions]}
                    onChange={(v) => setForm((p) => ({ ...p, aggregateColumn: v }))}
                  />
                  <TextField
                    label={t('viewBuilder.alias', 'Alias')}
                    value={form.aggregateAlias}
                    onChange={(v) => setForm((p) => ({ ...p, aggregateAlias: v }))}
                  />
                </>
              )}
            </div>
          </FormSection>
        )}

        {/* Time range */}
        {form.entity !== '' && (
          <FormSection legend={t('viewBuilder.timeRange', 'Time range')} className="col-span-full">
            <div className="flex flex-wrap gap-2">
              <SelectField
                label={t('viewBuilder.dateColumn', 'Date column')}
                value={form.timeRangeColumn}
                options={[{ value: '', label: t('viewBuilder.none', '— none —') }, ...dateColOptions]}
                onChange={(v) => setForm((p) => ({ ...p, timeRangeColumn: v }))}
              />
              {form.timeRangeColumn && (
                <>
                  <DateField
                    label={t('viewBuilder.fromDate', 'From date')}
                    value={form.timeRangeFrom}
                    onChange={(v) => setForm((p) => ({ ...p, timeRangeFrom: v }))}
                  />
                  <DateField
                    label={t('viewBuilder.toDate', 'To date')}
                    value={form.timeRangeTo}
                    onChange={(v) => setForm((p) => ({ ...p, timeRangeTo: v }))}
                  />
                </>
              )}
            </div>
          </FormSection>
        )}

        {/* Order by */}
        {form.entity !== '' && (
          <FormSection legend={t('viewBuilder.orderBy', 'Order by')} className="col-span-full">
            <div className="flex flex-wrap gap-2">
              <SelectField
                label={t('viewBuilder.orderColumn', 'Order column')}
                value={form.orderByColumn}
                options={[{ value: '', label: t('viewBuilder.none', '— none —') }, ...allowedColOptions]}
                onChange={(v) => setForm((p) => ({ ...p, orderByColumn: v }))}
              />
              {form.orderByColumn && (
                <SelectField
                  label={t('viewBuilder.direction', 'Direction')}
                  value={form.orderByDir}
                  options={directionOptions}
                  onChange={(v) =>
                    setForm((p) => ({ ...p, orderByDir: v as 'asc' | 'desc' }))
                  }
                />
              )}
            </div>
          </FormSection>
        )}

        {/* Limit */}
        <TextField
          label={t('viewBuilder.limit', 'Limit (1–500)')}
          value={form.limit}
          onChange={(v) => setForm((p) => ({ ...p, limit: v }))}
          inputMode="numeric"
          error={limit === null && t('viewBuilder:validation.wholeNumberRange', 'Enter a whole number from 1 to {{max}}.', { max: MAX_QUERY_LIMIT })}
        />

        {/* Panel label */}
        <TextField
          label={t('viewBuilder.panelLabel', 'Panel label')}
          value={form.label}
          onChange={(v) => setForm((p) => ({ ...p, label: v }))}
        />

        {/* Layout colSpan */}
        <TextField
          label={t('viewBuilder.columnSpan', 'Column span (1–4)')}
          value={form.colSpan}
          onChange={(v) => setForm((p) => ({ ...p, colSpan: v }))}
          inputMode="numeric"
          error={colSpan === null && t('viewBuilder:validation.wholeNumberRange', 'Enter a whole number from 1 to {{max}}.', { max: MAX_PANEL_COLUMN_SPAN })}
        />
      </FormGrid>
    </EntityFormModal>
  );
};

export default PanelEditorForm;
