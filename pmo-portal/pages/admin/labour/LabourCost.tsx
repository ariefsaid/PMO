import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { Button } from '@/src/components/blocks/ActionButton';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { Tabs } from '@/src/components/blocks/Tabs';
import { useToast } from '@/src/components/blocks/Toast';
import { Button as LinkButton } from '@/src/components/shadcn/button';
import { ListPage } from '@/src/components/templates/ListPage';
import { RecordSectionPicker } from '@/src/components/templates/RecordSectionPicker';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { useLabourClassAssignments, useLabourClasses, useLabourCostEnabled, useLabourCostMutations, useLabourRatePeople, useLabourRates } from '@/src/hooks/useLabourCost';
import { countLabourMoneyOffAddress, readCountLabourView, useLabourCountState } from '@/src/hooks/useLabourInProjectCost';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { LabourPersonRate, LabourRatePerson } from '@/src/lib/db/labourCost';
import { formatDay } from '@/src/lib/format';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import LabourClassAssignments from '../LabourClassAssignments';
import { rateSubject, sameIntervals, useLabourDrafts } from '../useLabourDrafts';
import { ClassRates } from './ClassRates';
import CountLabourEffect from './CountLabourEffect';
import CountLabourSetting from './CountLabourSetting';
import { LabourClasses } from './LabourClasses';
import { inOrder, isPeopleView, usePeopleRates } from './PeopleRates';
import { PersonRates } from './PersonRates';
import { RateForm } from './RateForm';
import { useRateImport } from './RateImportButton';
import { hasUnpriced, keyOf, personKey, useRateText } from './rateText';

/**
 * Administration › Labour cost. Finance keeps one cost rate per person, with or without a login. The rates of a class or a
 * role, the classes and the switch stand on the other tabs. Admin and Finance change them, an Executive reads them.
 * RLS and the database functions are the authority (ADR-0016); `can()` only hides what would be refused.
 * The rate of one person is saved at once. Every other change waits for "Save changes", on whichever tab it was made.
 */
type Tab = 'people' | 'rates' | 'classes' | 'settings';
const ID = 'labour-cost';
const FILTERS = ['tab', 'view', 'q', 'class', 'page', 'person'] as const;

