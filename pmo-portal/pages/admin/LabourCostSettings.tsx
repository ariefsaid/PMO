import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { Table } from '@/src/components/shadcn/table';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { Combobox, DateField, SelectField, TextField, personOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { usePermission } from '@/src/auth/usePermission';
import { useUsers } from '@/src/hooks/useUsers';
import { rateSubject, sameIntervals, useLabourDrafts } from './useLabourDrafts';
import { useLabourClassAssignments, useLabourClasses, useLabourCostEnabled, useLabourCostMutations, useLabourRates } from '@/src/hooks/useLabourCost';
import { validateRateInput, type LabourClass, type LabourRate, type LabourRateInput, type RateBasis, type RateSubject } from '@/src/lib/db/labourCost';
import { formatExactMoney } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import LabourClassAssignments from './LabourClassAssignments';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

/**
 * Administration › Labour cost (#2670, spec docs/specs/labour-cost-money.spec.md). Admin and Finance switch labour
 * cost in money on, keep the labour classes and the cost rates (per person or per role). OFF by default. The
 * migration-1250 RPCs and RLS are the authority (ADR-0016); `can()` only hides what would be refused. Cost words only.
 * Role choices come from the roles the organisation's people actually hold, never a list written in code.
 */
const BASES: RateBasis[] = ['hourly', 'daily', 'monthly'];

type ClassForm = { mode: 'add' } | { mode: 'rename'; row: LabourClass };

export default function LabourCostSettings({ showReadOnlyNotice = true }: { showReadOnlyNotice?: boolean }) {
  const { t } = useTranslation('administration');
  const may = usePermission();
  const canView = may('view', 'labourCost');
  const canManage = may('manage', 'labourCost');
  const { toast } = useToast();
  const enabledQ = useLabourCostEnabled(canView);
  const enabled = enabledQ.data === true;
  const classesQ = useLabourClasses(canView && enabled);
  const ratesQ = useLabourRates(canView && enabled);
  const m = useLabourCostMutations();
  const [classForm, setClassForm] = useState<ClassForm | null>(null);
  const [rateForm, setRateForm] = useState<LabourRate[] | null>(null);
  const [observed, setObserved] = useState<LabourRate[]>([]);
  const [endFor, setEndFor] = useState<LabourRate | null>(null);
  const [archiveFor, setArchiveFor] = useState<LabourRate | null>(null);
  const [endDate, setEndDate] = useState('');
  const assignmentsQ = useLabourClassAssignments(canView && enabled);

  const refusals = {
    '42501': t('labourCost.adminOnly', 'Only an Admin or Finance can change labour cost settings.'),
    '23514': t('labourCost.locked', 'This would change hours already priced on approved timesheets. Start the new rate after the last priced day.'),
    '23505': t('labourCost.duplicate', 'A rate for this person, role or class already starts on that date.'),
  };
  const fail = (e: unknown) => { const c = classifyMutationError(e, refusals); toast(c.headline, c.detail, 'warning'); };
  const classes = classesQ.data ?? [];
  const className = (id: string) => classes.find((c) => c.id === id)?.name ?? '';
  const money = (v: string) => formatExactMoney(v, '', getNumberLocale()) ?? v;
  const rates = ratesQ.data ?? [];
  const source = { enabled, classes, rates, assignments: assignmentsQ.data ?? [] };
  const reads = enabled ? [enabledQ, classesQ, ratesQ, assignmentsQ] : [enabledQ];
  const draft = useLabourDrafts(source, canView && canManage && reads.every(q => !q.isError && q.data !== undefined),
    reads.some(q => q.isFetching), refusals, async () => {
      const options = { throwOnError: true };
      const freshEnabled = await enabledQ.refetch(options);
      if (freshEnabled.data !== enabled) throw new Error('Labour costing changed');
      if (!enabled) return source;
      const [c, r, a] = await Promise.all([classesQ.refetch(options), ratesQ.refetch(options), assignmentsQ.refetch(options)]);
      if (!c.data || !r.data || !a.data) throw new Error('Labour settings unavailable');
      return { enabled, classes: c.data, rates: r.data, assignments: a.data };
    });
  const { shared, saving, stage, drafts } = draft;
  const switchDraft = drafts.has('enabled');
  const blocked = (key: string) => saving || switchDraft || drafts.has(key);
  if (!canView) return null;
  const title = t('labourCost.title', 'Labour cost');

  const loadError = (refetch: () => unknown) => <ListState variant="error" title={t('labourCost.loadError', 'Labour cost settings could not be loaded.')} retryLabel={t('admin.retry', 'Retry')} onRetry={() => void refetch()} />;

  return <div className="max-w-3xl space-y-6" data-testid="labour-cost-settings">
    <SettingsSection title={title} description={t('labourCost.intro', 'Turn approved timesheet hours into cost in money on each work order, at a cost rate you set for a person or a role. This is cost only, not pay.')}
      notice={<>
        {enabledQ.isError && loadError(enabledQ.refetch)}
        {!enabledQ.isError && enabledQ.data === undefined && <ListState variant="loading" rows={2} />}
        {!canManage && showReadOnlyNotice && <p className="text-muted-foreground">{t('labourCost.adminOnly', 'Only an Admin or Finance can change labour cost settings.')}</p>}
      </>}>
      {!enabledQ.isError && enabledQ.data !== undefined && <SettingRow label={t('labourCost.switchRow', 'Labour cost in money')}>
        <div className="flex flex-col items-start gap-1"><Checkbox checked={canManage ? drafts.get('enabled')?.nextEnabled ?? enabled : enabled} disabled={!canManage || saving || m.setEnabled.isPending || drafts.size > Number(switchDraft)}
          label={t('labourCost.switch', 'Cost approved hours in money')}
          onChange={(v) => {
            if (!shared) m.setEnabled.mutate(v, { onError: fail });
            else if (switchDraft) draft.remove('enabled');
            else stage('enabled', { nextEnabled: v, label: t('labourCost.switchRow', 'Labour cost in money'),
              current: state => state.enabled === enabled, write: () => m.applyIfCurrent.mutateAsync({ kind: 'switch', before: enabled, enabled: v }) });
          }}>{t('labourCost.switch', 'Cost approved hours in money')}</Checkbox><SettingsChangedMark changed={shared && switchDraft} /></div>
      </SettingRow>}
    </SettingsSection>

    {canManage && drafts.size > 0 && <ul className="space-y-2 text-control">
      {draft.overlap && <li role="alert">{t('labourIntervalOverlap', 'These changes overlap. Undo one change, save the other, then reopen and enter it again.')}</li>}
      {draft.conflict && <li role="alert">{t('labourConflict', 'Undo the archive or the new rate or assignment for that class.')}</li>}
      {draft.pending.map(([key, change]) => <li key={key} className="flex flex-wrap items-center gap-2">
        <span>{change.label}</span>
        <SettingsChangedMark changed={shared} />
        {!change.current(source)
          ? <span role="alert">{t('listChange.stale', 'This row changed. Undo your edit and check the latest value.')}</span>
          : change.error && <span role="alert">{change.error}</span>}
        <Button variant="ghost" size="sm" disabled={saving} onClick={() => draft.remove(key)}>{t('listChange.undo', 'Undo')}</Button>
      </li>)}
    </ul>}

    {enabled && <>
      <SettingsSection title={t('labourCost.classes', 'Labour classes')}
        notice={<>
          {classesQ.isError && loadError(classesQ.refetch)}
          {!classesQ.isError && !classesQ.data && <ListState variant="loading" rows={2} />}
        </>}>
        {!classesQ.isError && classesQ.data && <>
          <ul className="divide-y divide-border px-4 text-control" data-testid="labour-classes">{classes.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 py-2">
              <span className={c.archivedAt ? 'text-muted-foreground' : 'font-medium'}>{c.name}{c.archivedAt ? ` (${t('labourCost.archived', 'archived')})` : ''}</span>
              {canManage && <span className="flex gap-1.5">
                <Button variant="ghost" size="sm" disabled={blocked('class:' + c.id)} aria-label={t('labourCost.renameLabel', 'Rename {{name}}', { name: c.name })} onClick={() => setClassForm({ mode: 'rename', row: c })}>{t('labourCost.rename', 'Rename')}</Button>
                <Button variant="ghost" size="sm" aria-label={t('labourCost.archiveClassLabel', '{{action}} {{name}}', { action: c.archivedAt ? t('labourCost.restore', 'Restore') : t('labourCost.archive', 'Archive'), name: c.name })}
                  disabled={blocked('class:' + c.id)} onClick={() => {
                    const input = { id: c.id, archived: !c.archivedAt };
                    if (!shared) m.archiveClass.mutate(input, { onError: fail });
                    else stage('class:' + c.id, {
                      archivesClass: input.archived ? c.id : undefined,
                      label: t('labourCost.archiveClassLabel', '{{action}} {{name}}', { action: c.archivedAt ? t('labourCost.restore', 'Restore') : t('labourCost.archive', 'Archive'), name: c.name }),
                      current: state => state.enabled && state.classes.some(row => row.id === c.id && row.name === c.name && row.archivedAt === c.archivedAt),
                      write: () => m.applyIfCurrent.mutateAsync({ kind: 'archive', before: c, archived: input.archived }),
                    });
                  }}>{c.archivedAt ? t('labourCost.restore', 'Restore') : t('labourCost.archive', 'Archive')}</Button>
              </span>}
            </li>))}</ul>
          {canManage && <SettingRow label={t('labourCost.addClass', 'Add class')}>
            <Button variant="outline" size="sm" disabled={blocked('new-class')} onClick={() => setClassForm({ mode: 'add' })}>{t('labourCost.addClass', 'Add class')}</Button>
          </SettingRow>}
        </>}
      </SettingsSection>

      <SettingsSection title={t('labourCost.rates', 'Cost rates')}
        notice={<>
          {ratesQ.isError && loadError(ratesQ.refetch)}
          {!ratesQ.isError && !ratesQ.data && <ListState variant="loading" rows={2} />}
          {!ratesQ.isError && ratesQ.data && rates.length === 0 && <p className="text-muted-foreground">{t('labourCost.noRates', 'No rates yet. Hours with no rate stay as hours, with no money.')}</p>}
        </>}>
        {!ratesQ.isError && ratesQ.data && <>
          {rates.length > 0 && <div className="overflow-x-auto px-4"><Table containerClassName="contents" className="w-full text-control" data-testid="labour-rates">
            <thead><tr className="text-left text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-normal">{t('labourCost.appliesTo', 'Applies to')}</th>
              <th scope="col" className="py-2 pr-4 font-normal">{t('labourCost.class', 'Class')}</th>
              <th scope="col" className="py-2 pr-4 text-right font-normal">{t('labourCost.rate', 'Rate')}</th>
              <th scope="col" className="py-2 pr-4 font-normal">{t('labourCost.period', 'From – to')}</th>
              {canManage && <th scope="col" className="py-2 font-normal"><span className="sr-only">{t('labourCost.actions', 'Actions')}</span></th>}
            </tr></thead>
            <tbody>{rates.map((r) => (
              <tr key={r.id} className="border-t border-border align-top">
                <td className="py-2 pr-4 font-medium">{r.subjectKind === 'person' ? (r.personName ?? '') : r.subjectKind === 'class' ? t('labourCost.subjectClassCell', 'People with no login in this class') : r.roleKey}</td>
                <td className="py-2 pr-4">{className(r.classId)}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{money(r.amount)} {t(`labourCost.basis.${r.basis}`, r.basis)}
                  {Number(r.overtimeMultiplier) > 1 && <div className="text-muted-foreground">{t('labourCost.overtimeShort', 'Overtime ×{{n}}', { n: Number(r.overtimeMultiplier) })}</div>}</td>
                <td className="py-2 pr-4 tabular-nums">{r.effectiveFrom} – {r.effectiveTo ?? t('labourCost.open', 'open')}</td>
                {canManage && <td className="py-2 text-right"><span className="flex justify-end gap-1.5">
                  <Button variant="ghost" size="sm" disabled={blocked('rate:' + r.id)} onClick={() => { setObserved(rates); setEndFor(r); setEndDate(''); }}>{t('labourCost.end', 'End')}</Button>
                  <Button variant="ghost" size="sm" disabled={blocked('rate:' + r.id)} onClick={() => { setObserved(rates); setArchiveFor(r); }}>{t('labourCost.archive', 'Archive')}</Button>
                </span></td>}
              </tr>))}</tbody>
          </Table></div>}
          {canManage && classes.some((c) => !c.archivedAt) && <SettingRow label={t('labourCost.addRate', 'Add rate')}>
            <Button variant="outline" size="sm" disabled={blocked('new-rate')} onClick={() => setRateForm(rates)}>{t('labourCost.addRate', 'Add rate')}</Button>
          </SettingRow>}
        </>}
      </SettingsSection>

      <LabourClassAssignments classes={classes} canManage={canManage} draft={draft} query={assignmentsQ} />
    </>}

    {classForm && <ClassFormModal shared={shared} target={classForm} refusals={refusals} onClose={() => setClassForm(null)}
      onSave={async (code, name) => {
        if (!canManage || saving) return;
        if (shared) {
          if (classForm.mode === 'add') stage('new-class', {
            label: t('listChange.add', 'Add') + ' · ' + name,
            current: state => state.enabled && !state.classes.some(c => c.code === code),
            write: () => m.applyIfCurrent.mutateAsync({ kind: 'create', code, name }),
          });
          else {
            const before = classForm.row;
            if (name !== before.name) stage('class:' + before.id, {
              label: t('listChange.rename', 'Rename {{name}} to', { name: before.name }) + ' ' + name,
              current: state => state.enabled && state.classes.some(c => c.id === before.id && c.name === before.name && c.archivedAt === before.archivedAt),
              write: () => m.applyIfCurrent.mutateAsync({ kind: 'rename', before, name }),
            });
          }
          setClassForm(null);
          return;
        }
        if (classForm.mode === 'add') await m.addClass.mutateAsync({ code, name });
        else await m.renameClass.mutateAsync({ id: classForm.row.id, name });
        toast(t('labourCost.classSaved', 'Class saved'), name, 'success');
        setClassForm(null);
      }} />}
    {rateForm && <RateFormModal shared={shared} classes={classes.filter((c) => !c.archivedAt)} refusals={refusals} onClose={() => setRateForm(null)}
      onSave={async (input) => {
        if (!canManage || saving) return;
        if (shared) stage('new-rate', {
          interval: { kind: 'rate', subject: rateSubject(input), from: input.effectiveFrom, to: input.effectiveTo ?? null },
          requiresClass: input.classId,
          label: [t('labourCost.addRate', 'Add rate'), className(input.classId), input.effectiveFrom, money(input.amount)].join(' · '),
          current: state => state.enabled && state.classes.some(c => c.id === input.classId && !c.archivedAt) &&
            sameIntervals(rateForm, state.rates, input, row => row.subjectKind === input.subjectKind &&
              (input.subjectKind === 'person' ? row.personId === input.personId :
                input.subjectKind === 'role' ? row.roleKey === input.roleKey : row.classId === input.classId)),
          write: () => m.applyInterval.mutateAsync({ kind: 'rate', action: 'save', input, observed: rateForm }),
        });
        else {
          await m.saveRate.mutateAsync(input);
          toast(t('labourCost.rateSaved', 'Rate saved'), undefined, 'success');
        }
        setRateForm(null);
      }} />}
    <EntityFormModal open={Boolean(endFor)} title={t('labourCost.endTitle', 'End this rate')} submitLabel={t('labourCost.end', 'End')}
      submitDisabled={!endDate || m.endRate.isPending} appValidates loading={m.endRate.isPending} dirty={false} submitError={null}
      onClose={() => setEndFor(null)}
      onSubmit={(e) => { e.preventDefault(); if (!endFor || !endDate || !canManage || saving) return;
        if (endDate < endFor.effectiveFrom) { focusFirstInvalid(); return; } // the date field says so; nothing is sent
        if (shared) {
          stage('rate:' + endFor.id, {
            interval: { kind: 'rate', subject: rateSubject(endFor), from: endFor.effectiveFrom, to: endFor.effectiveTo && endDate > endFor.effectiveTo ? endDate : endFor.effectiveTo },
            label: [t('labourCost.end', 'End'), className(endFor.classId), endDate].join(' · '),
            current: state => state.enabled && state.rates.some(r => JSON.stringify(r) === JSON.stringify(endFor)),
            write: () => m.applyInterval.mutateAsync({ kind: 'rate', action: 'end', row: endFor, endDate, observed }),
          });
          setEndFor(null);
          return;
        }
        m.endRate.mutate({ id: endFor.id, endDate }, { onSuccess: () => setEndFor(null), onError: fail }); }}>
      <DateField label={t('labourCost.lastDay', 'Last day of this rate')} required value={endDate} min={endFor?.effectiveFrom} onChange={setEndDate} fullWidth />
    </EntityFormModal>
    <ConfirmDialog open={Boolean(archiveFor)} tone="default" title={t('labourCost.archiveTitle', 'Archive this rate?')}
      description={t('labourCost.archiveDescription', 'It stops applying. A rate that already priced approved hours cannot be archived: end it instead.')}
      confirmLabel={t('labourCost.archiveRate', 'Archive rate')} loading={m.archiveRate.isPending}
      onConfirm={() => {
        if (!archiveFor || !canManage || saving) return;
        if (!shared) return m.archiveRate.mutate(archiveFor.id, { onSuccess: () => setArchiveFor(null), onError: (e) => { setArchiveFor(null); fail(e); } });
        stage('rate:' + archiveFor.id, {
          interval: { kind: 'rate', subject: rateSubject(archiveFor), from: archiveFor.effectiveFrom, to: archiveFor.effectiveTo },
          label: [t('labourCost.archiveRate', 'Archive rate'), className(archiveFor.classId), archiveFor.effectiveFrom].join(' · '),
          current: state => state.enabled && state.rates.some(r => JSON.stringify(r) === JSON.stringify(archiveFor)),
          write: () => m.applyInterval.mutateAsync({ kind: 'rate', action: 'archive', row: archiveFor, observed }),
        });
        setArchiveFor(null);
      }}
      onCancel={() => setArchiveFor(null)} />
  </div>;
}

