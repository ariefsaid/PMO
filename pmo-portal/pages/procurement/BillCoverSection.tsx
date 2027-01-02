import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { DataTable, type Column } from '@/src/components/templates/table';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { RecordEmptyState } from '@/src/components/blocks/RecordEmptyState';
import { ReadState } from '@/src/components/blocks/ReadState';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { DateField } from '@/src/components/blocks/fields';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { focusAfterRow } from '@/src/components/blocks/form/inlineRow';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { AssetSearchField, type AssetChoice } from '@/src/components/equipment/AssetSearchField';
import { usePermission } from '@/src/auth/usePermission';
import { useBillCoverMutations, useBillCovers } from '@/src/hooks/useProcurementDetail';
import { usePurchaseTypes } from '@/src/hooks/usePurchaseTypes';
import type { BillCoverRow } from '@/src/lib/dailyProfit/contract';
import type { ProcurementDetail, ProcurementInvoiceRow } from '@/src/lib/db/procurementLifecycle';
import { formatDay, formatNumberExact } from '@/src/lib/format';
import { inclusiveDays } from '@/src/lib/rentalPeriod';
import { useRefusalText } from '@/src/lib/refusals';

/**
 * "Days of this bill" (daily profit, REQ-26): which days a rental or fuel bill covers, so that the bill replaces the estimate of those days.
 * One section for each live bill of a rental or fuel purchase, and nothing on any other purchase. Mounted after the page has its content.
 */
export type BillCoverPurchase = Pick<ProcurementDetail, 'id' | 'purchase_type_id' | 'rental_from' | 'rental_to' | 'items' | 'invoices' | 'po_number'>;
type Bill = ProcurementInvoiceRow;

/** A bill that counts: the same rule as the database (not voided, not cancelled, with an amount). */
const isLive = (bill: Bill) => !bill.voided_at && !bill.erp_cancelled_at && bill.erp_docstatus !== 2 && bill.amount !== null;
const billName = (bill: Bill) => bill.vi_number ?? bill.reference_number ?? bill.id;

export const BillCoverSections: React.FC<{ purchase: BillCoverPurchase; canWrite: boolean }> = ({ purchase, canWrite }) => {
  const bills = purchase.invoices.filter(isLive);
  const mayBeFuel = purchase.items.some((item) => item.stock_item_id);
  if (bills.length === 0) return null;
  if (!purchase.purchase_type_id && !mayBeFuel) return null;
  return <PurchaseSections purchase={purchase} bills={bills} canWrite={canWrite} mayBeFuel={mayBeFuel} />;
};

interface KindProps { purchase: BillCoverPurchase; bills: Bill[]; canWrite: boolean; query: ReturnType<typeof useBillCovers> }

const PurchaseSections: React.FC<Omit<KindProps, 'query'> & { mayBeFuel: boolean }> = ({ mayBeFuel, ...props }) => {
  const query = useBillCovers(props.purchase.id);
  return props.purchase.purchase_type_id ? <TypedPurchase {...props} query={query} mayBeFuel={mayBeFuel} /> : <FuelPurchase {...props} query={query} />;
};

const TypedPurchase: React.FC<KindProps & { mayBeFuel: boolean }> = ({ mayBeFuel, ...props }) => {
  const types = usePurchaseTypes();
  const rental = Boolean(props.purchase.rental_from) || types.data?.find((type) => type.id === props.purchase.purchase_type_id)?.isRental;
  if (rental) return <RentalPurchase {...props} />;
  if (rental === undefined && mayBeFuel && (props.query.isPending || props.query.isError)) return <FuelPurchase {...props} />;
  return rental === false && mayBeFuel ? <FuelPurchase {...props} /> : null;
};

const RentalPurchase: React.FC<KindProps> = ({ purchase, bills, canWrite, query }) => (
  <>{bills.map((bill) => (
    <BillDays key={bill.id} purchaseId={purchase.id} query={query} bill={bill} poNumber={purchase.po_number} named={bills.length > 1} canWrite={canWrite} period={purchase.rental_from && purchase.rental_to ? { from: purchase.rental_from, to: purchase.rental_to } : undefined} />
  ))}</>
);

