import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { ListPage } from '@/src/components/templates/ListPage';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FormGrid, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { Combobox, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ExportButton } from '@/src/components/export';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { useStockItems, useStockItemsByIds, useStockUnits } from '@/src/hooks/useStock';
import { useStandardMatchCounts, useUsageStandardMutations, useUsageStandards } from '@/src/hooks/useUsageStandards';
import { USAGE_STANDARDS_PAGE_SIZE, type UsageStandardRow, type UsageStandardInput } from '@/src/lib/repositories/usageStandards';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatNumberExact, normalizeTypedDecimal } from '@/src/lib/format';
import { unitCostFieldText } from '@/src/lib/stockFormat';

import { DataTable, useColumnVisibility, type Column, type RowMenuItem } from '@/src/components/templates/table';
import { usePageSize } from '@/src/hooks/usePageSize';
/** `0.050000` -> `0.05`; the standard is shown as typed, without trailing zeros. */
/** Typed text read in the viewer's number convention as the dot string the database takes; null when unreadable. */
const readDecimal = (text: string, scale: number): string | null => normalizeTypedDecimal(text.trim(), scale);
const plain = (v: string): string => (v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v);

type Values = { itemId: string; workUnit: string; boqCodePrefix: string; qtyPerUnit: string; marginPct: string };

