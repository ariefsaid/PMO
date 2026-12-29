import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import React, { Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { FormBar } from '@/src/components/blocks/form/FormBar';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FieldError } from '@/src/components/blocks/form';
import { Combobox, TextField, type ComboboxOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { formatDay } from '@/src/lib/format';
import { DateField } from '@/src/components/blocks/fields';
import { WarehouseField } from '@/src/components/stock/WarehouseField';
import { ItemPicker } from '@/src/components/stock/ItemPicker';
import { useAuth } from '@/src/auth/useAuth';
import { safeTrack, trackJobDone, trackJobStarted } from '@/src/lib/analytics';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useOrderReceiving, useOrderReceivingEnabled, useReceivingOrderById, useReceivingOrders } from '@/src/hooks/useOrderReceiving';
import { useMyStockLocations, useStockWarehouses } from '@/src/hooks/useStock';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import { useRefusalLine } from '@/src/lib/refusals';
import { orderReceivingRepository as repository } from '@/src/lib/repositories/orderReceiving';
import type { ReceiptCount, ReceivingOrderChoice } from '@/src/lib/db/orderReceiving';
import { formatQuantity, isPositiveDecimal, readQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { NO_QUALITY, qualityProblem, qualityWire, type QualityProblem, type QualityValue } from '@/src/lib/receiptQuality';
import { OrderReceivingLines } from './OrderReceivingLines';
import { isOwnershipCacheSynced, routeDomainWrite, subscribeOwnershipCache } from '@/src/lib/adapterSeam/ownershipCache';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';

import { DataTable, type Column } from '@/src/components/templates/table';
const MaterialForm = lazyWithPreload(() => import('./MaterialForm')); // read only when a missing item is added
type ReceiptRow = { key: string; count: ReceiptCount; line: ReceiptCount['lines'][number]; first: boolean };
const RECEIPT_VARIANT = { posted: 'won', approved: 'open', waiting: 'warn', reversed: 'neutral' } as const;
const orderOption = (row: ReceivingOrderChoice): ComboboxOption => ({
  value: row.id,
  label: row.number,
  sub: [row.title === row.number ? undefined : row.title, row.project_name, row.supplier_name].filter(Boolean).join(' · ') || undefined,
  wrapLabel: true,
});

export function OrderReceivingSetting() {
  const { t } = useTranslation('stock');
  const flag = useOrderReceivingEnabled();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const qc = useQueryClient();
  const refusal = useRefusalLine();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [nextEnabled, setNextEnabled] = useState<boolean | null>(null);
  const save = () => {
    if (nextEnabled === null) return;
    const enabled = nextEnabled;
    setNextEnabled(null); setBusy(true); setError('');
    void repository.setEnabled(enabled).then(() => qc.invalidateQueries({ queryKey: ['order-receiving-enabled'] }))
      .catch((e: unknown) => setError(refusal(e))).finally(() => setBusy(false));
  };
  if (!may('manage', 'orderReceiving', { record: { viewOnly: realRole !== effectiveRole } })) return null;
  return <div className="flex flex-wrap items-center gap-2">
    <Checkbox checked={flag.data === true} disabled={busy || flag.isPending || flag.isError} label={t('receiving.enable')} onChange={setNextEnabled}>{t('receiving.enable')}</Checkbox>
    {flag.isError && <Button variant="outline" onClick={() => void flag.refetch()}>{t('receiving.retry')}</Button>}
    <FieldError>{error}</FieldError>
    <ConfirmDialog open={nextEnabled !== null} title={t('receiving.changeMode')} description={t('receiving.changeModeBody')} confirmLabel={t('receiving.confirmAction')} cancelLabel={t('receiving.cancel')} onCancel={() => setNextEnabled(null)} onConfirm={save} />
  </div>;
}

export default function OrderReceiving() {
  const { t } = useTranslation('stock');
  const [search, setSearch] = useSearchParams();
  const orderId = search.get('order') ?? '';
  // STO-1 starts when an order is picked (or opened by link).
  useEffect(() => {
    if (orderId) safeTrack(() => trackJobStarted('STO-1'));
  }, [orderId]);
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const orders = useReceivingOrders(query);
  const order = useOrderReceiving(orderId);
  const warehouses = useStockWarehouses();
  const mine = useMyStockLocations(true, { skipAdmin: true });
  const user = useAuth().currentUser;
  const [picked, setPicked] = useState<{ orgId: string | undefined; option: ComboboxOption } | null>(null);
  const known = picked?.orgId === user?.org_id && picked?.option.value === orderId ? picked.option : null;
  const identity = useReceivingOrderById(orderId, !known);
  const named = known ?? (identity.data ? orderOption(identity.data) : null);
  const selected = named ?? (orderId ? {
    value: orderId,
    label: identity.isError ? t('receiving.orderNameError', 'Order name not loaded')
      : identity.data === null ? t('receiving.orderUnavailable', 'Order unavailable')
      : t('receiving.orderNameLoading', 'Loading order name…'),
  } : null);
  const seen = new Set<string>();
  const orderOptions = (orders.data?.pages.flatMap((page) => page.rows) ?? [])
    .filter((row) => !seen.has(row.id) && seen.add(row.id)).map(orderOption);
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;
  const may = usePermission();
  const refusal = useRefusalLine();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const day = useFxOrgDay(true);
  const [warehouse, setWarehouse] = useState('');
  const [date, setDate] = useState('');
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, QualityValue>>({});
  const [qtyErrors, setQtyErrors] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, QualityProblem | null>>({});
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [decision, setDecision] = useState<{ count: ReceiptCount; reverse: boolean } | null>(null);
  const [reason, setReason] = useState('');
  // #2793: the order line whose missing item is being added, and the name that was searched for.
  const [newItem, setNewItem] = useState<{ line: string; name: string } | null>(null);
  const tagsEnabled = useSyncExternalStore(subscribeOwnershipCache, () => isOwnershipCacheSynced() ? routeDomainWrite('inventory') : 'unknown') === 'pmo';
  const changeOrder = (id: string, option?: ComboboxOption) => {
    setPicked(option ? { orgId: user?.org_id, option } : null);
    setSearch(id ? { order: id } : {});
    setQuantities({});
    setChecks({});
    setProblems({});
    setRequestId(crypto.randomUUID());
  };
  const data = order.data;
  const editable = may('edit', 'orderReceiving', { record: { viewOnly, receivingPurchaser: data?.purchaser } });
  const canReceive = may('create', 'stockDocument', { record: { viewOnly, isKeeper: mine.keeps(warehouse) } });
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['order-receiving'] }),
      qc.invalidateQueries({ queryKey: ['orders-to-receive'] }),
      qc.invalidateQueries({ queryKey: ['stock'] }),
    ]);
  };
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setError(''); setMessage('');
    try { await work(); await refresh(); } catch (e) { setError(refusal(e)); } finally { setBusy(false); }
  };
  const post = (count?: ReceiptCount) => run(async () => {
    const result = await repository.receive({ orderId, warehouseId: count?.warehouse_id ?? warehouse, date: count?.date ?? (date || day.day || ''),
      lines: count ? count.lines.map((l) => ({ ...l, quantity: String(l.quantity) })) : Object.entries(quantities).filter(([, q]) => q !== '').map(([id, q]) => {
        const flagged = data?.lines.find((l) => l.id === id)?.needs_quality_check;
        const check = flagged ? qualityWire(checks[id] ?? NO_QUALITY) : null;
        return { item_id: id, quantity: readQuantity(q), ...(check ? { rejected: check.rejected, ...(check.rejectNote ? { reject_note: check.rejectNote } : {}) } : {}) };
      }),
      requestId: count?.id ?? requestId });
    if (result.status === 'posted') safeTrack(() => trackJobDone('STO-1'));
    setMessage(t(result.status === 'posted' ? 'receiving.posted' : 'receiving.waiting'));
    if (!count) { setQuantities({}); setChecks({}); setProblems({}); setRequestId(crypto.randomUUID()); }
  });
  // D4: a counted line whose item needs a quality check records only with a check that adds up.
  const askToRecord = () => {
    const found: Record<string, QualityProblem | null> = {};
    for (const line of data?.lines ?? []) {
      const q = readQuantity(quantities[line.id] ?? '');
      if (line.needs_quality_check && isPositiveDecimal(q)) found[line.id] = qualityProblem(quantities[line.id] ?? '', checks[line.id] ?? NO_QUALITY);
    }
    // A wrong format is shown beside its field and nothing is sent; the button itself stays enabled.
    const badFormat: Record<string, string> = {};
    for (const line of data?.lines ?? []) {
      const raw = quantities[line.id] ?? '';
      if (raw.trim() !== '' && !isPositiveDecimal(readQuantity(raw))) badFormat[line.id] = t('form.errors.quantity');
    }
    setQtyErrors(badFormat);
    if (Object.keys(badFormat).length > 0) focusFirstInvalid();
    setProblems(found);
    if (Object.keys(badFormat).length === 0 && Object.values(found).every((p) => p === null)) setConfirm(true);
  };
  const initialOrders = query === '' && !orders.data;
  const pending = (initialOrders && orders.isPending) || warehouses.isPending || mine.isPending;
  const failure = (initialOrders && orders.isError) || warehouses.isError || mine.isError;
  const retryOrders = () => { if (!orders.isFetching) void orders.refetch({ cancelRefetch: false }); };
  const lineName = (id: string) => data?.lines.find((l) => l.id === id);
  const receiptRows: ReceiptRow[] = (data?.requests ?? []).flatMap((count) => count.lines.map((line, index) => ({ key: `${count.id}-${line.item_id}`, count, line, first: index === 0 })));
  const receiptState = (count: ReceiptCount) => count.reversed ? 'reversed' : count.document_id ? 'posted' : count.approved ? 'approved' : 'waiting';
  const receiptActions = (count: ReceiptCount) => <div className="flex flex-wrap items-center justify-end gap-2">
    {count.document_id && <Link className="inline-flex min-h-9 items-center text-control font-medium text-primary-text underline underline-offset-4" to={`/stock/documents/${count.document_id}`}>{t('receiving.openMovement')}</Link>}
    {!count.document_id && count.approved && count.receiver_id === user?.id && !viewOnly && <Button variant="outline" disabled={busy} onClick={() => void post(count)}>{t('receiving.recordApproved')}</Button>}
    {may('approve', 'orderReceiving', { currentUserId: user?.id, record: { viewOnly, receivingPurchaser: data?.purchaser, created_by: count.receiver_id } }) && !count.reversed && (!count.document_id && !count.approved || count.document_id && may('post', 'stockDocument', { currentUserId: user?.id, record: { viewOnly, kind: 'adjustment', created_by: count.receiver_id } })) && <Button variant="outline" disabled={busy} onClick={() => { setReason(''); setDecision({ count, reverse: !!count.document_id }); }}>{t(count.document_id ? 'receiving.reverse' : 'receiving.approve')}</Button>}
  </div>;
  const receiptColumns: Column<ReceiptRow>[] = [
    { key: 'item', header: t('receiving.line'), rowHeader: true, cell: (r) => { const l = lineName(r.line.item_id); return l ? (data?.purchaser ? l.name : l.stock_name ?? l.name) : ''; },
      secondaryCell: undefined },
    { key: 'qty', header: t('receiving.received'), align: 'num', cell: (r) => <span className="tabular-nums whitespace-nowrap">{formatQuantity(String(r.line.quantity), getNumberLocale())}<span className="text-muted-foreground"> {lineName(r.line.item_id)?.unit ?? ''}</span></span> },
    { key: 'rejected', header: t('quality.rejected'), align: 'num', cell: (r) => Number(r.line.rejected ?? 0) > 0
      ? <span className="tabular-nums whitespace-nowrap">{formatQuantity(String(r.line.rejected), getNumberLocale())}<span className="block text-control text-muted-foreground">{r.line.reject_note ?? ''}</span></span> : null },
  ];
  const lineCount = Object.values(quantities).filter((q) => q.trim() !== '').length;
  const barReason = viewOnly ? t('form.viewOnly')
    : pending ? t('form.bar.loadDetails')
    : failure ? t('form.bar.retryDetails')
      : !orderId ? t('form.bar.pickOrder')
        : !warehouse ? t('form.receiveBar.pickWarehouse')
          : !canReceive ? t('form.receiveBar.notKeeper')
            : order.isPending ? t('form.bar.loadDetails')
              : order.isError || !data ? t('form.bar.retryDetails')
                : !(date || day.day) ? t('form.bar.enterDate')
                  : !Object.values(quantities).some((q) => q.trim()) ? t('form.receiveBar.enterQuantity')
                    : undefined;
  const ready = !barReason && canReceive;
  return <div className="flex flex-col gap-6 pb-24 md:pb-0">
    <PageHeader title={t('receiving.title')} action={<OrderReceivingSetting />} />
    {pending ? <ListState variant="loading" rows={3} /> : failure ? <div role="alert" className="space-y-2"><p>{t('receiving.loadError')}</p><Button variant="outline" disabled={orders.isFetching} onClick={() => { retryOrders(); void warehouses.refetch(); void mine.refetch(); }}>{t('receiving.retry')}</Button></div> : <>
      <div className="grid gap-4 md:grid-cols-3">
        <Combobox id="receipt-order" label={t('receiving.order')} value={orderId || null} selectedOption={selected}
          searchSurface="receiving-order-picker" module="stock"
          onChange={changeOrder} clearable onClear={() => changeOrder('')} placeholder={t('receiving.chooseOrder')}
          noun={t('receiving.orderNoun', 'purchase order')}
          searchPlaceholder={t('receiving.searchOrders', 'Search by order number, title, project or supplier')}
          helper={!named && identity.isError ? (
            <Button variant="outline" size="sm" disabled={identity.isFetching}
              onClick={() => { if (!identity.isFetching) void identity.refetch({ cancelRefetch: false }); }}>{t('receiving.retryOrderName', 'Retry loading order name')}</Button>
          ) : named?.sub}
          serverSearch={{
            options: orderOptions,
            status: typed.trim() !== query || orders.isPending || (orders.isError && orders.isFetching) ? 'loading' : orders.isError ? 'error' : 'ready',
            onQueryChange: setTyped,
            onRetry: retryOrders,
            hasMore: orders.hasNextPage,
            onLoadMore: () => { if (!orders.isFetching) void orders.fetchNextPage(); },
            moreLabel: t('receiving.moreOrders', 'Show more orders'),
          }} />
        <WarehouseField id="receipt-warehouse" label={t('form.warehouse')} placeholder={t('form.warehousePlaceholder')} value={warehouse} onChange={setWarehouse} warehouses={(warehouses.data ?? []).filter((w) => !w.archived_at)} />
        <DateField id="receipt-date" label={t('receiving.date')} value={date || day.day || ''} onChange={setDate} />
      </div>
      {typed.trim() === '' && query === '' && orders.isSuccess && orderOptions.length === 0 && <p className="text-control text-muted-foreground">{t('receiving.noOrders')}</p>}
      {orderId && (order.isPending ? <ListState variant="loading" rows={3} /> : order.isError ? <div role="alert" className="space-y-2"><p>{t('receiving.loadError')}</p><Button variant="outline" onClick={() => void order.refetch()}>{t('receiving.retry')}</Button></div> : data && <>
        <OrderReceivingLines lines={data.lines} purchaser={data.purchaser} quantities={quantities} disabled={busy || viewOnly}
          errors={qtyErrors} onChange={(id, q) => { setQuantities((old) => ({ ...old, [id]: q })); setQtyErrors((old) => { const { [id]: _gone, ...rest } = old; return rest; }); }} checks={checks} onCheck={(id, v) => setChecks((old) => ({ ...old, [id]: v }))} problems={problems}
          mapping={(line) => editable
            ? <ItemPicker id={`mapping-${line.id}`} hideLabel label={`${t('receiving.stockItem')} · ${line.name}`} value={line.stock_item_id} onChange={(id) => void run(() => repository.map(line.id, id))}
                mayAddMaterial={may('create', 'stockItem', { record: { viewOnly } })} onAddNew={(name) => setNewItem({ line: line.id, name })}
                requestContext={named ? t('form.itemRequestContextOrder', 'Receive against order {{number}}', { number: named.label }) : t('form.itemRequestContext', 'Receive goods')} />
            : line.stock_name && <span className="text-control text-muted-foreground">{line.stock_name}</span>}
          rowMenu={editable ? (line) => line.stock_item_id && !data.requests.some((r) => r.lines.some((l) => l.item_id === line.id))
            ? [{ label: t('receiving.clearMapping'), onClick: () => void run(() => repository.map(line.id, null)), disabled: busy }] : undefined : undefined} />

      </>)}
    </>}
    <FormBar submitLabel={ready ? t('receiving.recordCount', { count: lineCount }) : t('receiving.record')} cancelLabel={t('receiving.cancel')} onCancel={() => navigate('/stock/documents')} onSubmit={askToRecord} loading={busy} disabled={!ready} reason={barReason} />
    {!pending && !failure && orderId && !order.isPending && !order.isError && data && data.requests.length > 0 && <section className="space-y-3" aria-label={t('receiving.receipts')}>
          <h2 className="text-base font-semibold">{t('receiving.receipts')}</h2>
          <DataTable<ReceiptRow> rows={receiptRows} columns={receiptColumns} rowKey={(r) => r.key} tableId="order-receiving-receipts" accessibleName={t('receiving.receipts')} embedded cardValuesEnd
            groupBy={(r) => r.count.id} groupHeaderSpan
            groupLabel={(id) => { const count = data.requests.find((r) => r.id === id); return count ? formatDay(count.date) : ''; }}
            groupHeader={(_, rows) => { const count = rows[0].count; return <div className="flex flex-1 flex-wrap items-center justify-end gap-x-3 gap-y-2 py-1">
              <StatusPill variant={RECEIPT_VARIANT[receiptState(count)]}>{t(`receiving.${receiptState(count)}`)}</StatusPill>
              {receiptActions(count)}
            </div>; }} />
        </section>}
    <FieldError>{error}</FieldError><p role="status" className="text-control">{message}</p>
    {newItem && <Suspense fallback={null}>
      <MaterialForm initialName={newItem.name} tagsEnabled={tagsEnabled} onClose={() => setNewItem(null)}
        onDone={(_isEdit, createdId) => { const { line } = newItem; setNewItem(null); if (createdId) void run(() => repository.map(line, createdId)); }} />
    </Suspense>}
    <ConfirmDialog open={confirm} title={t('receiving.confirm')} description={t('receiving.confirmBody')} confirmLabel={t('receiving.record')} cancelLabel={t('receiving.cancel')} onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void post(); }} />
    <ConfirmDialog open={!!decision} title={t(decision?.reverse ? 'receiving.reverse' : 'receiving.approve')} description={<TextField id="receipt-decision-reason" label={t('receiving.reason')} value={reason} onChange={setReason} />} confirmLabel={t('receiving.confirmAction')} cancelLabel={t('receiving.cancel')} confirmDisabled={!reason.trim() || busy} onCancel={() => setDecision(null)} onConfirm={() => { if (!decision) return; const d = decision; setDecision(null); void run(() => d.reverse ? repository.reverse(d.count.id, reason) : repository.approve(d.count.id, reason)); }} />
  </div>;
}