const FuelPurchase: React.FC<KindProps> = ({ purchase, bills, canWrite, query }) => {
  const { t } = useTranslation('dailyProfit');
  const title = t('billCover.title', 'Days of this bill');
  const refused = (query.error as { code?: string } | null)?.code === '42501';
  if (!query.data || (query.isError && !purchase.items.some((item) => query.data?.fuelLineIds.includes(item.id)))) return <RecordSection title={title}>{refused ? <ListState variant="refused" section={title} /> : <ReadState query={query} section={title} quiet isEmpty={() => false}>{() => null}</ReadState>}</RecordSection>;
  const data = query.data;
  const fuel = purchase.items.filter((item) => data.fuelLineIds.includes(item.id));
  if (fuel.length === 0) return null;
  const detail = fuel.map((item) => `${item.name} · ${formatNumberExact(Number(item.quantity))}`).join(', ');
  return <>{bills.map((bill) => <BillDays key={bill.id} purchaseId={purchase.id} query={query} bill={bill} poNumber={purchase.po_number} named={bills.length > 1} canWrite={canWrite} fuelDetail={detail} />)}</>;
};

interface Days { from: string; to: string }
interface Editing extends Days { cover?: BillCoverRow }

/** The days of one bill. `named` shows the bill number, for a purchase with several bills. `fuelDetail` makes it a fuel bill: one row without a machine. */
const BillDays: React.FC<{ bill: Bill; purchaseId: string; query: ReturnType<typeof useBillCovers>; canWrite: boolean; period?: Days; fuelDetail?: string; named: boolean; poNumber: string | null }> = ({ bill, purchaseId, query, canWrite, period, fuelDetail, named, poNumber }) => {
  const { t } = useTranslation('dailyProfit');
  const { remove } = useBillCoverMutations(bill.id, purchaseId);
  const refusal = useRefusalText();
  const [editing, setEditing] = useState<Editing | null>(null);
  // The first save and the last removal replace the button that was pressed.
  const addRef = useRef<HTMLButtonElement>(null);
  const [changes, setChanges] = useState(0);
  useEffect(() => { if (changes) focusAfterRow(() => addRef.current); }, [changes]);
  const [removing, setRemoving] = useState<BillCoverRow | null>(null);
  const isFuel = fuelDetail !== undefined;
  const title = t('billCover.title', 'Days of this bill');
  const rows = (query.data?.covers ?? []).filter((cover) => cover.invoiceId === bill.id && (cover.groupKey === 'fuel') === isFuel);
  // The days of an hourly rental check are changed in that check.
  const covers = rows.filter((row) => !row.check);
  const byCheck = covers.length < rows.length;
  const mayCheck = usePermission()('transition', 'equipmentAvailability');
  const open = () => setEditing(period ?? { from: '', to: '' });
  const change = (cover: BillCoverRow) => setEditing({ cover, from: cover.coverFrom, to: cover.coverTo });
  const locked = (row: BillCoverRow) => !canWrite || row.check;

  const columns: Column<BillCoverRow>[] = [
    { key: 'asset', sortable: false, size: 260, header: isFuel ? t('billCover.item', 'Item') : t('billCover.asset', 'Machine'), cell: (row) => (
      <span className="block min-w-0">
        <span className="block font-medium">{isFuel ? t('billCover.fuel', 'Fuel') : row.assetName ?? (row.assetId ? t('billCover.asset', 'Machine') : '')}</span>
        <span className="block text-sm text-muted-foreground">{isFuel ? fuelDetail : row.check ? t('billCover.checkSource', 'From the hourly rental check')
          : row.groupKey === 'machines_monthly' ? t('billCover.monthly', 'Rented by the month') : t('billCover.dayOrHour', 'Rented by the day or hour')}</span>
      </span>
    ) },
    { key: 'from', sortable: false, size: 130, header: t('billCover.from', 'From'), cell: (row) => formatDay(row.coverFrom) },
    { key: 'to', sortable: false, size: 130, header: t('billCover.to', 'To'), cell: (row) => formatDay(row.coverTo) },
    { key: 'days', sortable: false, size: 110, header: t('billCover.days', 'Days'), cell: (row) => t('billCover.dayCount', { count: inclusiveDays(row.coverFrom, row.coverTo), defaultValue_one: '{{count}} day', defaultValue_other: '{{count}} days' }) },
    ...(rows.some(locked) ? [{ key: 'lock', sortable: false, size: 56, header: '', cell: (row: BillCoverRow) => locked(row) ? <span role="img" aria-label={t('billCover.readOnlyMark', 'Read only')} className="text-muted-foreground"><Icon name="lock" aria-hidden /></span> : null }] : []),
  ];

  const help = !canWrite ? t('billCover.readOnly', 'The billed days. You cannot change them.')
    : isFuel ? t('billCover.fuelHelp', 'The days billed for fuel. The bill replaces the estimated fuel cost on these days.')
    : rows.length > 1 ? t('billCover.multi', 'One bill, one row for each machine.')
    : t('billCover.help', 'Bill {{bill}} covers these days. The bill replaces rental cost that is still an estimate on these days.', { bill: billName(bill) });
  const empty = isFuel ? t('billCover.emptyHelpFuel', 'Until the days are entered, this bill replaces no fuel estimate in daily profit.')
    : t('billCover.emptyHelp', 'Until the days are entered, these rental days stay "Cost incomplete" in daily profit.');
  const mayAdd = canWrite && query.isSuccess && rows.length > 0;
  // The database answers the days only to a person who may record this bill.
  const refused = (query.error as { code?: string } | null)?.code === '42501';

  return (
    <RecordSection data-testid="bill-cover-section" title={title} subline={named ? billName(bill) : undefined} actions={mayAdd
      ? <Button ref={addRef} variant="outline" size="sm" onClick={isFuel ? () => change(covers[0]) : open}>{!isFuel && <Icon name="plus" aria-hidden />}{isFuel ? t('billCover.change', 'Change days') : t('billCover.add', 'Add machine')}</Button> : undefined}>
      {refused ? <ListState variant="refused" section={title} /> : <ReadState query={query} section={title} quiet isEmpty={() => false}>
        {() => rows.length === 0 ? (
          <RecordEmptyState icon="cal" title={t('billCover.emptyTitle', 'No billed days yet')} description={canWrite ? empty : `${empty} ${t('billCover.emptyReadOnly', 'You cannot enter them.')}`}
            action={canWrite ? <Button ref={addRef} onClick={open}>{period ? t('billCover.fillPeriod', 'Enter days, {{from}} to {{to}}', { from: formatDay(period.from), to: formatDay(period.to) }) : t('billCover.fill', 'Enter days')}</Button> : undefined} />
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{help}</p>
            {byCheck && <p className="text-sm text-muted-foreground">{t('billCover.checkHelp', 'Days from the hourly rental check are changed in that check.')}{mayCheck && <> <Link className="font-medium text-primary-text underline-offset-4 hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center" to="/equipment/availability">{t('billCover.checkOpen', 'Open rental checks')}</Link></>}</p>}
            <DataTable tableId="purchase-bill-cover-days" rows={rows} columns={columns} rowKey={(row) => row.id} accessibleName={title}
              rowMenu={canWrite && covers.length > 0 ? (row) => row.check ? [] : [
                { label: t('billCover.change', 'Change days'), onClick: () => change(row) },
                { label: t('billCover.remove', 'Remove days'), danger: true, onClick: () => { remove.reset(); setRemoving(row); } },
              ] : undefined} />
          </div>
        )}
      </ReadState>}
      {editing && <BillDaysForm key={editing.cover?.id ?? 'new'} purchaseId={purchaseId} bill={bill} poNumber={poNumber} isFuel={isFuel} editing={editing} covers={covers} prefilled={!editing.cover && Boolean(period)}
        onChangeRow={change} onClose={() => { setEditing(null); setChanges((n) => n + 1); }} />}
      {removing && <ConfirmDialog open tone="destructive" title={t('billCover.remove', 'Remove days')} confirmLabel={t('billCover.remove', 'Remove days')} loading={remove.isPending}
        description={<RemoveText cover={removing} />} error={remove.error ? refusal(remove.error).headline : undefined}
        restoreFocusFallback={() => addRef.current} onCancel={() => setRemoving(null)} onConfirm={() => remove.mutate(removing.id, { onSuccess: () => { setRemoving(null); setChanges((n) => n + 1); } })} />}
    </RecordSection>
  );
};

