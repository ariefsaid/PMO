import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { WithheldPrice } from '@/src/components/blocks/figures';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import React, { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useWorkOrderMovements, useWorkOrderReturnSources, useWorkOrderStockBalance } from '@/src/hooks/useStockSiteWork';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { ReadState } from '@/src/components/blocks/ReadState';
import { BreakdownQuantity, ExpandableBreakdown } from '@/src/components/blocks/ExpandableBreakdown';
import { formatDay } from '@/src/lib/format';
import { useToast } from '@/src/components/blocks/Toast';
import { useWorkOrderClientMaterial } from '@/src/hooks/useClientRequisitions';
import { rollupClientRequisitions, rollupEvents } from '@/src/lib/clientRequisitionRollup';
import { PrimaryCell } from '@/src/components/templates/table/DataTableShared';
import { useMyStockLocations, useStockDocumentMutations } from '@/src/hooks/useStock';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import type { WorkOrderStockRow } from '@/src/lib/db/stockSiteWork';
import { useRowReturnState } from '@/src/hooks/useRowReturn';
import { formatQuantity, formatStockValue, isPositiveDecimal, readQuantity } from '@/src/lib/stockFormat';
import { isOwnershipCacheSynced, routeDomainWrite, subscribeOwnershipCache } from '@/src/lib/adapterSeam/ownershipCache';
import { WorkOrderReservations } from '@/src/components/stock/WorkOrderReservations';
import { useStockErrorText } from '@/src/components/stock/useStockErrorText';
import { allocateReturnLines, exceedsQuantity, returnableQuantity, type ReturnableSource, type ReturnPick } from '@/src/lib/stockReturn';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { WorkOrderMaterialProgressBanner } from './WorkOrderMaterialProgressBanner';

import { DataTable, type Column } from '@/src/components/templates/table';
/**
 * One return document per location, citing the work order's posted issue lines (#3105). The database still decides
 * whether the quantity may be given back; this form only collects the leftover quantities and names the lines.
 */
