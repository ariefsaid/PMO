import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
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
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { AssetSearchField, type AssetChoice } from '@/src/components/equipment/AssetSearchField';
import { usePermission } from '@/src/auth/usePermission';
import { useBillCoverMutations, useBillCovers } from '@/src/hooks/useProcurementDetail';
import { useEquipmentAssetIdentityById } from '@/src/hooks/useEquipmentAssetIdentities';
import { useRentalTermHistory, useSavedRentalChecks } from '@/src/hooks/useEquipmentAvailability';
import { usePurchaseTypes } from '@/src/hooks/usePurchaseTypes';
import type { BillCover, BillCoverGroup, ProcurementDetail, ProcurementInvoiceRow } from '@/src/lib/db/procurementLifecycle';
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
  if (purchase.purchase_type_id) return <TypedPurchase purchase={purchase} bills={bills} canWrite={canWrite} mayBeFuel={mayBeFuel} />;
  return mayBeFuel ? <FuelPurchase purchase={purchase} bills={bills} canWrite={canWrite} /> : null;
};

interface KindProps { purchase: BillCoverPurchase; bills: Bill[]; canWrite: boolean }

const TypedPurchase: React.FC<KindProps & { mayBeFuel: boolean }> = ({ mayBeFuel, ...props }) => {
  const types = usePurchaseTypes();
  const rental = Boolean(props.purchase.rental_from) || types.data?.find((type) => type.id === props.purchase.purchase_type_id)?.isRental;
  if (rental) return <RentalPurchase {...props} />;
  return rental === false && mayBeFuel ? <FuelPurchase {...props} /> : null;
};

const RentalPurchase: React.FC<KindProps> = ({ purchase, bills, canWrite }) => {
  const may = usePermission();
  const checks = useSavedRentalChecks(undefined, may('transition', 'equipmentAvailability') ? purchase.id : undefined);
  return <>{bills.map((bill) => (
    <BillDays key={bill.id} bill={bill} poNumber={purchase.po_number} named={bills.length > 1} canWrite={canWrite} period={purchase.rental_from && purchase.rental_to ? { from: purchase.rental_from, to: purchase.rental_to } : undefined}
      checks={(checks.data ?? []).filter((check) => check.invoice_number === billName(bill)).map((check) => ({ id: check.id, from: check.period_from, to: check.period_to }))} />
  ))}</>;
};

const FuelPurchase: React.FC<KindProps> = ({ purchase, bills, canWrite }) => {
  // The answer of a bill names the lines of the purchase that are fuel, for every person who may record the bill.
  const ids = useBillCovers(bills[0].id).data?.fuelLineIds;
  const fuel = purchase.items.filter((item) => ids?.includes(item.id));
  if (fuel.length === 0) return null;
  const detail = fuel.map((item) => `${item.name} · ${formatNumberExact(Number(item.quantity))}`).join(', ');
  return <>{bills.map((bill) => <BillDays key={bill.id} bill={bill} poNumber={purchase.po_number} named={bills.length > 1} canWrite={canWrite} fuelDetail={detail} checks={[]} />)}</>;
};

interface Days { from: string; to: string }
interface Row extends Days { id: string; cover?: BillCover; assetId: string | null }
interface Editing extends Days { cover?: BillCover }

const MachineName: React.FC<{ id: string }> = ({ id }) => {
  const { t } = useTranslation('equipment');
  const machine = useEquipmentAssetIdentityById(id);
  if (machine.data) return <>{machine.data.name}</>;
  return <>{machine.isError ? t('assetSearch.nameError', 'Machine name not loaded') : machine.data === null ? t('assetSearch.missing', 'Machine not available') : t('assetSearch.loadingName', 'Loading machine…')}</>;
};