const ClassFormModal: React.FC<{ shared: boolean; target: ClassForm; refusals: Record<string, string>; onClose: () => void; onSave: (code: string, name: string) => Promise<void> }> = ({ shared, target, refusals, onClose, onSave }) => {
  const { t } = useTranslation('administration');
  const [name, setName] = useState(target.mode === 'rename' ? target.row.name : '');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<SubmitError | null>(null);
  const codeOk = target.mode === 'rename' || /^[a-z0-9_]{1,40}$/.test(code.trim());
  // A wrong code format shows at the field; only a missing value disables the primary.
  const missing = !name.trim() || (target.mode === 'add' && !code.trim());
  const codeError = target.mode === 'add' && code.trim() !== '' && !codeOk ? t('labourCost.classCodeInvalid', 'Use lower case letters, digits and _, up to 40 characters.') : undefined;
  const invalid = missing || name.trim().length > 60 || !codeOk;
  return <EntityFormModal open title={target.mode === 'add' ? t('labourCost.addClass', 'Add class') : t('labourCost.renameTitle', 'Rename class')}
    submitLabel={shared ? t('applyLabourChange', 'Apply change') : t('labourCost.save', 'Save')} submitDisabled={missing} dirty={name !== ''} submitError={err} onClose={onClose}
    onSubmit={(e) => { e.preventDefault(); if (missing) return; if (invalid) { focusFirstInvalid(); return; } setErr(null); onSave(code.trim(), name.trim()).catch((x: unknown) => setErr(classifyMutationError(x, refusals))); }}>
    <FormGrid>
      {target.mode === 'add' && <TextField id="labour-class-code" label={t('labourCost.classCode', 'Code (lower case letters, digits, _)')} value={code} onChange={setCode} required error={codeError} autoComplete="off" />}
      <TextField id="labour-class-name" label={t('labourCost.className', 'Name')} value={name} onChange={setName} required maxLength={60} autoComplete="off" />
    </FormGrid>
  </EntityFormModal>;
};

