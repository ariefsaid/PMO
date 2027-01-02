import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Button as LinkButton } from '@/src/components/shadcn/button';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useToast } from '@/src/components/blocks/Toast';
import { Drawer, DrawerSection } from '@/src/components/templates/Drawer';
import { RowMenu } from '@/src/components/templates/table';
import { useLabourCostMutations, useLabourPersonRates } from '@/src/hooks/useLabourCost';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { LabourPersonKey, LabourPersonRate, LabourRateEvent, LabourRatePerson } from '@/src/lib/db/labourCost';
import { formatCalendarDayInTimeZone, formatDay, formatInstantTime } from '@/src/lib/format';
import { getActiveLocale } from '@/src/lib/locale/activeLocale';
import { parseRefusal, useRefusalText } from '@/src/lib/refusals';
import { ArchiveRateDialog, EndRateDialog } from './rateDialogs';
import { hasUnpriced, type RateText } from './rateText';

function changeText(t: TFunction<'labourCost'>, { kind, actor }: LabourRateEvent): string {
  const name = actor ?? 'PMO';
  switch (kind) {
    case 'rate_added': return t('change.added', '{{name}} added a rate', { name });
    case 'rate_imported': return t('change.imported', '{{name}} added a rate by import', { name });
    case 'rate_ended': return t('change.ended', '{{name}} ended a rate', { name });
    case 'rate_archived': return t('change.archived', '{{name}} archived a rate', { name });
    default: return t('change.changed', '{{name}} changed a rate', { name });
  }
}

