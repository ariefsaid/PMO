import HourlyRentalCheck from './HourlyRentalCheck';
import React, { useMemo, useRef, useState } from 'react';
import { safeTrack, trackJobDone, trackJobStarted } from '@/src/lib/analytics';
import { DateField } from '@/src/components/blocks/fields';
import { useTranslation } from 'react-i18next';
import { NumberField } from '@/src/components/blocks/fields/NumberField';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { TextField } from '@/src/components/blocks/fields';
import { AssetSearchField, type AssetChoice } from '@/src/components/equipment/AssetSearchField';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { Figure } from '@/src/components/blocks/figures';
import { useAuth } from '@/src/auth/useAuth';
import { useRentalCheck } from '@/src/hooks/useEquipmentAvailability';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatTableMoney, formatIsoDay, formatMonthYearShort, normalizeLocalizedDecimal } from '@/src/lib/format';
import type { EquipmentStatus } from '@/src/lib/equipmentMetrics';
import type { RentalCheckDay } from '@/src/lib/db/equipmentAvailability';
import { monthEnd, monthStart } from './equipmentWeek';
import { machinesCheckedIn, rememberChecked } from './rentalCheckMemory';
import { UnrecordedDays } from './UnrecordedDays';

import { DataTable, type Column } from '@/src/components/templates/table';
type Asset = { id: string; code: string; name: string };
type Props = { assets: Asset[]; today: string; monthFrom: string; statusLabel: (status: EquipmentStatus) => string; canIncludeUnproven?: boolean; /** Opens the status view for one machine. */ onOpenStatus?: (assetId: string) => void };