const RateFormModal: React.FC<{ shared: boolean; classes: LabourClass[]; refusals: Record<string, string>; onClose: () => void; onSave: (i: LabourRateInput) => Promise<void> }> = ({ shared, classes, refusals, onClose, onSave }) => {
  const { t } = useTranslation('administration');
  const users = useUsers();
  const [subjectKind, setSubjectKind] = useState<RateSubject>('role');
  const [personId, setPersonId] = useState('');
  const [roleKey, setRoleKey] = useState('');
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [basis, setBasis] = useState<RateBasis>('hourly');
  const [amount, setAmount] = useState('');
  const [overtime, setOvertime] = useState('1');
  const [dayHours, setDayHours] = useState('8');
  const [monthHours, setMonthHours] = useState('173');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [err, setErr] = useState<SubmitError | null>(null);
  const roles = useMemo(() => [...new Set((users.data ?? []).map((u) => String(u.role)))].sort(), [users.data]);
  const unnamed = t('labourCost.unnamedPerson', 'Unnamed person');
  const personOptions = useMemo(() => (users.data ?? []).map((u) => personOption({ id: u.id, name: u.full_name, email: u.email, context: [String(u.role)] }, unnamed)), [users.data, unnamed]);
  const input: LabourRateInput = { subjectKind, personId, roleKey, classId, basis, amount, overtimeMultiplier: overtime, dayHours, monthHours, effectiveFrom: from, effectiveTo: to || null };
  const problem = validateRateInput(input);
  const bad = (p: string) => (problem === p ? t(`labourCost.problem.${p}`, 'Check this field.') : undefined);
  // Empty required values keep the primary off. A wrong format or an impossible date keeps it on: the press shows the message and moves focus.
  const subjectMissing = subjectKind === 'person' ? !personId : subjectKind === 'role' ? !roleKey : false;
  const missing = !classId || subjectMissing || amount.trim() === '' || !from;
  return <EntityFormModal open title={t('labourCost.addRate', 'Add rate')} submitLabel={shared ? t('applyLabourChange', 'Apply change') : t('labourCost.saveRate', 'Save rate')}
    submitDisabled={missing} appValidates dirty={amount !== '' || from !== ''} submitError={err} onClose={onClose}
    onSubmit={(e) => { e.preventDefault(); if (missing) return; if (problem) { focusFirstInvalid(); return; } setErr(null); onSave(input).catch((x: unknown) => setErr(classifyMutationError(x, refusals))); }}>
    <FormGrid>
      <SelectField label={t('labourCost.appliesTo', 'Applies to')} value={subjectKind} onChange={(v) => setSubjectKind(v as RateSubject)} fullWidth
        options={[{ value: 'role', label: t('labourCost.subjectRole', 'A role') }, { value: 'person', label: t('labourCost.subjectPerson', 'One person') },
          { value: 'class', label: t('labourCost.subjectClass', 'A labour class (people with no login)') }]} />
      {subjectKind === 'class' ? null : subjectKind === 'person'
        ? <Combobox searchSurface="person-picker" module="administration" label={t('labourCost.person', 'Person')} value={personId || null} onChange={setPersonId} clearable onClear={() => setPersonId('')}
            loadOptions={() => Promise.resolve(personOptions)} statusOverride={users.isError ? 'error' : users.data ? undefined : 'loading'} onRetry={() => void users.refetch()}
            placeholder={t('labourCost.choosePerson', 'Choose a person')} searchPlaceholder={t('labourCost.searchPerson', 'Search by name, email or role')} noun={t('labourCost.personNoun', 'person')} />
        : <SelectField label={t('labourCost.role', 'Role')} value={roleKey} onChange={setRoleKey} fullWidth required
            options={[{ value: '', label: t('labourCost.chooseRole', 'Choose a role') }, ...roles.map((r) => ({ value: r, label: r }))]} />}
      <SelectField label={t('labourCost.class', 'Class')} value={classId} onChange={setClassId} fullWidth required options={classes.map((c) => ({ value: c.id, label: c.name }))} />
      <SelectField label={t('labourCost.basisLabel', 'Rate is')} value={basis} onChange={(v) => setBasis(v as RateBasis)} fullWidth
        options={BASES.map((b) => ({ value: b, label: t(`labourCost.basis.${b}`, b) }))} />
      <TextField id="labour-rate-amount" label={t('labourCost.amount', 'Amount')} value={amount} onChange={setAmount} required inputMode="decimal" error={amount !== '' ? bad('amount') : undefined} autoComplete="off" />
      <TextField id="labour-rate-overtime" label={t('labourCost.overtime', 'Overtime multiplier')} value={overtime} onChange={setOvertime} inputMode="decimal" error={bad('multiplier')} autoComplete="off" />
      <TextField id="labour-rate-day" label={t('labourCost.dayHours', 'Hours in a working day')} value={dayHours} onChange={setDayHours} inputMode="decimal" error={bad('dayHours')} autoComplete="off" />
      {basis === 'monthly' && <TextField id="labour-rate-month" label={t('labourCost.monthHours', 'Hours in a month')} value={monthHours} onChange={setMonthHours} inputMode="decimal" error={bad('monthHours')} autoComplete="off" />}
      <DateField label={t('labourCost.from', 'From')} required value={from} onChange={setFrom} fullWidth />
      <DateField label={t('labourCost.to', 'To (optional)')} value={to} min={from || undefined} onChange={setTo} error={bad('dates')} fullWidth />
    </FormGrid>
  </EntityFormModal>;
};