const ReturnLeftoverForm: React.FC<{ workOrderId: string; rows: WorkOrderStockRow[]; onClose: () => void }> = ({ workOrderId, rows, onClose }) => {
  const { t } = useTranslation('stock');
  const { toast } = useToast();
  const errorText = useStockErrorText();
  const sources = useWorkOrderReturnSources(workOrderId);
  const hold = useHeldFailure(sources.isError, sources.isPending);
  const { create } = useStockDocumentMutations();
  const loc = getNumberLocale();
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const requestIds = useRef<Record<string, string>>({});
  const lines = useMemo(() => (sources.data ?? []) as ReturnableSource[], [sources.data]);
  const keyOf = (r: WorkOrderStockRow) => `${r.itemId}|${r.warehouseId}`;
  const available = (r: WorkOrderStockRow) => returnableQuantity(r.itemId, r.warehouseId, lines, r.issuedQty);
  const candidates = rows.filter((r) => isPositiveDecimal(available(r)));
  const dirty = Object.values(quantities).some((v) => v.trim() !== '');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitError(null);
    const next: Record<string, string> = {};
    const byWarehouse = new Map<string, ReturnPick[]>();
    for (const row of candidates) {
      const quantity = readQuantity(quantities[keyOf(row)] ?? '');
      if (!quantity) continue;
      if (!isPositiveDecimal(quantity)) { next[keyOf(row)] = t('siteWork.balance.returnErrQuantity'); continue; }
      if (exceedsQuantity(quantity, available(row))) {
        next[keyOf(row)] = t('siteWork.balance.returnErrExceeds', { qty: formatQuantity(available(row), loc) });
        continue;
      }
      const picks = byWarehouse.get(row.warehouseId) ?? [];
      picks.push({ itemId: row.itemId, warehouseId: row.warehouseId, quantity });
      byWarehouse.set(row.warehouseId, picks);
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSubmitError(null);
    try {
      for (const [warehouseId, picks] of byWarehouse) {
        const allocation = allocateReturnLines(lines, picks);
        if ('short' in allocation) {
          setErrors({ [`${allocation.short.itemId}|${allocation.short.warehouseId}`]: t('siteWork.balance.returnErrExceeds', { qty: formatQuantity(allocation.short.available, loc) }) });
          return;
        }
        // One stable id per location: a retry after a partial submit replays that document instead of posting it twice.
        requestIds.current[warehouseId] ??= crypto.randomUUID();
        await create.mutateAsync({
          input: { kind: 'return', warehouseId, lines: allocation.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, sourceLineId: l.sourceLineId })) },
          post: true,
          clientRequestId: requestIds.current[warehouseId],
        });
      }
      requestIds.current = {};
      toast(t('siteWork.balance.returnPosted'), undefined, 'success');
      onClose();
    } catch (err) {
      setSubmitError(errorText(err));
    }
  };

  return (
    <EntityFormModal open title={t('siteWork.balance.returnTitle')} submitLabel={t('siteWork.balance.returnSubmit')}
      onSubmit={(e) => void submit(e)} onClose={onClose} loading={create.isPending} dirty={dirty}
      submitDisabled={!dirty || candidates.length === 0} hideSubmit={candidates.length === 0}
      submitError={submitError ? { headline: submitError } : null}>
      {hold.pending ? (
        <p role="status" className="text-sm text-muted-foreground">{t('siteWork.balance.loading')}</p>
      ) : hold.failed ? (
        <ListState variant="error" quiet title={t('siteWork.balance.error')} retrying={hold.retrying} onRetry={() => void sources.refetch()} />
      ) : candidates.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('siteWork.balance.returnNothing')}</p>
      ) : (
        <FormGrid>
          {candidates.map((row) => (
            <TextField key={keyOf(row)} id={`return-${row.itemId}-${row.warehouseId}`}
              label={`${t('siteWork.balance.returnQty')} · ${row.itemName} · ${row.warehouseCode}`}
              helper={t('siteWork.balance.returnAvailable', { qty: formatQuantity(available(row), loc), unit: stockUnitCode(row.unitCode, t) })}
              inputMode="decimal" autoComplete="off" value={quantities[keyOf(row)] ?? ''} error={errors[keyOf(row)]}
              onChange={(value) => {
                setQuantities((current) => ({ ...current, [keyOf(row)]: value }));
                setErrors((current) => ({ ...current, [keyOf(row)]: '' }));
              }} />
          ))}
        </FormGrid>
      )}
    </EntityFormModal>
  );
};

/** Show each signed movement explicitly, so an increase and a decrease never read alike. */
function formatSignedQuantity(value: string, locale: string): string {
  const text = value.trim();
  const unsigned = text.replace(/^[+-]/, '');
  const formatted = formatQuantity(unsigned, locale);
  if (text.startsWith('-')) return `-${formatted}`;
  return /^0(?:\.0+)?$/.test(unsigned) ? formatted : `+${formatted}`;
}

const MovementDetails: React.FC<{ workOrderId: string; row: WorkOrderStockRow }> = ({ workOrderId, row }) => {
  const { t } = useTranslation('stock');
  const [all, setAll] = useState(false);
  const query = useWorkOrderMovements(workOrderId, row.itemId, row.warehouseId);
  if (query.isPending) return <span role="status">{t('siteWork.balance.loading')}</span>;
  if (query.isError || !query.data) return <span role="status">{t('siteWork.balance.activityUnavailable')}</span>;
  if (query.data.length === 0) return <span role="status">{t('siteWork.balance.activityEmpty')}</span>;
  return <div><p className="text-muted-foreground">{t('siteWork.balance.activityCoverage')}</p>
    <ul>{(all ? query.data : query.data.slice(0, 4)).map((line) => <li key={line.id}>{formatDay(line.occurredOn)} · {line.documentNumber} · {t(`siteWork.balance.movementKind.${line.kind}`, line.kind)} · {formatSignedQuantity(line.quantity, getNumberLocale())} {stockUnitCode(row.unitCode, t)}{line.requestNumber && <span className="block text-muted-foreground">{t('siteWork.balance.fromRequest', { transfer: line.transferNumber, request: line.requestNumber })}</span>}</li>)}</ul>
    {query.data.length > 4 && !all && <button type="button" className="min-h-11 text-primary-text underline" onClick={() => setAll(true)}>{t('siteWork.balance.showAllActivity')}</button>}
  </div>;
};