const RemoveText: React.FC<{ cover: BillCoverRow }> = ({ cover }) => {
  const { t } = useTranslation('dailyProfit');
  return <>{t('billCover.removeHelp', 'The days of {{name}} leave this bill. The cost of those days becomes an estimate again.', { name: cover.assetName ?? (cover.assetId ? t('billCover.asset', 'Machine') : t('billCover.fuel', 'Fuel')) })}</>;
};

/** The window that states or changes the days. It saves at once. A machine of a saved row is fixed: another machine is another row. */
const BillDaysForm: React.FC<{ bill: Bill; purchaseId: string; poNumber: string | null; isFuel: boolean; editing: Editing; covers: BillCoverRow[]; prefilled: boolean; onChangeRow: (cover: BillCoverRow) => void; onClose: () => void }> = ({ bill, purchaseId, poNumber, isFuel, editing, covers, prefilled, onChangeRow, onClose }) => {
  const { t } = useTranslation('dailyProfit');
  const refusal = useRefusalText();
  const { save } = useBillCoverMutations(bill.id, purchaseId);
  const saved = editing.cover;
  const [machine, setMachine] = useState<AssetChoice | null>(null);
  const [from, setFrom] = useState(editing.from);
  const [to, setTo] = useState(editing.to);
  const [tried, setTried] = useState(false);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const needsMachine = !isFuel && !saved;
  const existing = needsMachine && machine ? covers.find((cover) => cover.assetId === machine.id) : undefined;
  const reversed = Boolean(from && to && to < from);
  const day = from ? formatDay(from) : '';

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setTried(true);
    setSaveError(null);
    if (!from || !to || reversed || existing || (needsMachine && !machine)) { focusFirstInvalid(); return; }
    save.mutate({ id: saved?.id ?? null, ...(isFuel ? { groupKey: 'fuel' as const } : {}), assetId: saved ? saved.assetId : machine?.id ?? null, coverFrom: from, coverTo: to }, {
      onSuccess: onClose,
      onError: (error) => { const { headline, detail } = refusal(error); setSaveError({ headline, detail }); },
    });
  };

  return (
    <EntityFormModal open title={t('billCover.title', 'Days of this bill')} submitLabel={t('billCover.save', 'Save days')} onSubmit={submit} onClose={onClose} appValidates
      loading={save.isPending} submitError={saveError} dirty={Boolean(machine) || from !== editing.from || to !== editing.to}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{poNumber ? `${billName(bill)} · ${poNumber}` : billName(bill)}</p>
        {needsMachine && <AssetSearchField label={t('billCover.asset', 'Machine')} module="equipment" required value={machine?.id ?? null} selected={machine} onChange={(_, asset) => setMachine(asset)}
          error={tried && !machine ? t('billCover.machineRequired', 'Choose the machine.') : undefined} />}
        {saved?.assetId && <p className="text-sm font-medium">{saved.assetName ?? t('billCover.asset', 'Machine')}</p>}
        <FormGrid>
          <DateField label={t('billCover.from', 'From')} required fullWidth value={from} onChange={setFrom} helper={prefilled ? t('billCover.prefilled', 'Filled from the rental period of the purchase') : undefined}
            error={tried && !from ? t('billCover.fromRequired', 'Choose the first day.') : undefined} />
          <DateField label={t('billCover.to', 'To')} required fullWidth value={to} onChange={setTo}
            error={tried && !to ? t('billCover.toRequired', 'Choose the last day.') : reversed ? t('billCover.toBeforeFrom', 'The last day is before the first day. The earliest is {{day}}.', { day }) : undefined} />
        </FormGrid>
        {reversed && <Button type="button" variant="outline" size="sm" onClick={() => setTo(from)}>{t('billCover.use', 'Use {{day}}', { day })}</Button>}
        {existing && machine && (
          <StatusNotice tone="error" role="alert">
            <span>{t('billCover.duplicate', '{{machine}} has days for this bill already.', { machine: machine.name })}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => onChangeRow(existing)}>{t('billCover.changeRow', 'Change its row')}</Button>
          </StatusNotice>
        )}
      </div>
    </EntityFormModal>
  );
};