/** The days of one bill. `named` shows the bill number, for a purchase with several bills. `fuelDetail` makes it a fuel bill: one row without a machine. */
const BillDays: React.FC<{ bill: Bill; canWrite: boolean; period?: Days; fuelDetail?: string; checks: (Days & { id: string })[]; named: boolean; poNumber: string | null }> = ({ bill, canWrite, period, fuelDetail, checks, named, poNumber }) => {
  const { t } = useTranslation('dailyProfit');
  const query = useBillCovers(bill.id);
  const { remove } = useBillCoverMutations(bill.id);
  const refusal = useRefusalText();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<BillCover | null>(null);
  const isFuel = fuelDetail !== undefined;
  const title = t('billCover.title', 'Days of this bill');
  const covers = (query.data?.covers ?? []).filter((cover) => (cover.groupKey === 'fuel') === isFuel);
  const rows: Row[] = [
    ...covers.map((cover) => ({ id: cover.id, cover, assetId: cover.assetId, from: cover.coverFrom, to: cover.coverTo })),
    ...checks.map((check) => ({ ...check, assetId: null })),
  ];
  const onlyChecks = covers.length === 0 && checks.length > 0;
  const open = () => setEditing(period ?? { from: '', to: '' });
  const change = (cover: BillCover) => setEditing({ cover, from: cover.coverFrom, to: cover.coverTo });
  const locked = (row: Row) => !canWrite || !row.cover;

  const columns: Column<Row>[] = [
    { key: 'asset', sortable: false, size: 260, header: isFuel ? t('billCover.item', 'Item') : t('billCover.asset', 'Machine'), cell: (row) => (
      <span className="block min-w-0">
        <span className="block font-medium">{isFuel ? t('billCover.fuel', 'Fuel') : row.assetId ? <MachineName id={row.assetId} /> : t('billCover.checkMachine', 'Machine of the rental check')}</span>
        <span className="block text-sm text-muted-foreground">{isFuel ? fuelDetail : !row.cover ? t('billCover.checkSource', 'From the hourly rental check')
          : row.cover.groupKey === 'machines_monthly' ? t('billCover.monthly', 'Rented by the month') : t('billCover.dayOrHour', 'Rented by the day or hour')}</span>
      </span>
    ) },
    { key: 'from', sortable: false, size: 130, header: t('billCover.from', 'From'), cell: (row) => formatDay(row.from) },
    { key: 'to', sortable: false, size: 130, header: t('billCover.to', 'To'), cell: (row) => formatDay(row.to) },
    { key: 'days', sortable: false, size: 110, header: t('billCover.days', 'Days'), cell: (row) => t('billCover.dayCount', { count: inclusiveDays(row.from, row.to), defaultValue_one: '{{count}} day', defaultValue_other: '{{count}} days' }) },
    ...(rows.some(locked) ? [{ key: 'lock', sortable: false, size: 56, header: '', cell: (row: Row) => locked(row) ? <span role="img" aria-label={t('billCover.readOnlyMark', 'Read only')} className="text-muted-foreground"><Icon name="lock" aria-hidden /></span> : null }] : []),
  ];

  const help = onlyChecks ? t('billCover.checkHelp', 'The hourly rental check covers these days already. Change them in that check.')
    : !canWrite ? t('billCover.readOnly', 'The billed days. You cannot change them.')
    : isFuel ? t('billCover.fuelHelp', 'The days billed for fuel. The bill replaces the estimated fuel cost on these days.')
    : rows.length > 1 ? t('billCover.multi', 'One bill, one row for each machine.')
    : t('billCover.help', 'Bill {{bill}} covers these days. The bill replaces rental cost that is still an estimate on these days.', { bill: billName(bill) });
  const empty = isFuel ? t('billCover.emptyHelpFuel', 'Until the days are entered, this bill replaces no fuel estimate in daily profit.')
    : t('billCover.emptyHelp', 'Until the days are entered, these rental days stay "Cost incomplete" in daily profit.');
  const mayAdd = canWrite && query.isSuccess && rows.length > 0 && !onlyChecks;
  // The database answers the days only to a person who may record this bill.
  const refused = (query.error as { code?: string } | null)?.code === '42501';

  return (
    <RecordSection data-testid="bill-cover-section" title={title} subline={named ? billName(bill) : undefined} actions={mayAdd
      ? <Button variant="outline" size="sm" onClick={isFuel ? () => change(covers[0]) : open}>{!isFuel && <Icon name="plus" aria-hidden />}{isFuel ? t('billCover.change', 'Change days') : t('billCover.add', 'Add machine')}</Button> : undefined}>
      {refused ? <ListState variant="refused" section={title} /> : <ReadState query={query} section={title} quiet isEmpty={() => false}>
        {() => rows.length === 0 ? (
          <RecordEmptyState icon="cal" title={t('billCover.emptyTitle', 'No billed days yet')} description={canWrite ? empty : `${empty} ${t('billCover.emptyReadOnly', 'You cannot enter them.')}`}
            action={canWrite ? <Button onClick={open}>{period ? t('billCover.fillPeriod', 'Enter days, {{from}} to {{to}}', { from: formatDay(period.from), to: formatDay(period.to) }) : t('billCover.fill', 'Enter days')}</Button> : undefined} />
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{help}</p>
            <DataTable rows={rows} columns={columns} rowKey={(row) => row.id} accessibleName={title}
              rowMenu={canWrite && covers.length > 0 ? (row) => row.cover && [
                { label: t('billCover.change', 'Change days'), onClick: () => change(row.cover as BillCover) },
                { label: t('billCover.remove', 'Remove days'), danger: true, onClick: () => { remove.reset(); setRemoving(row.cover as BillCover); } },
              ] : undefined} />
          </div>
        )}
      </ReadState>}
      {editing && <BillDaysForm key={editing.cover?.id ?? 'new'} bill={bill} poNumber={poNumber} isFuel={isFuel} editing={editing} covers={covers} prefilled={!editing.cover && Boolean(period)}
        onChangeRow={change} onClose={() => setEditing(null)} />}
      {removing && <ConfirmDialog open tone="destructive" title={t('billCover.remove', 'Remove days')} confirmLabel={t('billCover.remove', 'Remove days')} loading={remove.isPending}
        description={<RemoveText cover={removing} />} error={remove.error ? refusal(remove.error).headline : undefined}
        onCancel={() => setRemoving(null)} onConfirm={() => remove.mutate(removing.id, { onSuccess: () => setRemoving(null) })} />}
    </RecordSection>
  );
};

