import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button as LinkButton } from '@/src/components/shadcn/button';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { Combobox, DateField, NumberField, SelectField, TextField, personOption } from '@/src/components/blocks/fields';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { useLabourPersonRates } from '@/src/hooks/useLabourCost';
import { useUsers } from '@/src/hooks/useUsers';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { validateRateInput, type LabourClass, type LabourPersonRate, type LabourRate, type LabourRateInput, type LabourRatePerson, type RateBasis, type RateSubject } from '@/src/lib/db/labourCost';
import { formatDay, formatMoneyInputValue, parseMoneyInputAtScale } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { parseRefusal, useRefusalText } from '@/src/lib/refusals';
import { hasUnpriced, keyOf, personKey, type RateText } from './rateText';

const BASES: RateBasis[] = ['hourly', 'daily', 'monthly'];

export interface RateFormProps {
  /** False while the newest rate of the person is on screen: the fields stay for when the form comes back. */
  open: boolean;
  /** Set when the form opens for one person. Without it the form first asks for a person, a class or a role. */
  person?: LabourRatePerson;
  /** The own rate to change. */
  rate?: LabourPersonRate;
  people: LabourRatePerson[];
  /** Classes that can take a new rate. */
  classes: LabourClass[];
  /** The class and role rates on screen; a new one is compared with them. */
  rates: { data?: LabourRate[]; isError: boolean; refetch: () => unknown };
  text: RateText;
  currency?: string;
  /** Class and role rates wait for "Save changes" on the page. The rate of one person is saved at once. */
  shared: boolean;
  refusals: Record<string, string>;
  saving: boolean;
  onClose: () => void;
  onSaveShared: (input: LabourRateInput, observed: LabourRate[]) => Promise<void>;
  onSavePerson: (input: LabourRateInput, person: LabourRatePerson, version: string) => Promise<void>;
  onSeeLatest: (person: LabourRatePerson) => void;
}