export default function LabourCost() {
  const { t } = useTranslation('labourCost');
  const may = usePermission();
  const canView = may('view', 'labourCost');
  const canManage = may('manage', 'labourCost');
  const { toast } = useToast();
  const phone = useIsNarrow();
  const url = useUrlFilters(FILTERS);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const enabledQ = useLabourCostEnabled(canView);
  const enabled = enabledQ.data === true;
  const asked = (['rates', 'classes', 'settings'] as const).find((x) => x === url.values.tab) ?? 'people';
  const tab: Tab = enabledQ.data === false ? 'settings' : asked;
  const countQ = useLabourCountState(canView && tab === 'settings');
  const [rateForm, setRateForm] = useState<{ person?: LabourRatePerson; rate?: LabourPersonRate } | null>(null);
  // The newest rate is on screen and the form waits behind it with its fields.
  const [looking, setLooking] = useState(false);
  const [classFor, setClassFor] = useState<string | null>(null);

  // First content: the people, the switch and the classes. A tab reads its own list when it opens first, then keeps it: a staged change compares with it.
  const [opened, setOpened] = useState({ rates: false, classes: false });
  const wants = { rates: opened.rates || tab === 'rates' || Boolean(rateForm && !rateForm.person), classes: opened.classes || tab === 'classes' };
  if (wants.rates !== opened.rates || wants.classes !== opened.classes) setOpened(wants);
  const peopleQ = useLabourRatePeople(canView && enabled);
  const classesQ = useLabourClasses(canView && enabled);
  const ratesQ = useLabourRates(canView && enabled && wants.rates);
  const assignmentsQ = useLabourClassAssignments(canView && enabled && wants.classes);
  const m = useLabourCostMutations();
  const currency = useOrgCurrencyState();

  const refusals = {
    '42501': t('administration:labourCost.adminOnly', 'Only an Admin or Finance can change labour cost settings.'),
    '23514': t('administration:labourCost.locked', 'This would change hours already priced on approved timesheets. Start the new rate after the last priced day.'),
    '23505': t('administration:labourCost.duplicate', 'A rate for this person, role or class already starts on that date.'),
  };
  const fail = (e: unknown) => { const c = classifyMutationError(e, refusals); toast(c.headline, c.detail, 'warning'); };
  const classes = classesQ.data ?? [];
  const live = classes.filter((c) => !c.archivedAt);
  const text = useRateText(classes, currency.isResolved ? currency.currency : '');
  const source = { enabled, classes, rates: ratesQ.data ?? [], assignments: assignmentsQ.data ?? [] };
  const reads = enabled ? [enabledQ, classesQ, ...(wants.rates ? [ratesQ] : []), ...(wants.classes ? [assignmentsQ] : [])] : [enabledQ];
  const draft = useLabourDrafts(source, canView && canManage && reads.every((q) => !q.isError && q.data !== undefined),
    reads.some((q) => q.isFetching), refusals, async () => {
      const options = { throwOnError: true };
      const freshEnabled = await enabledQ.refetch(options);
      if (freshEnabled.data !== enabled) throw new Error('Labour costing changed');
      if (!enabled) return source;
      const [c, r, a] = await Promise.all([classesQ.refetch(options), wants.rates ? ratesQ.refetch(options) : { data: [] }, wants.classes ? assignmentsQ.refetch(options) : { data: [] }]);
      if (!c.data || !r.data || !a.data) throw new Error('Labour settings unavailable');
      return { enabled, classes: c.data, rates: r.data, assignments: a.data };
    });
  const { shared, saving, stage, drafts } = draft;
  const switchDraft = drafts.has('enabled');
  const blocked = (key: string) => saving || switchDraft || drafts.has(key);

  const open = (p: LabourRatePerson) => url.setFilters({ person: personKey(p) });
  const { importButton, importWindow } = useRateImport();
  const addRate = { label: t('administration:labourCost.addRate', 'Add rate'), onClick: () => setRateForm({}), create: true };
  const view = isPeopleView(url.values.view) ? url.values.view : 'all';
  const { list, table } = usePeopleRates({
    query: peopleQ, classes, text, canManage, view, search: url.values.q, classId: url.values.class,
    onFilter: (next) => url.setFilters({ ...next, page: '' }, { replace: true }), onOpen: open, onSetRate: (person) => setRateForm({ person }),
    emptyAction: canManage && live.length > 0 ? addRate : undefined,
  });

  // After a rate is saved from the list, the next "Set rate" takes focus, so Finance can go on by keyboard.
  const nextKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (rateForm || !nextKey.current) return;
    const key = nextKey.current;
    nextKey.current = null;
    // After the form gives focus back: its opener has left the list.
    const timer = window.setTimeout(() => document.querySelector<HTMLElement>(`[data-set-rate="${CSS.escape(key)}"]`)?.focus(), 50);
    return () => window.clearTimeout(timer);
  }, [rateForm]);

  if (!canView) return null;
  if (readCountLabourView(params)) return <CountLabourEffect canManage={canManage} />;
  const title = t('title', 'Labour cost');
  const canAdd = enabled && live.length > 0;
  const ready = enabledQ.data !== undefined && !enabledQ.isError;
  const waiting = peopleQ.data && !peopleQ.isError ? peopleQ.data : undefined;
  const unpriced = waiting && waiting.unpricedPeople > 0;
  const items: { value: Tab; label: string }[] = [
    ...(enabledQ.data !== false ? [{ value: 'people' as const, label: t('tabs.people', "People's rates") }, { value: 'rates' as const, label: t('tabs.classRates', 'Class and role rates') }, { value: 'classes' as const, label: t('tabs.classes', 'Classes') }] : []),
    { value: 'settings', label: t('tabs.settings', 'Settings') },
  ];
  // A list that another tab shows failed. Without it no change can be saved, so the way out stands on every tab.
  const elsewhere = [...(tab !== 'classes' ? [classesQ, assignmentsQ] : []), ...(tab !== 'rates' ? [ratesQ] : [])].filter((q) => enabled && q.isError);
  const show = (next: Tab) => url.setFilters({ tab: next === 'people' ? '' : next, page: '' });

  return <div data-testid="labour-cost-settings">
    {importWindow}
    <ListPage title={title} {...(ready && tab === 'people' ? list : {})}
      headerSubtitle={<>
        {unpriced && <LinkButton variant="link" className="h-auto shrink justify-start p-0 text-left whitespace-normal text-primary-text max-sm:min-h-11" onClick={() => url.setFilters({ tab: '', view: 'unpriced', q: '', class: '', page: '' })}>
          {t('finding', '{{people}} people have {{hours}} hours without a rate', { count: waiting.unpricedPeople, people: waiting.unpricedPeople, hours: text.number(waiting.unpricedHours) })}</LinkButton>}
        {!canManage && <SettingsReadOnlyNotice>{t('readOnly', 'Only Admin or Finance can change rates.')}</SettingsReadOnlyNotice>}
      </>}
      headerActionBesideOnPhone={false}
      besidePrimaryAction={enabledQ.data !== false && importButton}
      primaryAction={enabledQ.data !== false && <CanWrite entity="labourCost" action="manage">
        <Button variant="primary" disabled={!canAdd || saving || switchDraft} onClick={addRate.onClick}><Icon name="plus" />{addRate.label}</Button>
      </CanWrite>}
      sectionNavigation={phone && items.length > 1
        ? <RecordSectionPicker items={items} value={tab} onChange={show} title={title} id={tabId(ID, tab)} className="mb-3" position={(index, total) => t('tabs.position', '{{index}} of {{total}}', { index, total })} />
        : <Tabs kind="section" items={items} value={tab} onChange={show} ariaLabel={title} idBase={ID} />}>
      <div role="tabpanel" id={tabPanelId(ID, tab)} aria-labelledby={tabId(ID, tab)}>
        {canManage && drafts.size > 0 && <ul className="mb-4 space-y-2 p-4 text-control">
          {draft.overlap && <li role="alert">{t('administration:labourIntervalOverlap', 'These changes overlap. Undo one change, save the other, then reopen and enter it again.')}</li>}
          {draft.conflict && <li role="alert">{t('administration:labourConflict', 'Undo the archive or the new rate or assignment for that class.')}</li>}
          {draft.pending.map(([key, change]) => <li key={key} className="flex flex-wrap items-center gap-2">
            <span>{change.label}</span>
            <SettingsChangedMark changed={shared} />
            {!change.current(source)
              ? <span role="alert">{t('administration:listChange.stale', 'This row changed. Undo your edit and check the latest value.')}</span>
              : change.error && <span role="alert">{change.error}</span>}
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => draft.remove(key)}>{t('administration:listChange.undo', 'Undo')}</Button>
          </li>)}
        </ul>}
        {elsewhere.length > 0 && <ListState variant="error" title={t('administration:labourCost.loadError', 'Labour cost settings could not be loaded.')} retryLabel={t('administration:admin.retry', 'Retry')} onRetry={() => elsewhere.forEach((q) => void q.refetch())} />}
        {enabledQ.isError ? <ListState variant="error" title={t('administration:labourCost.loadError', 'Labour cost settings could not be loaded.')} retryLabel={t('administration:admin.retry', 'Retry')} onRetry={() => void enabledQ.refetch()} />
          : !ready ? <ListState variant="loading" shape="table" rows={8} columns={4} />
          : tab === 'people' ? table
          : tab === 'rates' ? <ClassRates query={ratesQ} canManage={canManage} draft={draft} blocked={blocked} text={text} fail={fail} emptyAction={canManage && canAdd ? addRate : undefined} />
          : tab === 'classes' ? <div className="space-y-6">
            <LabourClasses query={classesQ} canManage={canManage} draft={draft} blocked={blocked} refusals={refusals} fail={fail} />
            <LabourClassAssignments classes={classes} canManage={canManage} draft={draft} query={assignmentsQ} startFor={classFor} onStarted={() => setClassFor(null)} />
          </div>
          : <SettingsSection title={t('tabs.settings', 'Settings')} description={t('administration:labourCost.intro', 'Turn approved timesheet hours into cost in money on each work order, at a cost rate you set for a person or a role. This is cost only, not pay.')}>
            <SettingRow label={t('administration:labourCost.switchRow', 'Labour cost in money')}>
              <StatusPill variant={enabled ? 'won' : 'neutral'}>{enabled ? t('on', 'On') : t('off', 'Off')}</StatusPill>
              <div className="flex flex-col items-start gap-1"><Checkbox checked={canManage ? drafts.get('enabled')?.nextEnabled ?? enabled : enabled} disabled={!canManage || saving || m.setEnabled.isPending || drafts.size > Number(switchDraft)}
                label={t('administration:labourCost.switch', 'Cost approved hours in money')}
                onChange={(v) => {
                  // Labour that counts in project cost stops in the same save, so its effect comes first.
                  if (!v && countQ.data?.state === 'counted') { navigate(countLabourMoneyOffAddress(params)); return; }
                  // The page opened here because labour cost is off. Name the tab, so turning it on does not move the page to the people.
                  url.setFilters({ tab: 'settings' }, { replace: true });
                  if (!shared) m.setEnabled.mutate(v, { onError: fail });
                  else if (switchDraft) draft.remove('enabled');
                  else stage('enabled', { nextEnabled: v, label: t('administration:labourCost.switchRow', 'Labour cost in money'),
                    current: (state) => state.enabled === enabled, write: () => m.applyIfCurrent.mutateAsync({ kind: 'switch', before: enabled, enabled: v }) });
                }}>{t('administration:labourCost.switch', 'Cost approved hours in money')}</Checkbox><SettingsChangedMark changed={shared && switchDraft} /></div>
            </SettingRow>
            <CountLabourSetting canManage={canManage} />
          </SettingsSection>}
      </div>
    </ListPage>

    {enabled && url.values.person && <PersonRates key={url.values.person} personKey={keyOf(url.values.person)} canManage={canManage && live.length > 0} text={text} refusals={refusals}
      nestedOpen={Boolean(rateForm) && !looking}
      onClose={() => { url.setFilters({ person: '' }); setLooking(false); }}
      onNewRate={(person) => { if (looking) setLooking(false); else setRateForm({ person }); }} onEdit={(person, rate) => { setLooking(false); setRateForm({ person, rate }); }}
      onChangeClass={(person) => { setClassFor(person.workerId); url.setFilters({ person: '', tab: 'classes', page: '' }); }} />}

    {/* Its key differs from the panel's: two parts beside each other with one key are drawn twice. */}
    {rateForm && <RateForm key={`rate:${rateForm.rate?.id ?? (rateForm.person ? personKey(rateForm.person) : 'new')}`} open={!looking} person={rateForm.person} rate={rateForm.rate} people={peopleQ.data?.people ?? []} classes={live} rates={ratesQ} text={text}
      currency={currency.isResolved ? currency.currency : undefined} shared={shared} refusals={refusals} saving={m.savePersonRate.isPending || m.saveRate.isPending}
      onClose={() => setRateForm(null)} onSeeLatest={(person) => { setLooking(true); open(person); }}
      onSavePerson={async (input, person, version) => {
        if (!canManage) return;
        const waitingNow = inOrder(peopleQ.data?.people ?? []).filter(hasUnpriced).map(personKey);
        await m.savePersonRate.mutateAsync({ input, version, rateId: rateForm.rate?.id });
        toast(t('administration:labourCost.rateSaved', 'Rate saved'), person.name, 'success');
        const at = waitingNow.indexOf(personKey(person));
        if (!url.values.person) nextKey.current = (at < 0 ? null : waitingNow[at + 1] ?? waitingNow.find((_, i) => i !== at)) ?? null;
        setRateForm(null);
      }}
      onSaveShared={async (input, observed) => {
        if (!canManage || saving) return;
        if (shared) stage(`new-rate:${rateSubject(input)}:${input.effectiveFrom}`, {
          interval: { kind: 'rate', subject: rateSubject(input), from: input.effectiveFrom, to: input.effectiveTo ?? null },
          requiresClass: input.classId,
          label: [addRate.label, text.roleName(input.roleKey ?? null), text.className(input.classId), formatDay(input.effectiveFrom), text.money(input.amount)].filter(Boolean).join(' · '),
          current: (state) => state.enabled && state.classes.some((c) => c.id === input.classId && !c.archivedAt) &&
            sameIntervals(observed, state.rates, input, (row) => row.subjectKind === input.subjectKind && (input.subjectKind === 'role' ? row.roleKey === input.roleKey : row.classId === input.classId)),
          write: () => m.applyInterval.mutateAsync({ kind: 'rate', action: 'save', input, observed }),
        });
        else {
          await m.saveRate.mutateAsync(input);
          toast(t('administration:labourCost.rateSaved', 'Rate saved'), undefined, 'success');
        }
        setRateForm(null);
      }} />}
  </div>;
}
