import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FieldError } from '@/src/components/blocks/form';
import { SelectField, TextField, MonthField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import type { ProcurementInvoiceRow } from '@/src/lib/db/procurementLifecycle';
import type { BillRow } from '@/src/lib/db/vendorWithholdingSlips';
import type { PphType } from '@/src/lib/vendorWithholding';
import { formatSlipCents, parsePositiveSlipMoney, parseDecimalCents, sumSlipMoney, bupotRefusal, type RecordSlipInput } from '@/src/lib/vendorWithholdingSlip';
import { formatCurrencyCents, parseMoneyInputAtScale } from '@/src/lib/format';
import { useVendorWithholdingBillContexts, useVendorWithholdingCandidates } from '@/src/hooks/useVendorWithholdingSlips';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useOrgBusinessTimezone } from '@/src/hooks/useResolvedLocale';
import { VendorInvoiceIdentity } from '@/src/components/procurement/VendorInvoiceIdentity';
import { vendorInvoiceIdentityAccessibleLabel } from '@/src/components/procurement/vendorInvoiceIdentityLabels';
import { DateField } from '@/src/components/blocks/fields';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';

import { DataTable, type Column } from '@/src/components/templates/table';
export interface VendorWithholdingSlipModalProps {
  invoice: ProcurementInvoiceRow;
  vendorId: string;
  vendorName?: string;
  open: boolean;
  loading?: boolean;
  onClose: () => void;
  onSave: (input: RecordSlipInput) => Promise<unknown>;
}
type Selected = { bill: BillRow; declared: boolean };
const parseMonth = (value: string) => /^\d{4}-\d{2}-01$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : null;