/** One form for every rate: a person, a role or a class. */
export const RateForm: React.FC<RateFormProps> = ({ open, person: fixed, rate, people, classes, rates, text, currency, shared, refusals, saving, onClose, onSaveShared, onSavePerson, onSeeLatest }) => {
  const { t } = useTranslation('labourCost');
  const refusal = useRefusalText();
  const users = useUsers({ enabled: !fixed });
  const [subjectKind, setSubjectKind] = useState<RateSubject | ''>(fixed ? 'person' : '');
  const [picked, setPicked] = useState('');
  const [roleKey, setRoleKey] = useState('');
  const classFor = (p?: LabourRatePerson) => classes.find((c) => c.id === (rate?.classId ?? p?.classId))?.id ?? classes[0]?.id ?? '';
  const [classId, setClassId] = useState(classFor(fixed));
  const [basis, setBasis] = useState<RateBasis>(rate?.basis ?? 'hourly');
  const [startAmount] = useState(rate ? formatMoneyInputValue(Number(rate.amount), getNumberLocale()) : '');
  const [amount, setAmount] = useState(startAmount);
  const [overtime, setOvertime] = useState(rate ? String(Number(rate.overtimeMultiplier)) : '1');
  const [dayHours, setDayHours] = useState(rate ? String(Number(rate.dayHours)) : '8');
  const [monthHours, setMonthHours] = useState(rate ? String(Number(rate.monthHours)) : '173');
  // The first day with hours and no rate: the rate then covers every one of them.
  const firstDay = (p?: LabourRatePerson) => (p && hasUnpriced(p) ? p.unpricedFrom ?? '' : '');
  const [from, setFrom] = useState(rate?.effectiveFrom ?? firstDay(fixed));
  // Priced hours that come later end the new rate before them, so that it can be saved.
  const lastDay = (p?: LabourRatePerson) => (p && hasUnpriced(p) ? p.unpricedUntil ?? '' : '');
  const [to, setTo] = useState(rate ? rate.effectiveTo ?? '' : lastDay(fixed));
  const [unusual, setUnusual] = useState(false);
  // What was on screen when the form opened. A save sends it back, so a change by somebody else is noticed.
  const [version, setVersion] = useState(fixed?.version);
  const [observed, setObserved] = useState(rates.data);
  if (!observed && rates.data) setObserved(rates.data);
  const [refused, setRefused] = useState<{ until: string; first: string } | null>(null);
  const [err, setErr] = useState<SubmitError | null>(null);

  const listed = (key: string) => people.find((p) => personKey(p) === key);
  // A login that the list does not hold has no rate yet; its state is read when it is chosen.
  const unlisted = useLabourPersonRates(!fixed && picked && !listed(picked) ? keyOf(picked) : null);
  const live = fixed ? listed(personKey(fixed)) ?? fixed : listed(picked) ?? unlisted.data?.person;

  const roles = useMemo(() => [...new Set((users.data ?? []).map((u) => String(u.role)))].sort(), [users.data]);
  const unnamed = t('administration:labourCost.unnamedPerson', 'Unnamed person');
  const noLogin = t('noLogin', 'No login');
  const personOptions = useMemo(() => {
    const logins = new Map((users.data ?? []).map((u) => [u.id, u]));
    const held = new Set(people.map((p) => p.profileId));
    return [
      ...people.map((p) => { const u = logins.get(p.profileId ?? ''); return personOption({ id: personKey(p), name: p.name, email: u?.email, code: p.code, context: [p.hasLogin ? u && String(u.role) : noLogin] }, unnamed); }),
      ...(users.data ?? []).filter((u) => !held.has(u.id)).map((u) => personOption({ id: `login:${u.id}`, name: u.full_name, email: u.email, context: [String(u.role)] }, unnamed)),
    ];
  }, [people, users.data, unnamed, noLogin]);

  const exact = parseMoneyInputAtScale(amount, 2);
  const input: LabourRateInput = {
    subjectKind: subjectKind || 'person', workerId: subjectKind === 'person' ? live?.workerId ?? null : null,
    personId: subjectKind === 'person' && !live?.workerId ? live?.profileId ?? null : null, roleKey,
    classId, basis, amount: exact === null ? amount : String(exact), overtimeMultiplier: overtime, dayHours, monthHours, effectiveFrom: from, effectiveTo: to || null,
  };
  const problem = validateRateInput(input);
  const bad = (p: string) => (problem === p ? t(`administration:labourCost.problem.${p}`, 'Check this field.') : undefined);
  // Empty required values keep the primary off. A wrong format or an impossible date keeps it on: the press shows the message and moves focus.
  const missing = !subjectKind || !classId || amount.trim() === '' || !from
    || (subjectKind === 'person' ? !live : !observed || (subjectKind === 'role' && !roleKey));
  const covered = !rate && live && hasUnpriced(live) && live.unpricedFrom && from && from <= live.unpricedFrom && (!to || (live.unpricedTo !== null && to >= live.unpricedTo))
    ? t('covers', 'Covers {{hours}} hours without a rate', { count: Number(live.unpricedHours), hours: text.number(live.unpricedHours) }) : undefined;

  const pickPerson = (key: string) => {
    const next = listed(key);
    setPicked(key); setVersion(next?.version); setClassId(classFor(next));
    if (firstDay(next)) setFrom(firstDay(next));
    setTo(lastDay(next));
  };
  const startOn = (day: string) => {
    setFrom(day); setRefused(null);
    if (!rate && to && to === lastDay(live) && day > to) setTo('');
  };
  const fail = (x: unknown) => {
    const r = parseRefusal(x);
    if (r?.code === 'LCM_RATE_LOCKED' && r.values.first_allowed) {
      setRefused({ until: r.values.priced_until, first: r.values.first_allowed });
      focusFirstInvalid();
      return;
    }
    if (live && (r?.code === 'LCM_RATES_CHANGED' || (x as { code?: string } | null)?.code === '40001')) {
      setVersion(undefined); // the next press goes with the rates that are in the list now
      setErr({ headline: t('changed.title', 'Rate not saved'), detail: t('changed.body', 'Somebody else just changed the rates of this person.'),
        action: <LinkButton type="button" variant="link" className="h-auto p-0 text-primary-text max-sm:min-h-11" onClick={() => onSeeLatest(live)}>{t('changed.see', 'See the newest rate')}</LinkButton> });
      return;
    }
    const known = refusal(x);
    setErr(known.known ? { headline: known.headline, detail: known.detail } : classifyMutationError(x, refusals));
  };

  const title = rate ? t('editRate', 'Edit rate') : fixed ? t('newRate', 'New rate') : t('administration:labourCost.addRate', 'Add rate');
  return <EntityFormModal open={open} title={title} loading={saving}
    submitLabel={shared && subjectKind !== 'person' && subjectKind !== '' ? t('administration:applyLabourChange', 'Apply change') : t('administration:labourCost.saveRate', 'Save rate')}
    submitDisabled={missing} appValidates dirty={amount !== startAmount || from !== (rate?.effectiveFrom ?? firstDay(live))} submitError={err} onClose={onClose}
    onSubmit={(e) => {
      e.preventDefault();
      if (missing) return;
      if (problem || refused) { focusFirstInvalid(); return; }
      setErr(null);
      const done = subjectKind === 'person' ? live && onSavePerson(input, live, version ?? live.version) : observed && onSaveShared(input, observed);
      if (done) done.catch(fail);
    }}>
    <FormGrid>
      {fixed
        ? <div className="col-span-full text-control"><p className="font-medium">{fixed.name}</p><p className="text-muted-foreground">{text.code(fixed)}</p></div>
        : <SelectField label={t('administration:labourCost.appliesTo', 'Applies to')} value={subjectKind} onChange={(v) => setSubjectKind(v as RateSubject)} fullWidth required
          options={[{ value: '', label: t('chooseSubject', 'Choose a person, a class or a role') }, { value: 'person', label: t('administration:labourCost.subjectPerson', 'One person') },
            { value: 'class', label: t('administration:labourCost.subjectClass', 'A labour class (people with no login)') }, { value: 'role', label: t('administration:labourCost.subjectRole', 'A role') }]} />}
      {subjectKind === 'person' && !fixed && <Combobox searchSurface="person-picker" module="administration" label={t('administration:labourCost.person', 'Person')} value={picked || null} onChange={pickPerson} clearable onClear={() => setPicked('')} required
        loadOptions={() => Promise.resolve(personOptions)} statusOverride={users.isError || unlisted.isError ? 'error' : users.data ? undefined : 'loading'} onRetry={() => void (users.isError ? users.refetch() : unlisted.refetch())}
        placeholder={t('administration:labourCost.choosePerson', 'Choose a person')} searchPlaceholder={t('searchPerson', 'Search by name, code or email')} noun={t('administration:labourCost.personNoun', 'person')} />}
      {subjectKind === 'role' && <SelectField label={t('administration:labourCost.role', 'Role')} value={roleKey} onChange={setRoleKey} fullWidth required
        options={[{ value: '', label: t('administration:labourCost.chooseRole', 'Choose a role') }, ...roles.map((r) => ({ value: r, label: text.roleName(r) }))]} />}
      {(subjectKind === 'role' || subjectKind === 'class') && !observed && <div className="col-span-full">{rates.isError
        ? <ListState variant="error" quiet title={t('ratesError', 'Rates could not be loaded')} onRetry={() => void rates.refetch()} /> : <ListState variant="loading" rows={1} />}</div>}
      {subjectKind && <>
        <SelectField label={t('administration:labourCost.basisLabel', 'Rate is')} value={basis} onChange={(v) => setBasis(v as RateBasis)}
          options={BASES.map((b) => ({ value: b, label: text.basis(b) }))} />
        <NumberField id="labour-rate-amount" label={t('administration:labourCost.amount', 'Amount')} value={amount} onChange={setAmount} required localeAware prefix={currency} error={amount !== '' ? bad('amount') : undefined} />
        <div className="grid content-start gap-2">
          <DateField id="labour-rate-from" label={t('startDate', 'Applies from')} required value={from} onChange={startOn} helper={covered}
            error={refused ? t('refusedDate', 'Hours until {{until}} already have a price. Earliest {{first}}.', { until: formatDay(refused.until), first: formatDay(refused.first) }) : undefined} />
          {refused && <Button type="button" variant="outline" size="sm" className="justify-self-start max-sm:min-h-11" onClick={() => startOn(refused.first)}>{t('useDate', 'Use {{day}}', { day: formatDay(refused.first) })}</Button>}
        </div>
        <SelectField label={t('administration:labourCost.class', 'Class')} value={classId} onChange={setClassId} required options={classes.map((c) => ({ value: c.id, label: c.name }))} />
        {!unusual && problem !== 'dates' ? <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 text-control text-muted-foreground">
          <span>{[to ? t('usual.until', 'Until {{day}}', { day: formatDay(to) }) : t('usual.noEnd', 'No end date'), t('usual.overtime', 'Overtime ×{{n}}', { n: text.number(overtime) }),
            t('usual.day', '{{n}} hours a day', { n: text.number(dayHours) }), ...(basis === 'monthly' ? [t('usual.month', '{{n}} hours a month', { n: text.number(monthHours) })] : [])].join(' · ')}</span>
          <LinkButton type="button" variant="link" className="h-auto p-0 text-primary-text max-sm:min-h-11" onClick={() => setUnusual(true)}>{t('usual.change', 'Change')}</LinkButton>
        </div> : <>
          <DateField label={t('administration:labourCost.to', 'To (optional)')} value={to} min={from || undefined} onChange={setTo} error={bad('dates')} />
          <TextField id="labour-rate-overtime" label={t('administration:labourCost.overtime', 'Overtime multiplier')} value={overtime} onChange={setOvertime} inputMode="decimal" error={bad('multiplier')} autoComplete="off" />
          <TextField id="labour-rate-day" label={t('administration:labourCost.dayHours', 'Hours in a working day')} value={dayHours} onChange={setDayHours} inputMode="decimal" error={bad('dayHours')} autoComplete="off" />
          {basis === 'monthly' && <TextField id="labour-rate-month" label={t('administration:labourCost.monthHours', 'Hours in a month')} value={monthHours} onChange={setMonthHours} inputMode="decimal" error={bad('monthHours')} autoComplete="off" />}
        </>}
      </>}
    </FormGrid>
  </EntityFormModal>;
};