const RemoveText: React.FC<{ cover: BillCover }> = ({ cover }) => {
  const { t } = useTranslation('dailyProfit');
  const machine = useEquipmentAssetIdentityById(cover.assetId ?? undefined);
  return <>{t('billCover.removeHelp', 'The days of {{name}} leave this bill. The cost of those days becomes an estimate again.', { name: machine.data?.name ?? (cover.assetId ? t('billCover.asset', 'Machine') : t('billCover.fuel', 'Fuel')) })}</>;
};

/** The window that states or changes the days. It saves at once. A machine of a saved row is fixed: another machine is another row. */
const BillDaysForm: React.FC<{ bill: Bill; poNumber: string | null; isFuel: boolean; editing: Editing; covers: BillCover[]; prefilled: boolean; onChangeRow: (cover: BillCover) => void; onClose: () => void }> = ({ bill, poNumber, isFuel, editing, covers, prefilled, onChangeRow, onClose }) => {
  const { t } = useTranslation('dailyProfit');
  const refusal = useRefusalText();
  const { save } = useBillCoverMutations(bill.id);
  const saved = editing.cover;
  const [machine, setMachine] = useState<AssetChoice | null>(null);
  const [from, setFrom] = useState(editing.from);
  const [to, setTo] = useState(editing.to);
  const [tried, setTried] = useState(false);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const terms = useRentalTermHistory(machine?.id ?? '', Boolean(machine));
  const needsMachine = !isFuel && !saved;
  const existing = needsMachine && machine ? covers.find((cover) => cover.assetId === machine.id) : undefined;
  const reversed = Boolean(from && to && to < from);
  const day = from ? formatDay(from) : '';

  // The rent basis of the machine on the billed days says which cost group the bill replaces.
  const group = (): BillCoverGroup | null => {
    if (isFuel) return 'fuel';
    if (saved) return saved.groupKey;
    const term = terms.isError ? undefined : terms.data?.find((row) => row.rented_from <= to && (row.rented_to ?? '9999-12-31') >= from);
    return term ? (term.basis === 'month' ? 'machines_monthly' : 'machines_day_hour') : null;
  };
  // Without a term that covers the days the cost group is not known, and the form saves no guess.
  const unknownGroup = needsMachine && machine && !existing && !terms.isPending && group() === null ? (terms.isError ? 'failed' : from && to && !reversed ? 'missing' : null) : null;
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setTried(true);
    setSaveError(null);
    const groupKey = group();
    if (!from || !to || reversed || existing || (needsMachine && !machine) || !groupKey) { focusFirstInvalid(); return; }
    save.mutate({ groupKey, assetId: saved ? saved.assetId : machine?.id ?? null, coverFrom: from, coverTo: to }, {
      onSuccess: onClose,
      onError: (error) => { const { headline, detail } = refusal(error); setSaveError({ headline, detail }); },
    });
  };

  return (
    <EntityFormModal open title={t('billCover.title', 'Days of this bill')} submitLabel={t('billCover.save', 'Save days')} onSubmit={submit} onClose={onClose} appValidates
      loading={save.isPending || (Boolean(machine) && terms.isLoading)} submitError={saveError} dirty={Boolean(machine) || from !== editing.from || to !== editing.to}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{poNumber ? `${billName(bill)} · ${poNumber}` : billName(bill)}</p>
        {needsMachine && <AssetSearchField label={t('billCover.asset', 'Machine')} module="equipment" required value={machine?.id ?? null} selected={machine} onChange={(_, asset) => setMachine(asset)}
          error={tried && !machine ? t('billCover.machineRequired', 'Choose the machine.') : undefined} />}
        {saved?.assetId && <p className="text-sm font-medium"><MachineName id={saved.assetId} /></p>}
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
        {unknownGroup && machine && (
          <StatusNotice tone="error" role="alert">
            <span>{unknownGroup === 'failed'
              ? t('billCover.termsFailed', 'The rental terms of {{machine}} could not be read. They say which cost this bill replaces, so nothing is saved until they are read.', { machine: machine.name })
              : t('billCover.termsMissing', 'No rental terms of {{machine}} that you can see cover these days. They say which cost this bill replaces, so nothing is saved without them.', { machine: machine.name })}</span>
            {unknownGroup === 'failed' && <Button type="button" variant="outline" size="sm" disabled={terms.isFetching} onClick={() => void terms.refetch()}>{t('state.retry', 'Try again')}</Button>}
          </StatusNotice>
        )}
      </div>
    </EntityFormModal>
  );
};
