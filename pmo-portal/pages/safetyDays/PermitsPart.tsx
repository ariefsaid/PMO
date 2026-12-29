import { getActiveOrgTimezone } from "@/src/lib/locale/activeLocale";
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { DateField, SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { useSafetyList, useSafetyMutations } from '@/src/hooks/useSafetyDays';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatDay, formatInstantTime, zonedDatetimeLocalToInstant } from '@/src/lib/format';
import type { StartSafetyDay } from '@/src/hooks/useSafetyDays';
import type { SafetyDayDetail } from '@/src/lib/db/safetyDays';
import { PART_HEADING } from './partHelpers';
import { useSaveEntry } from './useSaveEntry';

const stamp = (iso: string) => `${formatDay(iso)} ${formatInstantTime(iso)}`;

/** Permit to work (FR-DSF-005): number, type from the client's list, valid-from to valid-to, issued by; recorded only (OQ-DSF-2). */
export const PermitsPart: React.FC<{ detail: SafetyDayDetail; editable: boolean; start?: StartSafetyDay }> = ({ detail, editable, start }) => {
  const { t } = useTranslation('safety');
  const { toast } = useToast();
  const m = useSafetyMutations();
  const { save, saving } = useSaveEntry(detail.day.id, start);
  const types = useSafetyList('permit_type');
  const date = detail.day.work_date;
  const [number, setNumber] = useState('');
  const [typeId, setTypeId] = useState('');
  const [fromDate, setFromDate] = useState(date);
  const [from, setFrom] = useState('07:00');
  const [toDate, setToDate] = useState(date);
  const [to, setTo] = useState('17:00');
  const [issuedBy, setIssuedBy] = useState('');
  const fail = (err: unknown) => { const { headline, detail: d } = classifyMutationError(err); toast(headline, d, 'warning'); };
  // #3125: validity is a start and an end day, each with its wall time, so a multi-day permit reads as issued.
  const isoDay = /^\d{4}-\d{2}-\d{2}$/;
  const orderOk = `${toDate}T${to}` >= `${fromDate}T${from}`;
  const validFrom = fromDate && isoDay.test(fromDate) ? zonedDatetimeLocalToInstant(`${fromDate}T${from}`, getActiveOrgTimezone())?.toISOString() : undefined;
  const validTo = toDate && isoDay.test(toDate) ? zonedDatetimeLocalToInstant(`${toDate}T${to}`, getActiveOrgTimezone())?.toISOString() : undefined;
  const ok = validFrom && validTo && number.trim() && /^\d{2}:\d{2}$/.test(from) && /^\d{2}:\d{2}$/.test(to) && orderOk;
  const typeLabel = (id: string | null) => types.data?.find((x) => x.id === id)?.label;

  const add = async () => {
    const saved = await save(t('permits.saved', 'Permit saved'), ({ id }) => m.savePermit.mutateAsync({
      dayId: id, permitNumber: number, typeId: typeId || null, issuedBy,
      validFrom: validFrom!, validTo: validTo!,
    }));
    if (saved) { setNumber(''); setTypeId(''); setIssuedBy(''); }
  };
  return (
    <RecordSection bodyClassName="min-w-0 [overflow-wrap:anywhere]" title={t('permits.title', 'Permit to work')} headingId={PART_HEADING.permits} data-testid="safety-permits">
      {detail.permits.length === 0 && <p className="text-muted-foreground">{t('permits.none', 'No permit recorded')}</p>}
      <ul className="divide-y divide-border">
        {detail.permits.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid="safety-permit-row">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium">{p.permit_number}</span>
              {typeLabel(p.type_id) && <span className="text-muted-foreground">{typeLabel(p.type_id)}</span>}
              <span className="tabular-nums">{stamp(p.valid_from)} – {stamp(p.valid_to)}</span>
              {p.issued_by && <span className="text-muted-foreground">{t('permits.issuedBy', { defaultValue: 'Issued by {{name}}', name: p.issued_by })}</span>}
              <StatusPill variant={p.state === 'open' ? 'open' : 'won'}>{p.state === 'open' ? t('permits.open', 'Open') : t('permits.closed', 'Closed')}</StatusPill>
            </span>
            {editable && (
              <span className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => void m.setPermitState.mutateAsync({ id: p.id, state: p.state === 'open' ? 'closed' : 'open' }).catch(fail)}>{p.state === 'open' ? t('permits.close', 'Close') : t('permits.reopen', 'Reopen')}</Button>
                <Button variant="ghost" size="sm" onClick={() => void m.deletePermit.mutateAsync(p.id).catch(fail)}>{t('form.remove', 'Remove')}</Button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {editable && (
        <form className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (ok) void add(); }}>
          <TextField label={t('permits.number', 'Permit number')} value={number} onChange={setNumber} required />
          {(types.data?.length ?? 0) > 0 && (
            <SelectField label={t('permits.type', 'Permit type')} value={typeId} onChange={setTypeId} options={[{ value: '', label: t('permits.typeNone', 'No type') }, ...(types.data ?? []).map((x) => ({ value: x.id, label: x.label }))]} />
          )}
          <DateField label={t('permits.validFrom', 'Valid from')} value={fromDate} onChange={setFromDate} fullWidth />
          <TextField label={t('permits.fromTime', 'From time')} type="time" value={from} onChange={setFrom} required error={isoDay.test(fromDate) && !validFrom ? t("form.invalidWallTime", "This time does not exist in the organisation timezone") : undefined} />
          <DateField label={t('permits.validTo', 'Valid to')} value={toDate} onChange={setToDate} fullWidth error={validFrom && validTo && !orderOk ? t('permits.order', 'Valid-to must not be before valid-from') : undefined} />
          <TextField label={t('permits.toTime', 'To time')} type="time" value={to} onChange={setTo} required error={isoDay.test(toDate) && !validTo ? t("form.invalidWallTime", "This time does not exist in the organisation timezone") : undefined} />
          <TextField label={t('permits.issuer', 'Issued by')} value={issuedBy} onChange={setIssuedBy} />
          <div className="sm:col-span-2"><Button type="submit" variant="primary" disabled={!ok || saving || m.savePermit.isPending} data-testid="safety-permit-add">{t('permits.add', 'Add permit')}</Button></div>
        </form>
      )}
    </RecordSection>
  );
};