/** One person's rates over the list: the rate of today, every earlier and later one with the hours it priced, and who changed them. */
export const PersonRates: React.FC<{
  personKey: LabourPersonKey; canManage: boolean; text: RateText; refusals: Record<string, string>;
  /** A form for this person is open above the panel. */
  nestedOpen: boolean;
  onClose: () => void; onNewRate: (p: LabourRatePerson) => void; onEdit: (p: LabourRatePerson, r: LabourPersonRate) => void; onChangeClass: (p: LabourRatePerson) => void;
}> = ({ personKey: key, canManage, text, refusals, nestedOpen, onClose, onNewRate, onEdit, onChangeClass }) => {
  const { t } = useTranslation('labourCost');
  const { toast } = useToast();
  const refusal = useRefusalText();
  const query = useLabourPersonRates(key);
  const m = useLabourCostMutations();
  const [endFor, setEndFor] = useState<{ rate: LabourPersonRate; observed: LabourPersonRate[] } | null>(null);
  const [archiveFor, setArchiveFor] = useState<{ rate: LabourPersonRate; observed: LabourPersonRate[] } | null>(null);
  const [archiveError, setArchiveError] = useState<string>();
  const today = useOrgToday();
  const person = query.data?.person;
  const rates = query.data?.rates ?? [];
  const own = rates.filter((r) => r.source === 'own');
  const current = rates.find((r) => r.id === person?.rate?.id);
  const classId = person?.classId ?? person?.rate?.classId ?? null;

  const reason = (x: unknown) => {
    const r = parseRefusal(x);
    if (r?.code === 'LCM_RATE_LOCKED' && r.values.priced_until) return { headline: t('endTooEarly', 'Hours until {{until}} already have a price.', { until: formatDay(r.values.priced_until) }), detail: '' };
    const known = refusal(x);
    return known.known ? { headline: known.headline, detail: known.detail } : classifyMutationError(x, refusals);
  };
  const rateMenu = (r: LabourPersonRate) => {
    const end = { label: t('administration:labourCost.end', 'End'), onClick: () => setEndFor({ rate: r, observed: own }) };
    const label = t('rateMenu', 'Actions for the rate from {{day}}', { day: formatDay(r.effectiveFrom) });
    if (Number(r.pricedHours) > 0) return <RowMenu ariaLabel={label} items={[end]}
      reason={t('endOnly', 'Edit and archive are not possible. This rate already priced {{hours}} hours.', { count: Number(r.pricedHours), hours: text.number(r.pricedHours) })} />;
    return <RowMenu ariaLabel={label} items={[{ label: t('edit', 'Edit'), onClick: () => person && onEdit(person, r) }, end,
      { label: t('administration:labourCost.archive', 'Archive'), onClick: () => { setArchiveError(undefined); setArchiveFor({ rate: r, observed: own }); } }]} />;
  };
  const used = (r: LabourPersonRate) => {
    const priced = Number(r.pricedHours);
    const hours = { count: priced, hours: text.number(r.pricedHours) };
    if (r.source !== 'own') return t('usedShared', '{{source}}, {{hours}} hours', { source: text.source(r), ...hours });
    return priced > 0 ? t('used', 'Used for {{hours}} hours', hours) : t('notUsed', 'Not used yet');
  };

  return <>
    <Drawer open title={person?.name ?? t('title', 'Labour cost')} width="lg" nestedOpen={nestedOpen || Boolean(endFor) || Boolean(archiveFor)} onClose={onClose}
      subtitle={person && [text.code(person), person.email].filter(Boolean).join(' · ')}
      footer={canManage && person ? <Button variant="primary" onClick={() => onNewRate(person)}><Icon name="plus" />{t('newRate', 'New rate')}</Button> : undefined}>
      {query.isError ? <ListState variant="error" title={t('ratesError', 'Rates could not be loaded')} sub={t('ratesErrorSub', 'The connection or the server has a problem.')} onRetry={() => void query.refetch()} />
        : !person ? <ListState variant="loading" rows={8} /> : <>
        <DrawerSection title={t('currentRate', 'Current rate')}>
          <p className="text-metric font-semibold tabular-nums">{person.rate ? <>{text.money(person.rate.amount, false)} <span className="text-control font-normal text-muted-foreground">{text.basis(person.rate.basis)}</span></> : t('noRate', 'No rate')}</p>
          {person.rate && person.rate.source !== 'own' && <p className="text-control text-muted-foreground">{text.source(person.rate)}</p>}
          {hasUnpriced(person) && <p className="mt-1 text-control text-warning-foreground">{t('hoursWaiting', '{{hours}} hours not priced yet', { count: Number(person.unpricedHours), hours: text.number(person.unpricedHours) })}</p>}
          <dl className="mt-4 grid gap-2 text-control">
            {person.rate && <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{t('since', 'Applies since')}</dt><dd>{formatDay(person.rate.effectiveFrom)}</dd></div>}
            <div className="flex items-center justify-between gap-4"><dt className="text-muted-foreground">{t('administration:labourCost.class', 'Class')}</dt>
              <dd className="flex flex-wrap items-center justify-end gap-x-3">{text.className(classId) || t('noClass', 'None yet')}
                {canManage && person.workerId && !person.hasLogin && <LinkButton variant="link" className="h-auto p-0 text-primary-text max-sm:min-h-11" onClick={() => onChangeClass(person)}>{t('changeClass', 'Change class')}</LinkButton>}</dd></div>
            {current && <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{t('overtime', 'Overtime')}</dt>
              <dd>{t('overtimeFact', '×{{n}} after {{hours}} hours a day', { n: text.number(current.overtimeMultiplier), hours: text.number(current.dayHours) })}</dd></div>}
          </dl>
          {person.hasLogin && person.workerId && own.length > 0 && <StatusNotice tone="neutral" className="mt-4">{t('sameRate', 'Attendance and timesheets both use this rate.')}</StatusNotice>}
        </DrawerSection>
        <DrawerSection title={t('history', 'Rate history')}>
          {rates.length === 0 ? <p className="text-control text-muted-foreground">{t('noRates', 'No rates yet')}</p> : <ul className="divide-y divide-border text-control" data-testid="labour-rate-history">{rates.map((r) => <li key={r.id} className="flex items-start gap-3 py-2.5">
            <div className="min-w-0 flex-1"><p className="font-medium">{text.period(r.effectiveFrom, r.effectiveTo, today)}</p><p className="text-muted-foreground">{used(r)}</p></div>
            <span className="text-right tabular-nums">{text.money(r.amount, false)} <span className="text-muted-foreground">{text.basis(r.basis)}</span></span>
            {canManage && <span className="flex size-7 shrink-0 justify-center">{r.source === 'own' && rateMenu(r)}</span>}
          </li>)}</ul>}
        </DrawerSection>
        {query.data!.changes.length > 0 && <DrawerSection title={t('changes', 'Changes')}>
          <ul className="grid gap-2 text-control" data-testid="labour-rate-changes">{query.data!.changes.map((c, i) => <li key={`${c.at}-${i}`} className="flex gap-3">
            <span className="w-32 shrink-0 text-muted-foreground">{formatDay(formatCalendarDayInTimeZone(new Date(c.at), getActiveLocale().timezone))} {formatInstantTime(c.at)}</span><span className="min-w-0">{changeText(t, c)}</span>
          </li>)}</ul>
        </DrawerSection>}
      </>}
    </Drawer>
    {endFor && <EndRateDialog min={[endFor.rate.effectiveFrom, endFor.rate.pricedUntil ?? ''].sort()[1]} pending={m.applyInterval.isPending} onClose={() => setEndFor(null)}
      onEnd={async (endDate) => {
        try { await m.applyInterval.mutateAsync({ kind: 'rate', action: 'end', row: endFor.rate, endDate, observed: endFor.observed }); } catch (x) { return reason(x); }
        toast(t('rateEnded', 'Rate ended'), person?.name, 'success');
        setEndFor(null);
      }} />}
    {archiveFor && <ArchiveRateDialog pending={m.applyInterval.isPending} error={archiveError} onClose={() => setArchiveFor(null)}
      onArchive={() => void m.applyInterval.mutateAsync({ kind: 'rate', action: 'archive', row: archiveFor.rate, observed: archiveFor.observed })
        .then(() => { toast(t('rateArchived', 'Rate archived'), person?.name, 'success'); setArchiveFor(null); }, (x: unknown) => { const r = reason(x); setArchiveError([r.headline, r.detail].filter(Boolean).join(' ')); })} />}
  </>;
};
