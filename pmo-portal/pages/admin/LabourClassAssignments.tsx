import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { sameIntervals, type LabourDrafts } from './useLabourDrafts';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { Combobox, DateField, SelectField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import type { Column } from '@/src/components/templates/table';
import { AutoPagedDataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { useToast } from '@/src/components/blocks/Toast';
import { useLabourClassAssignments, useLabourCostMutations, usePeopleWithoutLogin } from '@/src/hooks/useLabourCost';
import { validateAssignmentInput, type LabourClass, type LabourClassAssignment } from '@/src/lib/db/labourCost';
import { useRefusalText } from '@/src/lib/refusals';
import { formatDay, formatDayRange } from '@/src/lib/format';

/**
 * Administration › Labour cost › Crew member classes (no-login-labour-cost, FR-NLL-002/011). A person in the people
 * register with no login holds a labour class from a date; their approved attendance is costed at that class's rate.
 * The 1720 actions and RLS are the authority (ADR-0016); `canManage` only hides what would be refused. A change that
 * would re-cost a day already costed is refused by the database and explained from the refusals catalogue.
 */
interface Props { classes: LabourClass[]; canManage: boolean; draft?: LabourDrafts; query?: ReturnType<typeof useLabourClassAssignments>;
  /** Open the form for this person once the list is there. */
  startFor?: string | null; onStarted?: () => void }

export default function LabourClassAssignments({ classes, canManage, draft, query, startFor, onStarted }: Props) {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const refusal = useRefusalText();
  const ownQuery = useLabourClassAssignments(!query);
  const listQ = query ?? ownQuery;
  const shared = draft?.shared;
  const blocked = (key: string) => draft?.saving || draft?.drafts.has('enabled') || draft?.drafts.has(key);
  const describeError = (error: unknown) => {
    const r = refusal(error);
    return r.detail || r.headline;
  };
  const m = useLabourCostMutations();
  const [adding, setAdding] = useState<{ observed: LabourClassAssignment[]; workerId?: string } | null>(null);
  const [observed, setObserved] = useState<LabourClassAssignment[]>([]);
  const [endFor, setEndFor] = useState<LabourClassAssignment | null>(null);
  const [endDate, setEndDate] = useState('');
  const [archiveFor, setArchiveFor] = useState<LabourClassAssignment | null>(null);
  const fail = (e: unknown) => { const r = refusal(e); toast(r.headline, r.detail || undefined, 'warning'); };
  const className = (id: string) => classes.find((c) => c.id === id)?.name ?? '';
  const live = classes.filter((c) => !c.archivedAt);
  const rows = listQ.data ?? [];
  const title = t('labourCost.assignments.title', 'Crew member classes');
  const observedNow = listQ.data;
  useEffect(() => {
    if (!startFor || !observedNow) return;
    setAdding({ observed: observedNow, workerId: startFor });
    onStarted?.();
  }, [startFor, observedNow, onStarted]);
  const columns = useMemo<Column<LabourClassAssignment>[]>(() => [
    { key: 'person', header: t('labourCost.assignments.person', 'Person'), kind: 'primary', rowHeader: true, primaryTitle: (r) => r.workerName ?? '',
      cell: (r) => <span className="flex flex-wrap items-center gap-2"><span>{r.workerName ?? ''}</span>{r.vendor && <StatusPill variant="neutral">{t('labourCost:notPriced', 'Not priced')}</StatusPill>}</span>,
      secondaryCell: (r) => (r.vendor ? t('labourCost:vendorWorker', "Vendor's worker. No rate and no labour cost.") : undefined) },
    { key: 'class', header: t('labourCost.class', 'Class'), cell: (r) => classes.find((c) => c.id === r.classId)?.name ?? '' },
    { key: 'since', header: t('labourCost:since', 'Applies since'), kind: 'date', sortValue: (r) => r.effectiveFrom, cell: (r) => (r.effectiveTo ? formatDayRange(r.effectiveFrom, r.effectiveTo) : formatDay(r.effectiveFrom)) },
  ], [t, classes]);

  return <section className="space-y-2" aria-labelledby="labour-assignments-title">
    <div className="flex items-center justify-between gap-3">
      <h2 id="labour-assignments-title" className="text-section font-semibold">{title}</h2>
      {canManage && live.length > 0 && <Button variant="outline" size="sm" disabled={blocked('new-assignment')} onClick={() => setAdding({ observed: rows })}>{t('labourCost.assignments.add', 'Assign a class')}</Button>}
    </div>
    <p className="text-control text-muted-foreground">{t('labourCost.assignments.intro', 'People with no login are costed by their class: a class rate prices their approved attendance.')}</p>
    <div data-testid="labour-class-assignments"><AutoPagedDataTable tableId="labour-class-assignments" rows={rows} columns={columns} rowKey={(r) => r.id} accessibleName={title}
      state={listQ.isError ? 'error' : !listQ.data ? 'loading' : rows.length === 0 ? 'empty' : undefined} onRetry={() => void listQ.refetch()}
      errorTitle={t('labourCost.loadError', 'Labour cost settings could not be loaded.')}
      emptyTitle={t('labourCost.assignments.empty', 'No crew member has a labour class yet. Admin or Finance adds one here; until then their approved hours carry no rate.')}
      rowMenu={canManage ? (r) => [
        { label: t('labourCost.end', 'End'), disabled: blocked('assignment:' + r.id), onClick: () => { setObserved(rows); setEndFor(r); setEndDate(''); } },
        { label: t('labourCost.archive', 'Archive'), disabled: blocked('assignment:' + r.id), onClick: () => { setObserved(rows); setArchiveFor(r); } },
      ] : undefined} /></div>

    {adding && <AssignmentFormModal shared={Boolean(shared)} classes={live} startFor={adding.workerId} onClose={() => setAdding(null)}
      onSave={async (input, name) => {
        if (!canManage || draft?.saving) return;
        if (shared) draft.stage('new-assignment', {
          interval: { kind: 'assignment', subject: input.workerId, from: input.effectiveFrom, to: input.effectiveTo },
          requiresClass: input.classId,
          label: [t('labourCost.assignments.add', 'Assign a class'), name, className(input.classId), input.effectiveFrom].join(' · '),
          current: state => state.enabled && state.classes.some(c => c.id === input.classId && !c.archivedAt) &&
            sameIntervals(adding.observed, state.assignments, input, a => a.workerId === input.workerId) &&
            !state.assignments.some(a => a.workerId === input.workerId && a.effectiveFrom === input.effectiveFrom),
          write: () => m.applyInterval.mutateAsync({ kind: 'assignment', action: 'save', input, observed: adding.observed }), describeError,
        });
        else {
          await m.saveAssignment.mutateAsync(input);
          toast(t('labourCost.assignments.saved', 'Class assigned'), undefined, 'success');
        }
        setAdding(null);
      }} />}
    <EntityFormModal open={Boolean(endFor)} title={t('labourCost.assignments.endTitle', 'End this class')} submitLabel={t('labourCost.end', 'End')}
      submitDisabled={!endDate || m.endAssignment.isPending} appValidates loading={m.endAssignment.isPending} dirty={false} submitError={null}
      onClose={() => setEndFor(null)}
      onSubmit={(e) => { e.preventDefault(); if (!endFor || !endDate || !canManage || draft?.saving) return;
        if (endDate < endFor.effectiveFrom) { focusFirstInvalid(); return; } // the date field says so; nothing is sent
        if (shared) {
          draft.stage('assignment:' + endFor.id, {
            interval: { kind: 'assignment', subject: endFor.workerId, from: endFor.effectiveFrom, to: endFor.effectiveTo && endDate > endFor.effectiveTo ? endDate : endFor.effectiveTo },
            label: [t('labourCost.end', 'End'), endFor.workerName, endDate].join(' · '),
            current: state => state.enabled && state.assignments.some(row => JSON.stringify(row) === JSON.stringify(endFor)),
            write: () => m.applyInterval.mutateAsync({ kind: 'assignment', action: 'end', row: endFor, endDate, observed }), describeError,
          });
          setEndFor(null);
          return;
        }
        m.endAssignment.mutate({ id: endFor.id, endDate }, { onSuccess: () => setEndFor(null), onError: fail }); }}>
      <DateField label={t('labourCost.assignments.lastDay', 'Last day in this class')} required value={endDate} min={endFor?.effectiveFrom} onChange={setEndDate} fullWidth />
    </EntityFormModal>
    <ConfirmDialog open={Boolean(archiveFor)} tone="default" title={t('labourCost.assignments.archiveTitle', 'Archive this class?')}
      description={t('labourCost.assignments.archiveDescription', 'It stops applying. A class that already costs approved days cannot be archived: end it instead.')}
      confirmLabel={t('labourCost.assignments.archiveConfirm', 'Archive class')} loading={m.archiveAssignment.isPending}
      onConfirm={() => {
        if (!archiveFor || !canManage || draft?.saving) return;
        if (!shared) return m.archiveAssignment.mutate(archiveFor.id, { onSuccess: () => setArchiveFor(null), onError: (e) => { setArchiveFor(null); fail(e); } });
        draft.stage('assignment:' + archiveFor.id, {
          interval: { kind: 'assignment', subject: archiveFor.workerId, from: archiveFor.effectiveFrom, to: archiveFor.effectiveTo },
          label: [t('labourCost.assignments.archiveConfirm', 'Archive class'), archiveFor.workerName, archiveFor.effectiveFrom].join(' · '),
          current: state => state.enabled && state.assignments.some(row => JSON.stringify(row) === JSON.stringify(archiveFor)),
          write: () => m.applyInterval.mutateAsync({ kind: 'assignment', action: 'archive', row: archiveFor, observed }), describeError,
        });
        setArchiveFor(null);
      }}
      onCancel={() => setArchiveFor(null)} />
  </section>;
}

const AssignmentFormModal: React.FC<{ shared: boolean; startFor?: string; classes: LabourClass[]; onClose: () => void; onSave: (i: { workerId: string; classId: string; effectiveFrom: string; effectiveTo: string | null }, name: string) => Promise<void> }> = ({ shared, startFor, classes, onClose, onSave }) => {
  const { t } = useTranslation('administration');
  const refusal = useRefusalText();
  const peopleQ = usePeopleWithoutLogin();
  const [workerId, setWorkerId] = useState<string | null>(startFor ?? null);
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [err, setErr] = useState<SubmitError | null>(null);
  const options = useMemo(() => (peopleQ.data ?? []).map((p) => ({ value: p.id, label: p.name, sub: p.code })), [peopleQ.data]);
  const input = { workerId: workerId ?? '', classId, effectiveFrom: from, effectiveTo: to || null };
  const problem = validateAssignmentInput(input);
  // Empty required values keep the primary off; an end before the start keeps it on and the press shows the message at the end date.
  const missing = !workerId || !classId || !from;
  return <EntityFormModal open title={t('labourCost.assignments.add', 'Assign a class')} submitLabel={shared ? t('applyLabourChange', 'Apply change') : t('labourCost.save', 'Save')}
    submitDisabled={missing} appValidates dirty={workerId !== (startFor ?? null) || from !== ''} submitError={err} onClose={onClose}
    onSubmit={(e) => { e.preventDefault(); if (missing) return; if (problem) { focusFirstInvalid(); return; } setErr(null);
      onSave(input, options.find(o => o.value === workerId)?.label ?? '').catch((x: unknown) => { const r = refusal(x); setErr({ headline: r.headline, detail: r.detail }); }); }}>
    <FormGrid>
      <Combobox searchSurface="person-picker" module="administration" label={t('labourCost.assignments.person', 'Person')} value={workerId} required
        selectedOption={options.find((o) => o.value === workerId) ?? null}
        onChange={(v) => setWorkerId(v)} loadOptions={async () => options}
        statusOverride={peopleQ.isError ? 'error' : peopleQ.isPending ? 'loading' : undefined} onRetry={() => void peopleQ.refetch()}
        noun={t('labourCost.assignments.personNoun', 'person')} nounPlural={t('labourCost.assignments.personNounPlural', 'people')}
        helper={t('labourCost.assignments.personHelp', 'People in the register with no login.')}
        emptyMessage={t('labourCost.assignments.noPeople', 'Everyone in the people register has a login. Add the crew member under People first.')} />
      <SelectField label={t('labourCost.class', 'Class')} value={classId} onChange={setClassId} fullWidth required options={classes.map((c) => ({ value: c.id, label: c.name }))} />
      <DateField label={t('labourCost.from', 'From')} required value={from} onChange={setFrom} fullWidth />
      <DateField label={t('labourCost.to', 'To (optional)')} value={to} min={from || undefined} onChange={setTo} fullWidth
        error={problem === 'dates' ? t('labourCost.problem.dates', 'The end date cannot be before the start date.') : undefined} />
    </FormGrid>
  </EntityFormModal>;
};
