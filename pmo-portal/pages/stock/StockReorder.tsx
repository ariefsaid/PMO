import { InsetSection } from '@/src/components/blocks/RecordSection';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { listCountText } from '@/src/lib/ui/listCount';
import { useTranslation } from 'react-i18next';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { ListPage } from '@/src/components/templates/ListPage';
import { ConfirmDialog, UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { TextField } from '@/src/components/blocks/fields';
import { WarehouseField } from '@/src/components/stock/WarehouseField';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportButton } from '@/src/components/export';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { StockError } from '@/src/components/stock/StockError';
import { ItemPicker } from '@/src/components/stock/ItemPicker';
import { useStockErrorText } from '@/src/components/stock/useStockErrorText';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useBelowReorder, useReorderSuggestion, useSetReorderLevel, useStockItemsByIds, useStockUnits, useStockWarehouses } from '@/src/hooks/useStock';
import { formatQuantity, unitCostFieldText, readQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { useRequestPurchase } from '@/src/components/stock/useRequestPurchase';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import type { BelowReorderRow } from '@/src/lib/db/stockReorder';

import { useColumnVisibility, type Column } from '@/src/components/templates/table';
// A level is 0 or more, a quantity above 0; 3 decimals at most (the storage scale). The server re-checks both.
const LEVEL_RE = /^\d+(\.\d{1,3})?$/;
const isPositive = (v: string) => LEVEL_RE.test(v) && Number(v) > 0;

interface ClearTarget { warehouseId: string; itemId: string; label: string; warehouseCode: string }

/** Reorder levels: a suggestion from past usage, accept or edit it, and the list of items at or below their level (#1512 S6). */
const StockReorder: React.FC = () => {
  const { t } = useTranslation('stock');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const { toast } = useToast();
  const errorText = useStockErrorText();
  const loc = getNumberLocale();
  const canEdit = may('edit', 'reorderLevel', { record: { viewOnly: realRole !== effectiveRole } });

  const { canRequest, request: requestPurchase } = useRequestPurchase();
  const { values: filters, setFilters } = useUrlFilters(['item', 'warehouse', 'q']);
  const itemId = filters.item;
  const warehouseId = filters.warehouse;
  const [editing, setEditing] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [editRun, nextEditRun] = useReducer((n: number) => n + 1, 0);
  const [level, setLevel] = useState('');
  const [quantity, setQuantity] = useState('');
  const [editBaseline, setEditBaseline] = useState<{ level: string; quantity: string } | null>(null);
  const [pendingLeave, setPendingLeave] = useState<{ leave: () => void; stay: () => void } | null>(null);
  const [formErrors, setFormErrors] = useState<{ level?: string; quantity?: string }>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const search = filters.q;
  const [searchResetKey, resetSearchBox] = useReducer((n: number) => n + 1, 0);
  const [group, setGroup] = useState<'none' | 'warehouse'>('none');
  const [clearTarget, setClearTargetRaw] = useState<ClearTarget | null>(null);
  const setClearTarget = (target: ClearTarget | null) => { setSubmitError(null); setClearTargetRaw(target); };

  const warehouses = useStockWarehouses(false);
  const picked = useStockItemsByIds(itemId ? [itemId] : []);
  const units = useStockUnits(true);
  const worklist = useBelowReorder();
  const suggestion = useReorderSuggestion(warehouseId || undefined, itemId || undefined);
  const setM = useSetReorderLevel();

  const item = (picked.data ?? []).find((i) => i.id === itemId);
  const unitCode = stockUnitCode((units.data ?? []).find((u) => u.id === item?.unit_id)?.code ?? '', t);
  const suggestionRetry = lookupRecovery(suggestion);
  const s = suggestion.data;
  const q = (v: string) => formatQuantity(v, loc);

  const dirty = editing && editBaseline !== null && (level !== editBaseline.level || quantity !== editBaseline.quantity);
  const holdLeave = useCallback((leave: () => void, stay: () => void) => setPendingLeave({ leave, stay }), []);
  const guardLeave = useUnsavedChangesGuard({ dirty, guardHistory: true, onBlocked: holdLeave });
  const pick = (nextItem: string, nextWarehouse: string, after?: () => void, nextSearch = search) => {
    const apply = () => { setFilters({ item: nextItem, warehouse: nextWarehouse, q: nextSearch }); setEditing(false); setEditBaseline(null); setSubmitError(null); setFormErrors({}); after?.(); };
    if (dirty && (after !== undefined || nextItem !== itemId || nextWarehouse !== warehouseId)) guardLeave(apply);
    else apply();
  };
  const startEdit = (lv: string, qty: string | null) => { const values = { level: unitCostFieldText(lv), quantity: qty ? unitCostFieldText(qty) : '' }; setLevel(values.level); setQuantity(values.quantity); setEditBaseline(values); setFormErrors({}); setSubmitError(null); setEditing(true); nextEditRun(); };
  const formOpen = canEdit && editing && Boolean(itemId && warehouseId);
  // #2084: Edit in the list opens a form elsewhere on the page, so its first field takes the focus. An effect here runs
  // after the unsaved-changes dialog has given focus back to the button that opened it.
  useEffect(() => { if (formOpen) formRef.current?.querySelector('input')?.focus(); }, [formOpen, editRun]);

  const save = async (a: { level: string | null; quantity?: string | null }, okKey: 'saved' | 'cleared', target = { warehouseId, itemId }) => {
    setSubmitError(null);
    try {
      await setM.mutateAsync({ warehouseId: target.warehouseId, itemId: target.itemId, ...a });
      toast(t(`reorder.toast.${okKey}`), undefined, 'success');
      setEditing(false);
      setEditBaseline(null);
      return true;
    } catch (err) {
      setSubmitError(err);
      toast(t('reorder.toast.failed'), errorText(err), 'warning');
      return false;
    }
  };

  const submitEdit = () => {
    const errs: { level?: string; quantity?: string } = {};
    // The typed text is read in the viewer's convention; the RPC takes the point form.
    const lv = readQuantity(level);
    const qty = readQuantity(quantity);
    if (!LEVEL_RE.test(lv)) errs.level = t('reorder.errors.levelInvalid');
    if (qty !== '' && !isPositive(qty)) errs.quantity = t('reorder.errors.quantityInvalid');
    setFormErrors(errs);
    if (errs.level || errs.quantity) return;
    void save({ level: lv, quantity: qty === '' ? null : qty }, 'saved');
  };

  const loaded = useMemo(() => worklist.data ?? [], [worklist.data]);
  const rows = useMemo(() => {
    const text = search.trim().toLowerCase();
    return loaded
      .filter((r) => !warehouseId || r.warehouseId === warehouseId)
      .filter((r) => !text || `${r.itemCode} ${r.itemName} ${r.warehouseCode}`.toLowerCase().includes(text));
  }, [loaded, warehouseId, search]);
  const retry = lookupRecovery(worklist);
  const state: 'loading' | 'empty' | 'error' | undefined = retry.visible ? 'error' : worklist.isPending ? 'loading' : rows.length === 0 ? 'empty' : undefined;

  const unknown = state === 'loading' || state === 'error';

  const columns: Column<BelowReorderRow>[] = useMemo(() => {
    const cols: Column<BelowReorderRow>[] = [
      {
        key: 'item', header: t('reorder.worklist.columns.item'), rowHeader: true, stickyLeft: true,
        cell: (r) => (
          <div className="min-w-0">
            <span className="block truncate record-id font-semibold text-foreground">{r.itemCode}</span>
            <span className="block truncate text-sm text-muted-foreground">{r.itemName}</span>
          </div>
        ),
        exportValue: (r) => r.itemCode,
      },
      { key: 'warehouse', header: t('reorder.worklist.columns.warehouse'), cell: (r) => <span className="record-id">{r.warehouseCode}</span>, exportValue: (r) => r.warehouseCode },
      { key: 'onHand', header: t('reorder.worklist.columns.onHand'), align: 'num', cell: (r) => <span className="tabular-nums">{q(r.qtyOnHand)} <span className="text-muted-foreground">{stockUnitCode(r.unitCode, t)}</span></span>, exportValue: (r) => r.qtyOnHand },
      { key: 'level', header: t('reorder.worklist.columns.level'), align: 'num', cell: (r) => <span className="tabular-nums">{q(r.reorderLevel)} <span className="text-muted-foreground">{stockUnitCode(r.unitCode, t)}</span></span>, exportValue: (r) => r.reorderLevel },
      { key: 'qty', header: t('reorder.worklist.columns.orderQuantity'), align: 'num', cell: (r) => <span className="tabular-nums">{r.reorderQuantity ? <>{q(r.reorderQuantity)} <span className="text-muted-foreground">{stockUnitCode(r.unitCode, t)}</span></> : ''}</span>, exportValue: (r) => r.reorderQuantity ?? '' },
    ];
    if (canEdit || canRequest) {
      cols.push({
        key: 'actions', header: t('reorder.worklist.columns.actions'), align: 'num',
        cell: (r) => (
          <div className="flex justify-end gap-1">
            {canRequest && <Button variant="outline" size="sm" aria-label={t('requestPurchase.rowLabel', { item: r.itemCode })} onClick={() => requestPurchase(r)}>{t('requestPurchase.action')}</Button>}
            {canEdit && <><Button variant="ghost" size="sm" aria-label={t('reorder.worklist.rowEdit', { item: r.itemCode })}
              onClick={() => pick(r.itemId, r.warehouseId, () => startEdit(r.reorderLevel, r.reorderQuantity))}>{t('reorder.worklist.edit')}</Button>
            <Button variant="ghost" size="sm" aria-label={t('reorder.worklist.rowClear', { item: r.itemCode })}
              onClick={() => setClearTarget({ warehouseId: r.warehouseId, itemId: r.itemId, label: `${r.itemName} · ${r.itemCode}`, warehouseCode: r.warehouseCode })}>{t('reorder.worklist.clear')}</Button></>}
          </div>
        ),
      });
    }
    return cols;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- q follows loc
  }, [t, loc, canEdit, canRequest, requestPurchase]);

  const whOption = (w: { id: string; code: string; name: string }) => ({ value: w.id, label: `${w.name} · ${w.code}` });
  const columnVisibility = useColumnVisibility('stock-reorder', columns);
  const filterDefs = [{ key: 'warehouse', label: t('reorder.worklist.columns.warehouse'), kind: 'select' as const, options: (warehouses.data ?? []).map(whOption) }];

  return (
    <ListPage sectionNavigation={<StockTabs />}
      title={t('reorder.title')}
      count={state === undefined ? rows.length : undefined}
      toolbarCount={unknown ? undefined : listCountText(t, { shown: rows.length, total: loaded.length, noun: t('countNoun', { count: loaded.length, defaultValue_one: 'item', defaultValue_other: 'items' }) })}
      searchConfig={{
        value: search, onChange: (q) => setFilters({ q }, { replace: true }), settled: true, resetKey: searchResetKey,
        placeholder: t('reorder.worklist.columns.item'),
        ariaLabel: t('reorder.worklist.columns.item'),
        module: unknown ? undefined : 'stock', searchSurface: unknown ? undefined : 'stock-reorder', resultCount: unknown ? undefined : rows.length,
      }}
      filterBuilder={<ListFilterChips
        defs={filterDefs}
        values={{ warehouse: warehouseId }}
        onChange={(next) => pick(itemId, next.warehouse ?? '')}
        testId="stock-reorder-filters"
      />}
      groupConfig={{
        label: t('stock:block.groupBy', 'Group by'),
        options: [
          { value: 'none', label: t('stock:block.groupNone', 'No grouping') },
          { value: 'warehouse', label: t('reorder.worklist.columns.warehouse') },
        ],
        value: group,
        onChange: (next) => setGroup(next as typeof group),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      exportImport={{ content: <ExportButton rows={rows} columns={columns} entity={t('reorder.worklist.title')} /> }}
      showing={unknown ? undefined : { shown: rows.length, total: loaded.length }}
    >
      {!canEdit && <p className="mb-3 text-control text-muted-foreground">{t('reorder.readOnlyHint')}</p>}

      <h2 className="mb-2 px-3 text-base font-semibold">{t('reorder.worklist.title')}</h2>
      {state === 'loading' && <ListState variant="loading" rows={4} framed />}
      {state === 'error' && (
        <ListState variant="error" title={t('states.errorTitle')} sub={t('states.errorSub')} retryLabel={t('actions.retry')} retrying={retry.retrying} onRetry={retry.button.onClick} />
      )}
      {state === 'empty' && <DataTable<BelowReorderRow> rows={[]} columns={columns} rowKey={(r) => `${r.itemId}:${r.warehouseId}`} state="empty"
        recordName={t('reorder.worklist.recordName', 'items')}
        emptyTitle={t('reorder.worklist.emptyTitle')} emptySub={t('reorder.worklist.emptySub')}
        filteredEmpty={loaded.length > 0 ? { onClearFilters: () => { resetSearchBox(); pick(itemId, '', undefined, ''); } } : undefined}
        tableId="stock-below-reorder-empty" accessibleName={t('reorder.worklist.title')} />}
      {state === undefined && (
        <DataTable<BelowReorderRow>
          rows={rows}
          columns={columns}
          hiddenColumns={columnVisibility.hiddenColumns}
          groupBy={group === 'none' ? undefined : (r) => r.warehouseCode}
          groupHeaderSpan
          rowKey={(r) => `${r.itemId}:${r.warehouseId}`}
          tableId="stock-below-reorder"
          accessibleName={t('reorder.worklist.title')}
        />
      )}

      <InsetSection variant="surface" aria-labelledby="reorder-panel-title" className="mt-6">
        <h2 id="reorder-panel-title" className="mb-3 text-base font-semibold">{t('reorder.panel.title')}</h2>
        {!canEdit && <p className="mb-3 text-control" data-testid="reorder-who-sets">{t('reorder.whoSets')}</p>}
        {(!itemId || !warehouseId) && <p className="mb-3 text-control text-muted-foreground">{t('reorder.panel.pick')}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <ItemPicker label={t('reorder.panel.item')} value={itemId || null} onChange={(v) => pick(v, warehouseId)} />
          <WarehouseField
            label={t('reorder.panel.warehouse')}
            value={warehouseId}
            onChange={(v) => pick(itemId, v)}
            warehouses={warehouses.data ?? []}
            clearable
            placeholder={t('reorder.panel.warehousePlaceholder')}
          />
        </div>

        {itemId && warehouseId && suggestion.isPending && !suggestionRetry.visible && <div className="mt-3"><ListState variant="loading" rows={2} /></div>}
        {itemId && warehouseId && suggestionRetry.visible && (
          <div className="mt-3">
            {/* C1: a failed suggestion is a read that can be re-run, not a bare sentence. */}
            <ListState
              variant="error"
              title={t('reorder.panel.suggestionFailed', 'The reorder suggestion could not be loaded.')}
              sub={t('states.errorSub')}
              retryLabel={t('actions.retry')}
              retrying={suggestionRetry.retrying} onRetry={suggestionRetry.button.onClick}
            />
          </div>
        )}

        {s && (
          <div className="mt-4 space-y-3">
            <p className="text-sm" data-testid="current-level">
              {s.current
                ? <>{t('reorder.panel.current', { label: t('reorder.worklist.columns.level'), level: q(s.current.reorderLevel), unit: unitCode }).trim()}{s.current.reorderQuantity ? ` ${t('reorder.panel.currentQuantity', { label: t('reorder.worklist.columns.orderQuantity'), quantity: q(s.current.reorderQuantity), unit: unitCode }).trim()}` : ''}</>
                : <span className="text-muted-foreground">{t('reorder.panel.noCurrent')}</span>}
            </p>
            {s.status === 'ok' && s.suggestion ? (
              <>
                <dl className="grid max-w-md grid-cols-2 gap-3">
                  <div>
                    <dt className="text-sm text-muted-foreground">{t('reorder.panel.suggestedLevel')}</dt>
                    <dd className="text-lg font-semibold tabular-nums" data-testid="suggested-level">{q(s.suggestion.reorderLevel)} <span className="text-sm font-normal text-muted-foreground">{unitCode}</span></dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted-foreground">{t('reorder.panel.suggestedQuantity')}</dt>
                    <dd className="text-lg font-semibold tabular-nums" data-testid="suggested-quantity">{q(s.suggestion.reorderQuantity ?? '0')} <span className="text-sm font-normal text-muted-foreground">{unitCode}</span></dd>
                  </div>
                </dl>
                <p className="text-sm text-muted-foreground">
                  {t('reorder.panel.basis', {
                    usage: q(s.inputs.usage ?? '0'), unit: unitCode, days: s.inputs.windowDays, avg: q(s.inputs.avgDailyUsage ?? '0'),
                    lead: s.inputs.leadTimeDays, safety: s.inputs.safetyDays, cycle: s.inputs.orderCycleDays,
                  })}
                </p>
              </>
            ) : (
              <p className="text-sm">
                {t('reorder.panel.insufficient', { minDays: s.inputs.minHistoryDays, minMoves: s.inputs.minMovements, days: s.inputs.historyDays, moves: s.inputs.usageMovements })}
              </p>
            )}

            {canEdit && !editing && (
              <div className="flex flex-wrap gap-2">
                {s.status === 'ok' && s.suggestion && (
                  <Button size="sm" loading={setM.isPending} onClick={() => void save({ level: s.suggestion!.reorderLevel, quantity: s.suggestion!.reorderQuantity }, 'saved')}>{t('reorder.panel.accept')}</Button>
                )}
                {s.status === 'ok' && s.suggestion
                  ? <Button size="sm" variant="outline" onClick={() => startEdit(s.current?.reorderLevel ?? s.suggestion!.reorderLevel, s.current ? s.current.reorderQuantity : s.suggestion!.reorderQuantity)}>{t('reorder.panel.edit')}</Button>
                  : <Button size="sm" variant="outline" onClick={() => startEdit(s.current?.reorderLevel ?? '', s.current?.reorderQuantity ?? null)}>{t('reorder.panel.setManually')}</Button>}
                {s.current && (
                  <Button size="sm" variant="ghost" onClick={() => setClearTarget({ warehouseId, itemId, label: item ? `${item.name} · ${item.code}` : '', warehouseCode: (warehouses.data ?? []).find((w) => w.id === warehouseId)?.code ?? '' })}>{t('reorder.panel.clear')}</Button>
                )}
              </div>
            )}
          </div>
        )}

        {formOpen && (
          <form ref={formRef} className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); submitEdit(); }} noValidate>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label={unitCode ? `${t('reorder.panel.level')} (${unitCode})` : t('reorder.panel.level')} value={level} onChange={setLevel} inputMode="decimal" required error={formErrors.level} />
              <TextField label={unitCode ? `${t('reorder.panel.quantity')} (${unitCode})` : t('reorder.panel.quantity')} value={quantity} onChange={setQuantity} inputMode="decimal" error={formErrors.quantity} />
            </div>
            <StockError error={submitError} />
            <div className="flex gap-2">
              <Button type="submit" size="sm" loading={setM.isPending}>{t('reorder.panel.save')}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => guardLeave(() => { setEditing(false); setEditBaseline(null); })}>{t('reorder.panel.cancel')}</Button>
            </div>
          </form>
        )}
      </InsetSection>

      <ConfirmDialog
        open={clearTarget !== null}
        tone="destructive"
        title={t('reorder.confirmClear.title')}
        description={<>{t('reorder.confirmClear.description', { item: clearTarget?.label ?? '', warehouse: clearTarget?.warehouseCode ?? '' })}{clearTarget && submitError ? <div className="mt-2"><StockError error={submitError} /></div> : null}</>}
        confirmLabel={t('reorder.confirmClear.confirm')}
        loading={setM.isPending}
        onConfirm={() => { if (clearTarget) void save({ level: null }, 'cleared', clearTarget).then((ok) => { if (ok) setClearTarget(null); }); }}
        onCancel={() => setClearTarget(null)}
      />
      <UnsavedChangesDialog
        open={pendingLeave !== null}
        onDiscard={() => { const pending = pendingLeave; setPendingLeave(null); pending?.leave(); }}
        onKeepEditing={() => { const pending = pendingLeave; setPendingLeave(null); pending?.stay(); }}
      />
    </ListPage>
  );
};

export default StockReorder;
