import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Combobox, SelectField, TextField, personOption, personText } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { readSafetyDay, useSafetyList, useSafetyMutations, type StartSafetyDay } from '@/src/hooks/useSafetyDays';
import { settleLimited } from '@/src/lib/settleLimited';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { RosterWorker, SafetyDayDetail, SafetyFitnessCheck } from '@/src/lib/db/safetyDays';
import { PART_HEADING, workerIdentity } from './partHelpers';
import { EntryTakenError, useSaveEntry, type EntryDay } from './useSaveEntry';

/** Workers already checked on a day another person had just started; a second result would contradict the first. */
const checkedByOthers = async ({ id, joined }: EntryDay) => new Set(joined ? (await readSafetyDay(id))?.fitness.map((f) => f.worker_id) : []);

/** Fitness check (FR-DSF-002/004): per rostered worker or named visitor, fit / not fit with a note; the check type is a client list. */
export const FitnessPart: React.FC<{ detail: SafetyDayDetail; roster: RosterWorker[]; editable: boolean; seePeople: boolean; start?: StartSafetyDay }> = ({ detail, roster, editable, seePeople, start }) => {
  const { t } = useTranslation('safety');
  const { toast } = useToast();
  const m = useSafetyMutations();
  const types = useSafetyList('check_type');
  const [workerId, setWorkerId] = useState('');
  const [visitor, setVisitor] = useState('');
  const [typeId, setTypeId] = useState('');
  const [result, setResult] = useState<SafetyFitnessCheck['result']>('fit');
  const [note, setNote] = useState('');
  const [markingAll, setMarkingAll] = useState(false);
  const { save, saving } = useSaveEntry(detail.day.id, start);
  const fail = (err: unknown) => { const { headline, detail: d } = classifyMutationError(err); toast(headline, d, 'warning'); };
  const typeLabel = (id: string | null) => types.data?.find((x) => x.id === id)?.label;
  const resultLabel = (r: SafetyFitnessCheck['result']) => t(`fitness.result.${r}`, { fit: 'Fit', not_fit: 'Not fit', not_checked: 'Not checked' }[r]);
  const pickable = roster.filter((w) => !detail.fitness.some((f) => f.worker_id === w.worker_id));
  const unnamed = t('fitness.worker', 'Worker');
  const options = useMemo(() => pickable.map((w) => personOption(workerIdentity(w), unnamed)), [pickable, unnamed]);
  /** A saved row keeps the same words the option showed: name, then crew. A worker the viewer's roster no longer holds stays a plain "Worker". */
  const savedWorker = (id: string | null) => { const w = roster.find((x) => x.worker_id === id); return w ? personText(workerIdentity(w), unnamed) : unnamed; };
  const canAdd = (workerId || visitor.trim()) && (result !== 'not_fit' || note.trim());

  const add = async () => {
    const saved = await save(t('fitness.saved', 'Fitness check saved'), async (day) => {
      if (workerId && (await checkedByOthers(day)).has(workerId)) throw new EntryTakenError();
      await m.saveFitness.mutateAsync({ dayId: day.id, workerId: workerId || null, visitorName: workerId ? null : visitor.trim(), checkTypeId: typeId || null, result, note });
    });
    if (saved) { setWorkerId(''); setVisitor(''); setNote(''); }
  };

  // One tap for the usual morning: every rostered worker not yet checked is fit (the chosen check, if any); a not-fit is then added one by one.
  const allFit = async () => {
    setMarkingAll(true);
    await save(t('fitness.saved', 'Fitness check saved'), async (day) => {
      const taken = await checkedByOthers(day);
      // Four writes at a time, one refresh after the last; a failed row shows one warning and the saved rows still refresh.
      const results = await m.batch(() => settleLimited(pickable.filter((w) => !taken.has(w.worker_id)), 4, (w) => m.saveFitness.mutateAsync({ dayId: day.id, workerId: w.worker_id, visitorName: null, checkTypeId: typeId || null, result: 'fit', note: '' })));
      const firstFail = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (firstFail && results.every((r) => r.status === 'rejected')) throw firstFail.reason;
      if (firstFail) fail(firstFail.reason);
    });
    setMarkingAll(false);
  };

  return (
    <RecordSection bodyClassName="min-w-0 [overflow-wrap:anywhere]" title={t('fitness.title', 'Fitness check')} headingId={PART_HEADING.fitness} data-testid="safety-fitness">
      {detail.fitness.length === 0 && <p className="text-muted-foreground">{t('fitness.none', 'No fitness checks recorded')}</p>}
      <ul className="divide-y divide-border">
        {detail.fitness.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid="safety-fitness-row">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium">{f.visitor_name ?? savedWorker(f.worker_id)}</span>
              {typeLabel(f.check_type_id) && <span className="text-muted-foreground">{typeLabel(f.check_type_id)}</span>}
              <span>{resultLabel(f.result)}</span>
              {f.note && <span className="text-muted-foreground">{f.note}</span>}
            </span>
            {editable && <Button variant="ghost" size="sm" aria-label={`${t('form.remove', 'Remove')} ${f.visitor_name ?? savedWorker(f.worker_id)}`} onClick={() => void m.deleteFitness.mutateAsync(f.id).catch(fail)}>{t('form.remove', 'Remove')}</Button>}
          </li>
        ))}
      </ul>
      {editable && (
        <>
        {seePeople && pickable.length > 0 && (
          <Button type="button" variant="outline" className="mt-4" disabled={markingAll || saving || m.saveFitness.isPending} onClick={() => void allFit()}>{t('fitness.allFit', 'Mark all crew members fit')}</Button>
        )}
        <form className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (canAdd) void add(); }}>
          {seePeople && pickable.length > 0 && (
            <Combobox searchSurface="person-picker" module="safety" label={t('fitness.pickWorker', 'Worker on the roster')} value={workerId || null}
              selectedOption={workerId ? options.find((o) => o.value === workerId) ?? null : null}
              onChange={setWorkerId} clearable onClear={() => setWorkerId('')}
              loadOptions={() => Promise.resolve(options)} placeholder={t('fitness.pickWorkerNone', 'Choose a worker')}
              searchPlaceholder={t('fitness.pickWorkerSearch', 'Search by name, crew or code')} noun={t('fitness.workerNoun', 'worker')} />
          )}
          {!workerId && <TextField label={t('fitness.visitor', 'Or a named visitor')} value={visitor} onChange={setVisitor} />}
          {(types.data?.length ?? 0) > 0 && (
            <SelectField label={t('fitness.type', 'Check')} value={typeId} onChange={setTypeId}
              options={[{ value: '', label: t('fitness.typeNone', 'No specific check') }, ...(types.data ?? []).map((x) => ({ value: x.id, label: x.label }))]} />
          )}
          <SelectField label={t('fitness.resultLabel', 'Result')} value={result} onChange={(v) => setResult(v as SafetyFitnessCheck['result'])}
            options={(['fit', 'not_fit', 'not_checked'] as const).map((r) => ({ value: r, label: resultLabel(r) }))} />
          {result === 'not_fit' && <TextField label={t('fitness.note', 'Note (required when not fit)')} value={note} onChange={setNote} required />}
          <div className="sm:col-span-2"><Button type="submit" variant="primary" disabled={!canAdd || saving || m.saveFitness.isPending} data-testid="safety-fitness-add">{t('fitness.add', 'Add check')}</Button></div>
        </form>
        </>
      )}
    </RecordSection>
  );
};