export function VendorWithholdingSlipModal({ invoice, vendorId, vendorName, open, loading = false, onClose, onSave }: VendorWithholdingSlipModalProps) {
  const { t } = useTranslation();
  const orgTimezone = useOrgBusinessTimezone();
  const today = useOrgToday(orgTimezone);
  const currentMonth = `${today.slice(0, 7)}-01`;
  const [number, setNumber] = useState('');
  const [slipDate, setSlipDate] = useState(today);
  const [period, setPeriod] = useState(currentMonth);
  const [pphType, setPphType] = useState<PphType>((invoice.withheld_pph_type as PphType) || 'pph23');
  const [base, setBase] = useState('');
  const [amount, setAmount] = useState('');
  const [selected, setSelected] = useState<Record<string, Selected>>({});
  const [billLimitHit, setBillLimitHit] = useState(false);
  const initialized = useRef(false);
  const [baseTouched, setBaseTouched] = useState(false);
  const [amountTouched, setAmountTouched] = useState(false);
  const [submitError, setSubmitError] = useState<{ headline: string; detail?: string } | null>(null);
  const [intentId] = useState(() => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
  const candidateQuery = useVendorWithholdingCandidates({ vendorId, pphType, currency: invoice.currency, enabled: open });
  const candidatePages = useMemo(() => candidateQuery.data?.pages.map((page) => page.rows) ?? [], [candidateQuery.data]);
  const candidates = useMemo(() => candidatePages.flatMap((page) => page), [candidatePages]);
  const billContexts = useVendorWithholdingBillContexts(candidatePages);
  const starting = selected[invoice.id];
  useEffect(() => {
    if (!open) { initialized.current = false; return; }
    const candidate = candidates.find((bill) => bill.invoice_id === invoice.id);
    if (!initialized.current) {
      initialized.current = true;
      setBillLimitHit(false);
      setSlipDate(today);
      setPeriod(currentMonth);
      // The initiating invoice is already in the parent detail projection. Seed it independently
      // of candidate pagination so a later page cannot determine whether it starts selected.
      const startingBill: BillRow = candidate ?? {
        invoice_id: invoice.id, vendor_id: vendorId, currency: invoice.currency,
        withheld_amount: String(invoice.withheld_amount), withheld_pph_type: invoice.withheld_pph_type,
        invoice_date: invoice.invoice_date, procurement_id: invoice.procurement_id,
        vi_number: invoice.vi_number, reference_number: invoice.reference_number,
      } as BillRow;
      setSelected((old) => ({ ...old, [invoice.id]: { bill: startingBill, declared: false } }));
    } else if (candidate) {
      setSelected((old) => old[invoice.id] ? { ...old, [invoice.id]: { ...old[invoice.id], bill: candidate } } : old);
    }
  }, [candidates, currentMonth, invoice, open, today, vendorId]);
  const selectedBills = Object.values(selected);
  const sum = sumSlipMoney(selectedBills.map(({ bill }) => bill.withheld_amount));
  const localizedCents = (raw: string) => {
    const parsed = parseMoneyInputAtScale(raw, 2);
    return parsed !== null && parsed > 0 ? parsePositiveSlipMoney(parsed.toFixed(2)) : null;
  };
  const entered = localizedCents(amount);
  const parsedBase = localizedCents(base);
  const selectedAmount = sum === null ? null : formatSlipCents(sum);
  const exactMatch = sum !== null && entered !== null && sum === (parseDecimalCents(entered) ?? -1);
  const canSubmit = Boolean(number.trim() && slipDate && slipDate <= today && parsedBase && entered && exactMatch && selectedBills.length > 0 && selectedBills.length <= 100 && selectedBills.every(({ bill, declared }) => (bill.withheld_pph_type === null ? declared : bill.withheld_pph_type === pphType)) && parseMonth(period) && period <= currentMonth && (parseDecimalCents(entered) ?? -1) <= (parseDecimalCents(parsedBase) ?? -1));

  // Empty values and business limits keep the button off. A wrong format or an impossible date keeps it on: a press shows the message at the field.
  const billsOk = selectedBills.length > 0 && selectedBills.length <= 100 && selectedBills.every(({ bill, declared }) => (bill.withheld_pph_type === null ? declared : bill.withheld_pph_type === pphType));
  const slipDateFuture = Boolean(slipDate) && slipDate > today;
  const periodWrong = !parseMonth(period) || period > currentMonth;
  const exceedsBase = entered !== null && parsedBase !== null && (parseDecimalCents(entered) ?? -1) > (parseDecimalCents(parsedBase) ?? -1);
  const limitOff = !number.trim() || !slipDate || !base.trim() || !amount.trim() || !billsOk || (entered !== null && !exactMatch) || exceedsBase;

  // The initiating bill is retained even if the candidate page changes or it has already moved out of the page.
  const toggle = (bill: BillRow, checked: boolean) => {
    setBillLimitHit(checked && selectedBills.length >= 100);
    setSelected((old) => {
      if (!checked) { const copy = { ...old }; delete copy[bill.invoice_id]; return copy; }
      if (Object.keys(old).length >= 100) return old;
      return { ...old, [bill.invoice_id]: { bill, declared: bill.withheld_pph_type !== null } };
    });
  };
  const columns: Column<BillRow>[] = [
    { key: 'select', header: t('bupot.select', 'Select'), cell: (bill) => {
      const context = billContexts[bill.invoice_id] ?? { state: 'pending' as const };
      const identity = vendorInvoiceIdentityAccessibleLabel({ referenceNumber: bill.reference_number, viNumber: bill.vi_number, invoiceDate: bill.invoice_date, context, t });
      return <Checkbox className="max-[767px]:!size-11" checked={Boolean(selected[bill.invoice_id])} onChange={(checked) => toggle(bill, checked)} label={t('bupot.selectBill', 'Select bill {{bill}}', { bill: identity })} />;
    } },
    { key: 'bill', header: t('bupot.bill', 'Bill'), cell: (bill) => <VendorInvoiceIdentity
      referenceNumber={bill.reference_number} viNumber={bill.vi_number} invoiceDate={bill.invoice_date}
      context={billContexts[bill.invoice_id] ?? { state: 'pending' }} className="max-w-full"
    /> },
    { key: 'withheld', header: t('bupot.withheld', 'Withheld'), align: 'num', cell: (bill) => <span className="tabular-nums">{formatCurrencyCents(Number(bill.withheld_amount), bill.currency)}</span> },
    { key: 'type', header: t('bupot.type', 'PPh type'), cell: (bill) => bill.withheld_pph_type ? (bill.withheld_pph_type === 'pph23' ? 'PPh 23' : 'PPh 4(2)') : <span className="flex items-center gap-2"><Checkbox className="max-[767px]:!size-11" disabled={!selected[bill.invoice_id]} checked={selected[bill.invoice_id]?.declared ?? false} onChange={(checked) => selected[bill.invoice_id] && setSelected((old) => ({ ...old, [bill.invoice_id]: { bill, declared: checked } }))} label={t('bupot.confirmUnknown', 'Confirm as {{type}} from issued slip', { type: pphType === 'pph23' ? 'PPh 23' : 'PPh 4(2)' })} /><span className="cursor-pointer" onClick={(event) => { if ((event.target as HTMLElement).closest('[role=checkbox]')) return; if (selected[bill.invoice_id]) setSelected((old) => ({ ...old, [bill.invoice_id]: { bill, declared: !old[bill.invoice_id].declared } })); }} onKeyDown={(event) => { if ((event.key === ' ' || event.key === 'Enter') && selected[bill.invoice_id]) { event.preventDefault(); setSelected((old) => ({ ...old, [bill.invoice_id]: { bill, declared: !old[bill.invoice_id].declared } })); } }} role="button" tabIndex={selected[bill.invoice_id] ? 0 : -1}>{selected[bill.invoice_id] ? t('bupot.confirmUnknown', 'Confirm as {{type}} from issued slip', { type: pphType === 'pph23' ? 'PPh 23' : 'PPh 4(2)' }) : t('bupot.selectFirst', 'Select this bill first.')}</span></span> },
  ];

  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setSubmitError(null); setBaseTouched(true); setAmountTouched(true);
    if (!canSubmit) { focusFirstInvalid(); return; } // the message is at the field; nothing is sent
    try {
      await onSave({ slipId: intentId, vendorId, slipNumber: number.trim(), slipDate, taxPeriod: period, pphType,
        taxBase: parsedBase!, withheldAmount: entered!, invoiceIds: Object.keys(selected).sort(),
        declaredInvoiceIds: Object.entries(selected).filter(([, v]) => v.bill.withheld_pph_type === null && v.declared).map(([id]) => id).sort() });
      onClose();
    } catch (error) {
      const refusal = bupotRefusal(error);
      const headlines = { stale: t('bupot.refusal.stale', 'This slip changed. Reload it before saving.'), conflict: t('bupot.refusal.conflict', 'A slip number or bill is already covered. Inspect existing slip history.'), invalidFacts: t('bupot.refusal.invalidFacts', 'Review the entered facts and selected bills.'), ineligibleBill: t('bupot.refusal.ineligibleBill', 'One or more bills are no longer eligible.'), amountMismatch: t('bupot.refusal.amountMismatch', 'The issued amount does not match selected bills.'), typeConfirmation: t('bupot.refusal.typeConfirmation', 'Confirm the unknown bill types.'), billLimit: t('bupot.refusal.billLimit', 'A slip can cover at most 100 bills.'), notPermitted: t('bupot.refusal.notPermitted', 'You do not have permission to record this slip.'), notFound: t('bupot.refusal.notFound', 'The slip or bill is no longer available.'), voided: t('bupot.refusal.voided', 'This slip has already been voided.'), retrySameIntent: t('bupot.refusal.retrySameIntent', 'The result is uncertain. Retry with this same slip intent.') };
      const remedies = { reload: t('bupot.remedy.reload', 'Reload and review the latest slip facts.'), inspect: t('bupot.remedy.inspect', 'Inspect existing coverage before recording another slip.'), edit: t('bupot.remedy.edit', 'Edit the facts and try again.'), retry: t('bupot.remedy.retry', 'Retry this same request; do not start a new slip.') };
      setSubmitError({ headline: headlines[refusal.key as keyof typeof headlines], detail: remedies[refusal.remedy] });
    }
  };

  return <EntityFormModal open={open} title={t('bupot.recordTitle', 'Record bukti potong')} submitLabel={t('bupot.record', 'Record bukti potong')} onSubmit={submit} onClose={onClose} loading={loading} dirty appValidates submitDisabled={limitOff} submitError={submitError} width="lg">
    <div className="[&_dt]:!text-foreground">
    <p className="mb-3 text-sm text-foreground">{t('bupot.vendor', 'Supplier')}: {vendorName || t('bupot.vendorUnavailable', 'Supplier details not recorded')} · {invoice.currency}</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField label={t('bupot.slipNumber', 'Issued slip number')} value={number} onChange={setNumber} required maxLength={100} />
      <DateField label={t('bupot.slipDate', 'Slip date')} max={today} value={slipDate} onChange={setSlipDate} error={slipDateFuture ? t('bupot.invalidSlipDate', 'Choose a slip date no later than today.') : undefined} required />
      <MonthField label={t('bupot.taxPeriodMonth', 'Tax period (month)')} max={today.slice(0, 7)} value={period.slice(0, 7)} onChange={(value) => setPeriod(value && `${value}-01`)} error={periodWrong ? t('bupot.invalidTaxPeriod', 'Choose a tax month no later than the current month.') : undefined} required />
      <SelectField label={t('bupot.type', 'PPh type')} value={pphType} onChange={(value) => {
        const next = value as PphType; setPphType(next); setBillLimitHit(false);
        setSelected((old) => Object.fromEntries(Object.entries(old).flatMap(([id, entry]) => entry.bill.withheld_pph_type && entry.bill.withheld_pph_type !== next ? [] : [[id, { ...entry, declared: entry.bill.withheld_pph_type === null ? false : entry.declared }]])));
      }}
        options={/* i18n-exempt: PPh category identifiers are statutory labels and stay language-invariant. */ [{ value: 'pph23', label: 'PPh 23' }, { value: 'pph4_2', label: 'PPh 4(2)' }]}
      />
      <TextField label={`${t('bupot.taxBase', 'Tax base')} (${invoice.currency})`} value={base} onChange={setBase} onBlur={() => setBaseTouched(true)} error={baseTouched && base.trim() !== '' && !parsedBase ? t('bupot.invalidAmount', 'Enter a positive amount with at most two decimal places.') : undefined} inputMode="decimal" required />
      <TextField label={`${t('bupot.withheldAmount', 'Issued withheld amount')} (${invoice.currency})`} value={amount} onChange={setAmount} onBlur={() => setAmountTouched(true)} error={amountTouched && amount.trim() !== '' && !entered ? t('bupot.invalidAmount', 'Enter a positive amount with at most two decimal places.') : amountTouched && parsedBase && entered && (parseDecimalCents(entered) ?? -1) > (parseDecimalCents(parsedBase) ?? -1) ? t('bupot.amountExceedsBase', 'Issued withholding cannot exceed the tax base.') : undefined} inputMode="decimal" required />
    </div>
    <p className="mt-2 text-sm text-foreground">{t('bupot.typeWarning', 'Confirm the PPh type from the issued external slip. PMO does not issue or cancel tax documents.')}</p>
    <div className="mt-4 flex items-center justify-between gap-3"><h3 className="font-semibold">{t('bupot.candidates', 'Eligible bills')}</h3><span className="text-sm tabular-nums">{t('bupot.selectedTotal', 'Selected total: {{currency}} {{amount}}', { currency: invoice.currency, amount: selectedAmount ?? '—' })}</span></div>
    {candidateQuery.isError ? <p role="alert" className="text-sm text-destructive-text">{t('bupot.candidateError', 'Unable to load eligible bills. Your entries are kept. Retry loading.')} <Button variant="outline" onClick={() => void candidateQuery.refetch()}>{t('bupot.retry', 'Retry')}</Button></p> : candidates.length === 0 && !candidateQuery.isLoading ? <ListState variant="empty" title={t('bupot.candidateEmpty', 'No eligible bills for this supplier, currency and PPh type.')} /> : <DataTable rows={candidates} columns={columns} rowKey={(bill) => bill.invoice_id} state={candidateQuery.isLoading ? 'loading' : undefined} tableId="procurement-vendorwithholdingslipmodal-table" />}
    {candidateQuery.hasNextPage && <Button type="button" variant="outline" onClick={() => void candidateQuery.fetchNextPage()} disabled={candidateQuery.isFetchingNextPage}>{t('bupot.loadMore', 'Load more bills')}</Button>}
    <div className="sticky bottom-0 z-10 mt-3 border-t border-border bg-popover p-3"><p className="text-sm font-medium text-foreground">{t('bupot.selectedBills', 'Selected bills ({{count}})', { count: selectedBills.length })}</p>{billLimitHit && <FieldError>{t('bupot.refusal.billLimit', 'A slip can cover at most 100 bills.')}</FieldError>}<p className="text-sm tabular-nums" aria-live="polite">{t('bupot.reconciliation', 'Selection {{sum}} · Slip {{amount}} · Difference {{difference}}', { sum: selectedAmount ? formatCurrencyCents(Number(selectedAmount), invoice.currency) : '—', amount: entered ? formatCurrencyCents(Number(entered), invoice.currency) : '—', difference: sum !== null && entered ? formatCurrencyCents(Number(formatSlipCents(sum - (parseDecimalCents(entered) ?? 0n))), invoice.currency) : '—' })}</p></div>
    {!exactMatch && amount && <FieldError>{t('bupot.amountMismatch', 'The slip amount must exactly equal selected bill withholding.')}</FieldError>}
    {starting && <p className="sr-only">{t('bupot.startingBillSelected', 'Starting bill selected')}</p>}
    </div>
  </EntityFormModal>;
}