/** Consumable usage standards (#2577): "this consumable, this much per unit of work", the organisation's list that work-order consumable plans are generated from. */
const UsageStandards: React.FC = () => {
  const { t } = useTranslation('usageStandards');
  const { t: tStock } = useTranslation('stock');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  // View-as shares the real login, so the server cannot tell it apart: the page keeps it read-only.
  const ctx = { record: { viewOnly: realRole !== effectiveRole } };
  const { toast } = useToast();
  const { values, setFilter, setFilters } = useUrlFilters(['item', 'unit', 'archived', 'page']);
  const page = Math.max(1, Number.parseInt(values.page || '1', 10) || 1);
  const [pageSize, setPageSize] = usePageSize(USAGE_STANDARDS_PAGE_SIZE);
  const showArchived = values.archived === 'true';
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<'none' | 'unit'>('none');
  const [form, setForm] = useState<{ row: UsageStandardRow | null } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<UsageStandardRow | null>(null);

  const list = useUsageStandards({ includeArchived: showArchived, itemId: values.item || undefined, workUnit: values.unit || undefined, page: page - 1, ...(pageSize === USAGE_STANDARDS_PAGE_SIZE ? {} : { pageSize }) });
  const counts = useStandardMatchCounts();
  // The table needs only the items its rows name. The whole catalogue is read when the item filter or the form opens (#3757).
  const allItems = useStockItems(true, { enabled: false });
  const rowItemIds = useMemo(() => [...(list.data?.rows ?? []).map((r) => r.itemId), ...(values.item ? [values.item] : [])], [list.data, values.item]);
  const items = useStockItemsByIds(rowItemIds);
  const units = useStockUnits(true);
  const m = useUsageStandardMutations();
  const canCreate = may('create', 'usageStandard', ctx);
  const canEdit = may('edit', 'usageStandard', ctx);
  const canArchive = may('archive', 'usageStandard', ctx);

  const itemOf = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i])), [items.data]);
  const unitCode = useMemo(() => new Map((units.data ?? []).map((u) => [u.id, u.code])), [units.data]);
  const loaded = list.data?.rows ?? [];
  const rows = useMemo(() => {
    const text = search.trim().toLowerCase();
    return loaded.filter((r) => !text || `${itemOf.get(r.itemId)?.code ?? ''} ${itemOf.get(r.itemId)?.name ?? ''} ${r.workUnit} ${r.boqCodePrefix ?? ''}`.toLowerCase().includes(text));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- itemOf derives from the item list
  }, [loaded, search, items.data]);
  const lookupsFailed = items.isError || units.isError;
  const state: 'loading' | 'empty' | 'error' | undefined = list.isError || lookupsFailed ? 'error'
    : list.isPending || (rowItemIds.length > 0 && items.isPending) || units.isPending ? 'loading' : rows.length === 0 ? 'empty' : undefined;
  // Retry only a read that failed and is idle; a press while it runs sends nothing (#3546).
  const inflight = useRef(new Set<string>());
  const retry = (key: string, r: { isError: boolean; isFetching?: boolean; refetch: () => unknown }) => {
    if (!r.isError || r.isFetching || inflight.current.has(key)) return;
    inflight.current.add(key);
    void Promise.resolve(r.refetch()).finally(() => inflight.current.delete(key));
  };
  const countsFailed = counts.isError && !list.isError && !lookupsFailed;
  const filtered = Boolean(values.item || values.unit || values.archived || search.trim());

  const errorCopy = (err: unknown, operation: 'create' | 'update' | 'archive'): SubmitError => {
    const dup = (err as { code?: string } | null)?.code === '23505';
    if (dup) return { headline: t('toast.failed', 'Could not save the standard'), detail: t('form.duplicate', 'A standard for this item, work unit and code prefix already exists. Edit that one instead.') };
    const { headline, detail } = classifyMutationError(err, undefined, { operation, suppressCapture: true });
    return { headline, detail };
  };

  const columns: Column<UsageStandardRow>[] = useMemo(() => {
    const dim = (r: UsageStandardRow) => (r.archivedAt ? 'opacity-60' : '');
    return [
      { key: 'item', header: t('columns.item', 'Item'), rowHeader: true, cell: (r) => {
        const it = itemOf.get(r.itemId);
        return <div className={`min-w-0 ${dim(r)}`}><span className="block truncate record-id font-semibold text-foreground">{it?.code ?? '…'}</span><span className="block truncate text-sm text-muted-foreground">{it?.name ?? ''}</span></div>;
      } },
      { key: 'unit', header: t('columns.workUnit', 'Per unit of work'), cell: (r) => <span className={dim(r)}>{r.workUnit}</span> },
      { key: 'prefix', header: t('columns.prefix', 'Contract line code'), cell: (r) => <span className={dim(r)}>{r.boqCodePrefix ? t('columns.startsWith', 'starts with {{prefix}}', { prefix: r.boqCodePrefix }) : t('columns.anyLine', 'any line')}</span> },
      { key: 'qty', header: t('columns.qty', 'Quantity'), align: 'num', cell: (r) => {
        const it = itemOf.get(r.itemId);
        return <span className={`tabular-nums ${dim(r)}`}>{formatNumberExact(Number(r.qtyPerUnit))} {it ? stockUnitCode(unitCode.get(it.unit_id) ?? '', tStock) : ''}</span>;
      }, exportValue: (r) => plain(r.qtyPerUnit) },
      { key: 'margin', header: t('columns.margin', 'Waste margin'), align: 'num', cell: (r) => <span className={`tabular-nums ${dim(r)}`}>{plain(r.marginPct)}%</span> },
      { key: 'matches', header: t('columns.matches', 'Matches now'), align: 'num', cell: (r) => {
        if (r.archivedAt) return <span className="text-muted-foreground">–</span>;
        if (counts.isError) return <span className="text-muted-foreground">{t('columns.matchesUnavailable', 'Unavailable')}</span>;
        if (!counts.data) return <span className="text-muted-foreground">…</span>;
        const n = counts.data[r.id] ?? 0;
        return n === 0
          ? <span className="text-warning-foreground">{t('columns.matchesNone', 'No lines')}</span>
          : <span className="tabular-nums">{t('columns.matchesLines', n === 1 ? '{{count}} line' : '{{count}} lines', { count: n })}</span>;
      } },
      { key: 'status', header: t('columns.status', 'Status'), cell: (r) => (r.archivedAt ? <StatusPill variant="neutral">{t('archivedBadge', 'Archived')}</StatusPill> : <span className="text-sm text-muted-foreground">{t('active', 'Active')}</span>) },
    ];
  }, [t, tStock, itemOf, unitCode, counts.data, counts.isError]);

  const rowMenu = (r: UsageStandardRow): RowMenuItem[] => {
    const out: RowMenuItem[] = [];
    if (canEdit && !r.archivedAt) out.push({ label: t('actions.edit', 'Edit'), onClick: () => setForm({ row: r }) });
    if (canArchive) out.push({ label: r.archivedAt ? t('actions.restore', 'Restore') : t('actions.archive', 'Archive'), onClick: () => (r.archivedAt ? void doArchive(r, false) : setArchiveTarget(r)) });
    return out;
  };
  async function doArchive(r: UsageStandardRow, archived: boolean) {
    try {
      await m.archive.mutateAsync({ id: r.id, archived });
      toast(archived ? t('toast.archived', 'Standard archived') : t('toast.restored', 'Standard restored'), undefined, 'success');
    } catch (err) {
      const e = errorCopy(err, 'archive');
      toast(e.headline, e.detail, 'warning');
    }
    setArchiveTarget(null);
  }

  const columnVisibility = useColumnVisibility('stock-usage-standards', columns);
  const filterDefs = [
    { key: 'item', label: t('filters.item', 'Item'), kind: 'select' as const,
      options: (items.data ?? []).filter((i) => i.id === values.item).map((i) => ({ value: i.id, label: `${i.name} · ${i.code}` })),
      loadOptions: async () => {
        const read = allItems.data ? { data: allItems.data, error: null } : await allItems.refetch();
        if (read.error) throw read.error;
        return (read.data ?? []).map((i) => ({ value: i.id, label: `${i.name} · ${i.code}` }));
      } },
    { key: 'unit', label: t('filters.workUnit', 'Work unit'), kind: 'text' as const },
    { key: 'archived', label: t('filters.showArchived', 'Show archived'), kind: 'select' as const, options: [{ value: 'true', label: t('filters.showArchived', 'Show archived') }] },
  ];

  return (
    <ListPage sectionNavigation={<StockTabs />}
      title={t('title', 'Usage standards')}
      help={<p>{t('intro', 'How much of a consumable a unit of planned work uses. Work orders turn these into a consumable plan.')}</p>}
      count={state === undefined ? rows.length : undefined}
      primaryAction={canCreate && (
        <Button variant="primary" onClick={() => setForm({ row: null })}><Icon name="plus" />{t('actions.new', 'New standard')}</Button>
      )}
      searchConfig={{
        value: search, onChange: setSearch,
        placeholder: t('filters.item', 'Item'),
        ariaLabel: t('filters.item', 'Item'),
        module: 'stock', searchSurface: 'stock-usage-standards', resultCount: state === 'loading' || state === 'error' ? undefined : rows.length,
      }}
      filterBuilder={<ListFilterChips
        defs={filterDefs}
        values={{ item: values.item, unit: values.unit, archived: values.archived }}
        onChange={(next) => setFilters({ item: next.item ?? '', unit: next.unit ?? '', archived: next.archived ?? '', page: '' })}
        testId="stock-usage-standards-filters"
      />}
      groupConfig={{
        label: t('stock:block.groupBy', 'Group by'),
        options: [
          { value: 'none', label: t('stock:block.groupNone', 'No grouping') },
          { value: 'unit', label: t('columns.workUnit', 'Per unit of work') },
        ],
        value: group,
        onChange: (next) => setGroup(next as typeof group),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      exportImport={{ content: <ExportButton rows={rows} columns={columns} entity={t('title', 'Usage standards')} /> }}
      showing={{ shown: rows.length, total: list.data?.total ?? rows.length }}
    >
      {countsFailed && (
        <ListState variant="error" quiet title={t('countsFailed.title', 'Match counts could not be loaded.')} sub={t('countsFailed.sub', 'You can still review the standards below.')}
          retryLabel={t('countsFailed.retry', 'Retry match counts')} retrying={counts.isFetching} onRetry={() => retry('counts', counts)} />
      )}
      <DataTable<UsageStandardRow>
        rows={rows}
        columns={columns}
        hiddenColumns={columnVisibility.hiddenColumns}
        groupBy={group === 'none' ? undefined : (r) => r.workUnit}
        groupHeaderSpan
        rowKey={(r) => r.id}
        state={state}
        total={state === undefined ? list.data?.total : undefined}
        pagination={{ page, pageSize, onPageChange: (p) => setFilter('page', p <= 1 ? '' : String(p)), onPageSizeChange: setPageSize }}
        onRetry={() => { retry('list', list); retry('items', items); retry('units', units); }}
        emptyTitle={filtered ? t('emptyFiltered', 'No standards match these filters') : t('empty', 'No usage standards yet')}
        emptySub={filtered ? undefined : t('emptySub', 'Add one, for example welding rod per dia-inch welded.')}
        rowMenu={canEdit || canArchive ? rowMenu : undefined}
        rowLabel={(r) => t('rowLabel', 'Standard for {{item}}, per {{unit}}', { item: itemOf.get(r.itemId)?.code ?? '', unit: r.workUnit })}
        tableId="usage-standards-table"
      />
      {form && (
        <StandardForm
          row={form.row}
          known={items.data ?? []}
          unitCode={unitCode}
          errorCopy={errorCopy}
          onClose={() => setForm(null)}
          onSave={async (input) => {
            if (form.row) await m.update.mutateAsync({ id: form.row.id, input }); else await m.create.mutateAsync(input);
            toast(form.row ? t('toast.updated', 'Standard updated') : t('toast.created', 'Standard added'), undefined, 'success');
            setForm(null);
          }}
        />
      )}
      <ConfirmDialog
        open={archiveTarget !== null}
        title={t('archiveConfirm.title', 'Archive this standard?')}
        description={t('archiveConfirm.body', 'It stops applying to new plans. Plans already generated keep their figures, and you can restore it later.')}
        confirmLabel={t('actions.archive', 'Archive')}
        tone="default"
        loading={m.archive.isPending}
        onConfirm={() => archiveTarget && void doArchive(archiveTarget, true)}
        onCancel={() => setArchiveTarget(null)}
      />
    </ListPage>
  );
};

const StandardForm: React.FC<{
  row: UsageStandardRow | null;
  /** Items already read for the table, so an edited row shows its item before the whole list arrives. */
  known: Array<{ id: string; code: string; name: string; unit_id: string }>;
  unitCode: Map<string, string>;
  errorCopy: (err: unknown, op: 'create' | 'update') => SubmitError;
  onClose: () => void;
  onSave: (input: UsageStandardInput) => Promise<void>;
}> = ({ row, known, unitCode, errorCopy, onClose, onSave }) => {
  const { t } = useTranslation('usageStandards');
  const { t: tStock } = useTranslation('stock');
  const all = useStockItems(true);
  const items = (all.data ?? []).filter((i) => !i.archived_at || i.id === row?.itemId);
  const isEdit = row !== null;
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const validate = (v: Values) => {
    const e: Partial<Record<keyof Values, string>> = {};
    if (!v.itemId) e.itemId = t('form.itemRequired', 'Choose the consumable.');
    if (!v.workUnit.trim()) e.workUnit = t('form.workUnitRequired', 'Enter the unit of work, for example dia-inch.');
    else if (v.workUnit.trim().length > 40) e.workUnit = t('form.workUnitLong', 'Keep it under 40 characters.');
    if (v.boqCodePrefix.trim().length > 40) e.boqCodePrefix = t('form.prefixLong', 'Keep it under 40 characters.');
    const perUnit = readDecimal(v.qtyPerUnit, 6);
    if (perUnit === null || !/^\d{1,8}(\.\d{1,6})?$/.test(perUnit) || Number(perUnit) <= 0) e.qtyPerUnit = t('form.qtyInvalid', 'Enter a quantity above zero, up to 6 decimals.');
    const mg = v.marginPct.trim() === '' ? '0' : readDecimal(v.marginPct, 2);
    if (mg === null || !/^\d{1,3}(\.\d{1,2})?$/.test(mg) || Number(mg) > 100) e.marginPct = t('form.marginInvalid', 'Enter 0 to 100, up to 2 decimals.');
    return e;
  };
  const form = useEntityForm<Values>({
    initialValues: { itemId: row?.itemId ?? '', workUnit: row?.workUnit ?? '', boqCodePrefix: row?.boqCodePrefix ?? '', qtyPerUnit: row ? unitCostFieldText(plain(row.qtyPerUnit)) : '', marginPct: row ? unitCostFieldText(plain(row.marginPct)) : '' },
    validate, idPrefix: 'usage-standard-form', requiredFields: ['itemId', 'workUnit', 'qtyPerUnit'], module: 'stock',
  });
  const f = { item: form.fieldProps('itemId'), unit: form.fieldProps('workUnit'), prefix: form.fieldProps('boqCodePrefix'), qty: form.fieldProps('qtyPerUnit'), margin: form.fieldProps('marginPct') };
  const itemChoices = items.map((i) => ({ value: i.id, label: `${i.name} · ${i.code}`, wrapLabel: true }));
  const chosen = items.find((i) => i.id === form.values.itemId) ?? known.find((i) => i.id === form.values.itemId);
  const summary = (['itemId', 'workUnit', 'boqCodePrefix', 'qtyPerUnit', 'marginPct'] as const).filter((k) => form.errors[k]).map((k) => ({ fieldId: form.fieldProps(k).id, message: form.errors[k] as string }));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void form.handleSubmit(async (v) => {
      try {
        await onSave({ itemId: v.itemId, workUnit: v.workUnit, boqCodePrefix: v.boqCodePrefix.trim() || null, qtyPerUnit: readDecimal(v.qtyPerUnit, 6) ?? v.qtyPerUnit, marginPct: v.marginPct.trim() === '' ? v.marginPct : readDecimal(v.marginPct, 2) ?? v.marginPct });
      } catch (err) { setSaveError(errorCopy(err, isEdit ? 'update' : 'create')); }
    });
  };
  return (
    <EntityFormModal open title={isEdit ? t('form.editTitle', 'Edit usage standard') : t('form.newTitle', 'New usage standard')}
      submitLabel={isEdit ? t('form.submitEdit', 'Save changes') : t('form.submitNew', 'Add standard')} onSubmit={submit} onClose={onClose}
      loading={form.isSubmitting} dirty={form.isDirty} submitDisabled={!form.isComplete} errorSummary={summary.length ? summary : undefined} submitError={saveError}>
      <FormGrid>
        <Combobox searchSurface="stock-item-picker" module="stock" id={f.item.id} label={t('form.item', 'Consumable')} noun="item" required value={f.item.value || null} selectedOption={itemChoices.find((o) => o.value === f.item.value) ?? (chosen ? { value: chosen.id, label: `${chosen.name} · ${chosen.code}`, wrapLabel: true } : null)} onChange={f.item.onChange} error={f.item.error}
          disabled={isEdit} helper={isEdit ? t('form.itemLocked', 'To change the item, archive this standard and add a new one.') : undefined}
          placeholder={t('form.itemPlaceholder', 'Choose an item')} statusOverride={all.isPending ? 'loading' : all.isError ? 'error' : undefined} onRetry={() => void all.refetch()}
          loadOptions={() => Promise.resolve(itemChoices)} />
        <TextField id={f.unit.id} label={t('form.workUnit', 'Unit of work')} required helper={t('form.workUnitHelp', 'Matched to the contract line unit, ignoring case and spaces.')}
          value={f.unit.value} onChange={f.unit.onChange} onBlur={f.unit.onBlur} error={f.unit.error} fullWidth />
        <TextField id={f.prefix.id} label={t('form.prefix', 'Contract line code starts with (optional)')} helper={t('form.prefixHelp', 'Leave empty to apply to every contract line with this unit.')}
          value={f.prefix.value} onChange={f.prefix.onChange} onBlur={f.prefix.onBlur} error={f.prefix.error} code fullWidth />
        <TextField id={f.qty.id} label={t('form.qty', 'Quantity per unit of work{{unit}}', { unit: chosen ? ` (${stockUnitCode(unitCode.get(chosen.unit_id) ?? '', tStock)})` : '' })} required inputMode="decimal"
          value={f.qty.value} onChange={f.qty.onChange} onBlur={f.qty.onBlur} error={f.qty.error} />
        <TextField id={f.margin.id} label={t('form.margin', 'Waste margin %')} helper={t('form.marginHelp', 'Added on top. Leave empty for none.')} inputMode="decimal"
          value={f.margin.value} onChange={f.margin.onChange} onBlur={f.margin.onBlur} error={f.margin.error} />
      </FormGrid>
    </EntityFormModal>
  );
};

export default UsageStandards;