/**
 * Stock held for one work order (#2523, FR-SSW-030/031). Ledger-derived by the database; an empty list is an empty state,
 * never a row of zeros. A tag's name (e.g. the org's word for client-supplied stock) comes from data. Value is shown only when the
 * server sent it (roles that read stock value). Leftover material is returned from here (#3105), in one flow.
 */
export const WorkOrderStockBalance: React.FC<{ workOrderId: string; currency: string }> = ({ workOrderId, currency }) => {
  const { t } = useTranslation('stock');
  const maySeePrices = useMaySeePrices();
  const q = useWorkOrderStockBalance({ workOrderId });
  const client = useWorkOrderClientMaterial(workOrderId);
  const hold = useHeldFailure(q.isError || client.isError, q.isLoading || client.isPending, { identity: workOrderId });
  const ownership = useSyncExternalStore(subscribeOwnershipCache, () => isOwnershipCacheSynced() ? routeDomainWrite('inventory') : 'unknown');
  const woTransferSwitch = useOrgSwitch('stockWoTransfers');
  const woTransfers = woTransferSwitch.data === true;
  // The move page's Cancel and Back step to this work order's entry, not to a fixed list.
  const returnState = useRowReturnState();
  const ledgerRows = q.data ?? [];
  const clientData = client.data;
  const outstanding = rollupClientRequisitions((clientData?.lines ?? []).filter((l) => l.requisitionStatus === 'open'), rollupEvents(clientData?.events ?? [], clientData?.pickups ?? [])).items;
  const firstLocation = new Map<string, string>();
  const itemKey = (id: string, unit: string) => `${id}\u0000${unit}`;
  const outstandingByItem = new Map(outstanding.map((i) => [itemKey(i.itemId, i.unit), i.stillToCollect]));
  for (const r of ledgerRows) if (!firstLocation.has(itemKey(r.itemId, r.unitCode))) firstLocation.set(itemKey(r.itemId, r.unitCode), r.warehouseId);
  const rows: WorkOrderStockRow[] = [...ledgerRows, ...outstanding.filter((i) => !firstLocation.has(itemKey(i.itemId, i.unit))).map((i) => ({
    workOrderId, itemId: i.itemId, itemCode: '', itemName: i.itemName, unitCode: i.unit, warehouseId: '', warehouseCode: '—',
    warehouseKind: 'site' as const, tagId: null, tagName: null, zeroCost: true,
    receivedQty: '0', movedOutQty: '0', issuedQty: '0', onSiteQty: '0',
  }))];
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;
  const mine = useMyStockLocations(true, { skipAdmin: true });
  const [returning, setReturning] = useState(false);
  const returnableRows = ledgerRows.filter((r) => isPositiveDecimal(r.issuedQty));
  const canReturn = ownership === 'pmo' && !viewOnly
    && returnableRows.some((r) => may('create', 'stockDocument', { record: { isKeeper: mine.keeps(r.warehouseId), viewOnly } }));
  const showValue = maySeePrices && rows.some((r) => r.onSiteValue !== undefined);
  const loc = getNumberLocale();
  // Show the unit with the item on desktop; phone cards keep it beside each quantity.
  const qty = (v: string, unit?: string) => <span className="whitespace-nowrap tabular-nums">{formatQuantity(v, loc)}{unit ? <> <span className="text-muted-foreground">{stockUnitCode(unit, t)}</span></> : null}</span>;
  const outstandingFor = (r: WorkOrderStockRow) => {
    if (client.isPending || client.isError) return '—';
    const key = itemKey(r.itemId, r.unitCode);
    if (firstLocation.has(key) && firstLocation.get(key) !== r.warehouseId) return '—';
    const value = outstandingByItem.get(key);
    return value === undefined ? '—' : qty(value);
  };
  const movement = (r: WorkOrderStockRow, v: string, unit?: string) => r.warehouseId ? qty(v, unit) : '—';
  // A zero-cost (client-supplied) row says so instead of a bare zero that reads as missing data.
  const money = (r: WorkOrderStockRow, v: string | undefined) => v === undefined ? t('siteWork.balance.noValue')
    : r.zeroCost ? t('siteWork.balance.zeroCost') : <span className="whitespace-nowrap tabular-nums">{formatStockValue(v, currency, loc)}</span>;
  const columns: Column<WorkOrderStockRow>[] = [
    { key: 'item', header: t('siteWork.balance.item'), kind: 'primary', size: 240, cell: (r) => r.itemName, secondaryCell: (r) => <><span>{stockUnitCode(r.unitCode, t)}</span>{r.tagName && <span className="block">{r.tagName}</span>}</>, primaryTitle: (r) => r.itemName },
    { key: 'location', header: t('siteWork.balance.location'), size: 88, minSize: 72, cell: (r) => r.warehouseCode },
    { key: 'received', header: t('siteWork.balance.received'), align: 'num', size: 88, minSize: 72, cell: (r) => movement(r, r.receivedQty) },
    { key: 'movedOut', header: t('siteWork.balance.movedOut'), align: 'num', size: 120, minSize: 72, cell: (r) => movement(r, r.movedOutQty) },
    { key: 'issued', header: t('siteWork.balance.issued'), align: 'num', size: 96, minSize: 72, cell: (r) => movement(r, r.issuedQty) },
    { key: 'clientOutstanding', header: t('siteWork.balance.clientOutstanding'), align: 'num', size: 104, minSize: 72, cell: (r) => outstandingFor(r) },
    { key: 'onSite', header: t('siteWork.balance.onSite'), align: 'num', size: 88, minSize: 72, cell: (r) => <span className="font-semibold">{movement(r, r.onSiteQty)}</span> },
    ...(showValue ? [
      { key: 'issuedValue', header: t('siteWork.balance.issuedValue'), align: 'num' as const, size: 104, minSize: 72, cell: (r: WorkOrderStockRow) => money(r, r.issuedValue) },
      { key: 'value', header: t('siteWork.balance.value'), align: 'num' as const, size: 96, minSize: 72, cell: (r: WorkOrderStockRow) => money(r, r.onSiteValue) },
    ] : []),
  ];
  // Phone card: what and where on top, the on-site figure big, the other figures small underneath.
  const cardDetails = (r: WorkOrderStockRow) => (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-muted-foreground">{r.warehouseCode}</span>
        <span className="text-base font-semibold">{movement(r, r.onSiteQty, r.unitCode)} <span className="text-control font-normal text-muted-foreground">{t('siteWork.balance.onSite')}</span></span>
      </div>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 text-control text-muted-foreground">
        {([['received', r.receivedQty], ['movedOut', r.movedOutQty], ['issued', r.issuedQty]] as const).map(([k, v]) => (
          <React.Fragment key={k}><dt>{t(`siteWork.balance.${k}`)}</dt><dd className="text-right">{movement(r, v, r.unitCode)}</dd></React.Fragment>
        ))}
        <dt>{t('siteWork.balance.clientOutstanding')}</dt><dd className="text-right">{outstandingFor(r)}</dd>
        {showValue && <><dt>{t('siteWork.balance.issuedValue')}</dt><dd className="text-right">{money(r, r.issuedValue)}</dd><dt>{t('siteWork.balance.value')}</dt><dd className="text-right">{money(r, r.onSiteValue)}</dd></>}
      </dl>
    </div>
  );
  return (
    <section aria-label={t('siteWork.balance.title')} className="space-y-2">
      {!maySeePrices && q.isSuccess && <WithheldPrice />}
      {ownership === 'pmo' && <WorkOrderMaterialProgressBanner workOrderId={workOrderId} />}
      {ownership === 'unknown' ? (
        <p role="status" className="text-sm text-muted-foreground">{t('siteWork.balance.loading')}</p>
      ) : ownership === 'external' ? (
        <p role="status" className="text-sm text-muted-foreground">{t('siteWork.balance.connectedUnavailable')}</p>
      ) : hold.failed ? (
        <ListState variant="error" quiet section={t('siteWork.balance.title')} holdClass="min-h-24" retrying={hold.retrying || q.isFetching || client.isFetching}
          onRetry={() => { if (q.isError) void q.refetch(); if (client.isError) void client.refetch(); }} />
      ) : q.isLoading || (client.isPending && rows.length === 0) ? ( // E02-REQ-03: shown rows never wait on the requisitions read; their figures fill in when it ends
        <p role="status" className="text-sm text-muted-foreground">{t('siteWork.balance.loading')}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('siteWork.balance.empty')}</p>
      ) : (
        <DataTable<WorkOrderStockRow> rows={rows} columns={columns} rowKey={(r) => `${r.itemId}-${r.unitCode}-${r.warehouseId}`} tableId={`wo-stock-${workOrderId}`}
          accessibleName={t('siteWork.balance.title')} embedded cardValuesEnd cardBelow={900}
          mobileCardTitle={(r) => <PrimaryCell title={r.itemName} secondary={r.tagName ?? undefined} />} mobileCardDetails={cardDetails} />
      )}
      {ownership === 'pmo' && !q.isLoading && !hold.failed && ledgerRows.length > 0 && <ExpandableBreakdown
        title={t('siteWork.balance.activity')} itemLabel={t('siteWork.balance.item')} quantityLabel={t('siteWork.balance.onSite')}
        categoryQuantity={<BreakdownQuantity rows={ledgerRows.map((row) => ({ unit: stockUnitCode(row.unitCode, t), value: row.onSiteQty }))} />}
        showAllLabel={t('siteWork.balance.showAllActivity')} testId="wo-stock-breakdown"
        items={ledgerRows.map((row) => ({ key: `${row.itemId}:${row.unitCode}:${row.warehouseId}`, label: `${row.itemName} · ${row.warehouseCode} (${stockUnitCode(row.unitCode, t)})`,
          quantity: qty(row.onSiteQty, row.unitCode), detail: may('view', 'stockDocument') ? <MovementDetails workOrderId={workOrderId} row={row} /> : t('siteWork.balance.activityUnavailable') }))} />}
      {canReturn && (
        <p className="px-[var(--table-cell-inset)]">
          <Button variant="outline" size="sm" onClick={() => setReturning(true)}>{t('siteWork.balance.returnAction')}</Button>
        </p>
      )}
      {returning && <ReturnLeftoverForm workOrderId={workOrderId} rows={returnableRows} onClose={() => setReturning(false)} />}
      {rows.length > 0 && woTransferSwitch.data === undefined && <ReadState query={woTransferSwitch} quiet errorTitle={t('workOrderTransfer.settingError')} loading={{ rows: 1 }}>{() => null}</ReadState>}
      {woTransfers && rows.length > 0 && <p className="px-[var(--table-cell-inset)] text-control"><Link to="/stock/work-order-transfer" state={returnState} className="inline-flex min-h-9 items-center font-medium text-primary-text underline underline-offset-4">{t('workOrderTransfer.entry')}</Link></p>}
      <WorkOrderReservations workOrderId={workOrderId} />
    </section>
  );
};