export default function RentalInvoiceCheck({ assets, today, monthFrom, statusLabel, canIncludeUnproven = true, onOpenStatus }: Props) {
  const { t } = useTranslation();
  const check = useRentalCheck();
  const [hourly, setHourly] = useState(false);
  // CF-EQ-3 starts once, at the first machine pick.
  const jobStarted = useRef(false);
  const [choice, setChoice] = useState<AssetChoice | null>(null);
  const [asset, setAsset] = useState('');
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [invoice, setInvoice] = useState('');
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [proofLinks, setProofLinks] = useState<Record<string, string>>({});
  const money = (value: string, currency: string | null) => currency ? (formatTableMoney(value, currency) ?? '—') : '—';
  // A monthly bill gets a monthly check: the period ends on the last day of its month unless the person types another end.
  const from = start ?? monthFrom; const to = end ?? (from && monthEnd(from));
  const month = monthStart(from || monthFrom);
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id; const userId = currentUser?.id;
  const thisMonth = today.slice(0, 7); const lastMonth = monthStart(today, -1).slice(0, 7);
  const lastChecked = useMemo(() => orgId && userId ? machinesCheckedIn({ orgId, userId }, lastMonth) : [], [orgId, userId, lastMonth]);
  const remember = () => { if (orgId && userId && choice) rememberChecked({ orgId, userId }, thisMonth, lastMonth, choice); };
  const clear = () => { check.reset(); setProofLinks({}); setProblem(null); setReason(''); };
  const pick = (id: string | null, machine: AssetChoice | null) => {
    if (id && !jobStarted.current) { jobStarted.current = true; safeTrack(() => trackJobStarted('CF-EQ-3')); }
    clear(); setAsset(id ?? ''); setChoice(machine);
  };
  const goToMonth = (step: number) => { const first = monthStart(month, step); clear(); setStart(first); setEnd(monthEnd(first)); };
  const run = async (includeReason: boolean) => {
    setProblem(null); setProofLinks({});
    // The typed amount is read in the viewer's number convention and sent as a canonical decimal (#2618).
    const amount = invoice.trim() === '' ? '' : normalizeLocalizedDecimal(invoice, 2);
    if (amount === null) { setProblem(t('equipment:availability.amountInvalid', 'Enter the amount as a number with at most 2 decimals')); return; }
    try {
      await check.mutateAsync({ assetId: asset, from, to, invoice: amount, reason: includeReason ? reason : undefined });
      safeTrack(() => trackJobDone('CF-EQ-3'));
      jobStarted.current = false;
      remember();
    }
    catch (error) { setProblem(classifyMutationError(error).headline); }
  };
  const proofLink = async (path: string) => {
    try { const url = await repositories.equipmentAvailability.proofUrl(path); setProofLinks((previous) => ({ ...previous, [path]: url })); }
    catch (error) { setProblem(classifyMutationError(error).headline); }
  };
  return <RecordSection headingId="eav-check-h" title={t('equipment:availability.checkHeading', 'Rental invoice check')}>
    <p className="mb-3 text-muted-foreground">{t('equipment:availability.loadedScope', '{{count}} machines on the loaded pages. The search lists every rented machine.', { count: assets.length })}</p>
    {problem && <p role="alert" className="mb-3 text-destructive-text">{problem}</p>}
    <div role="group" aria-label={t('equipment:availability.billMonth', 'Invoice month')} className="mb-3 flex items-center gap-2">
      <span className="text-muted-foreground">{t('equipment:availability.billMonth', 'Invoice month')}</span>
      <Button variant="outline" size="icon" aria-label={t('equipment:availability.prevMonth', 'Previous month')} onClick={() => goToMonth(-1)}><Icon name="back" /></Button>
      <span className="min-w-20 text-center font-medium tabular-nums" aria-live="polite">{formatMonthYearShort(month)}</span>
      <Button variant="outline" size="icon" aria-label={t('equipment:availability.nextMonth', 'Next month')} onClick={() => goToMonth(1)}><Icon name="chev" /></Button>
    </div>
    {lastChecked.length > 0 && <div role="group" aria-label={t('equipment:availability.lastChecked', 'You checked these last month')} className="mb-3">
      <p className="mb-1.5 text-muted-foreground">{t('equipment:availability.lastChecked', 'You checked these last month')}</p>
      <div className="flex flex-wrap gap-2">{lastChecked.map((m) => <Button key={m.id} variant="outline" size="sm" className="rounded-full font-normal" onClick={() => pick(m.id, m)}>{m.code} {m.name}</Button>)}</div>
    </div>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <AssetSearchField rentedOnly module="equipment" label={t('equipment:availability.rentedAsset', 'Rented machine')} value={asset || null}
        noneLabel={t('equipment:availability.choose', 'Choose…')} selected={choice} onChange={pick} />
      <DateField label={t('equipment:availability.from', 'Invoice period from')} value={from} onChange={(v) => { clear(); setStart(v); }} />
      <DateField label={t('equipment:availability.to', 'Invoice period to')} value={to} onChange={(v) => { clear(); setEnd(v); }} />
      {!hourly && <NumberField localeAware label={t('equipment:availability.invoiceAmount', 'Vendor invoice amount')} value={invoice} onChange={(v) => { clear(); setInvoice(v); }} />}
    </div>
    <div className="mt-3"><Checkbox label={t('equipment:availability.hourly', 'Hourly rental')} checked={hourly} onChange={(v) => { clear(); setHourly(v); }}>{t('equipment:availability.hourly', 'Hourly rental')}</Checkbox></div>
    {hourly ? <HourlyRentalCheck key={`${asset}:${from}:${to}`} assetId={asset} from={from} to={to} onChecked={() => { jobStarted.current = false; remember(); }} /> : <>
    <Button variant="primary" className="mt-3" disabled={!asset || !from || !to || check.isPending} onClick={() => void run(false)}>{t('equipment:availability.runCheck', 'Check invoice')}</Button>
    {check.data && <div className="mt-4" role="region" aria-label={t('equipment:availability.result', 'Check result')}>
      <dl className="grid max-w-md grid-cols-2 gap-x-6 gap-y-1">
        <dt>{t('equipment:availability.rentalAmount', 'Rental amount')}</dt><dd className="text-right"><Figure>{money(check.data.rental_amount, check.data.currency)}</Figure></dd>
        <dt>{t('equipment:availability.deduction', 'Downtime deduction')}</dt><dd className="text-right"><Figure>{money(check.data.deduction, check.data.currency)}</Figure></dd>
        <dt>{t('equipment:availability.expected', 'Expected invoice')}</dt><dd className="text-right"><Figure>{money(check.data.expected_amount, check.data.currency)}</Figure></dd>
      </dl>
      {check.data.difference != null && (() => {
        const diff = Number(check.data.difference);
        const amount = money(check.data.difference.replace(/^-/, ''), check.data.currency);
        return <p role="status" className="mt-3 text-control font-medium tabular-nums">{diff > 0
          ? t('equipment:availability.overBilled', 'Over-billed by {{amount}}', { amount })
          : diff < 0 ? t('equipment:availability.underBilled', 'Under-billed by {{amount}}', { amount })
            : t('equipment:availability.invoiceMatches', 'The invoice matches the expected amount')}</p>;
      })()}
      <UnrecordedDays assetId={asset} from={from} to={to} today={today} onOpenStatus={onOpenStatus} />
      <p className="mt-1 text-muted-foreground">{t('equipment:availability.unrecordedRented', 'Days with no status recorded are counted as rented; only recorded down days are deducted.')}</p>
      <h3 className="mt-6 mb-2 font-semibold">{t('equipment:availability.days', 'Down days')}</h3>
      {check.data.days.length === 0 && <p className="text-muted-foreground">{t('equipment:availability.noDownDays', 'No down days in this period')}</p>}
      {check.data.days.length > 0 && <DataTable<RentalCheckDay> embedded rows={check.data.days} columns={[
        { key: 'date', header: t('equipment:availability.day', 'Day'), kind: 'primary', rowHeader: true, cell: (d) => <span className="whitespace-nowrap">{formatIsoDay(d.date)}</span> },
        { key: 'status', header: t('equipment:availability.statusCol', 'Status'), cell: (d) => statusLabel(d.status) },
        { key: 'proof', header: t('equipment:availability.proof', 'Proof'), cell: (d) => d.proven ? t('equipment:availability.proven', 'Proven') : d.deducted ? t('equipment:availability.unprovenIncluded', 'Unproven — included with reason') : t('equipment:availability.unproven', 'Unproven — not deducted') },
        { key: 'files', header: t('equipment:availability.files', 'Files'), cell: (d) => d.proofs.length === 0 ? null : <span className="flex flex-wrap gap-1">{d.proofs.map((proof) => proofLinks[proof.file_path]
          ? <a key={proof.id} href={proofLinks[proof.file_path]} target="_blank" rel="noreferrer" className="text-primary-text underline">{proof.file_name}</a>
          : <Button key={proof.id} variant="ghost" size="sm" onClick={() => void proofLink(proof.file_path)}>{t('equipment:availability.openProof', 'Open {{name}}', { name: proof.file_name })}</Button>)}</span> },
      ] satisfies Column<RentalCheckDay>[]} rowKey={(d) => d.date} tableId="rental-check-days" accessibleName={t('equipment:availability.days', 'Down days')}
        />}
      {check.data.unproven_days.length > 0 && !check.data.included_unproven_reason && !canIncludeUnproven && <p className="mt-3 text-sm text-muted-foreground">{t('equipment:availability.onlyFinanceIncludes', 'Unproven down days are not deducted. Only an Admin or Finance user can include them, with a reason.')}</p>}
      {check.data.unproven_days.length > 0 && !check.data.included_unproven_reason && canIncludeUnproven && <div className="mt-3">
        <TextField label={t('equipment:availability.reason', 'Reason to include unproven days')} value={reason} onChange={setReason} />
        <Button variant="outline" className="mt-2" disabled={!reason.trim() || check.isPending} onClick={() => void run(true)}>{t('equipment:availability.include', 'Include unproven days')}</Button>
      </div>}
    </div>}
    </>}
  </RecordSection>;
}
