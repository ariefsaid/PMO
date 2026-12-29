import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { readSafetyDay, useSafetyMutations, type StartSafetyDay } from '@/src/hooks/useSafetyDays';
import { settleLimited } from '@/src/lib/settleLimited';
import { assertSaved } from '@/src/lib/appError';
import type { SafetyChecklistAnswer, SafetyDayDetail } from '@/src/lib/db/safetyDays';
import { PART_HEADING } from './partHelpers';
import { EntryTakenError, useSaveEntry } from './useSaveEntry';

const NoteField: React.FC<{ label: string; placeholder: string; saved: string; onCommit: (note: string) => void }> = ({ label, placeholder, saved, onCommit }) => {
  const [value, setValue] = useState(saved);
  return <TextField label={label} hideLabel placeholder={placeholder} value={value} onChange={setValue} onBlur={() => { if (value !== saved) onCommit(value); }} />;
};

/** Pre-work checklist (OD-DSF-5): the organisation's active list copied onto the day; each item yes / no / not applicable, a note on no. */
export const ChecklistPart: React.FC<{ detail: SafetyDayDetail; editable: boolean; start?: StartSafetyDay }> = ({ detail, editable, start }) => {
  const { t } = useTranslation('safety');
  const { toast } = useToast();
  const m = useSafetyMutations();
  const { save: saveEntry, saving } = useSaveEntry(detail.day.id, start);
  const [answeringAll, setAnsweringAll] = useState(false);
  const answerLabel = (a: SafetyChecklistAnswer['answer']) => (a ? t(`checklist.answer.${a}`, { yes: 'Yes', no: 'No', not_applicable: 'Not applicable' }[a]) : t('checklist.unanswered', 'Not answered'));
  const save = (c: SafetyChecklistAnswer, answer: SafetyChecklistAnswer['answer'], note: string | null) =>
    saveEntry(t('checklist.saved', 'Answer saved'), async (day) => {
      // A question of a day that was not started has no row yet: the new day carries it (the database copies the list).
      const row = c.id ? c : (await readSafetyDay(day.id))?.checklist.find((x) => x.item_id === c.item_id);
      assertSaved(row ? [row] : []);
      if (day.joined && row!.answer !== null) throw new EntryTakenError();
      await m.answerChecklist.mutateAsync({ id: row!.id, answer, note });
    });
  if (detail.checklist.length === 0) {
    return <RecordSection bodyClassName="min-w-0 [overflow-wrap:anywhere]" title={t('checklist.title', 'Pre-work checklist')} headingId={PART_HEADING.checklist} data-testid="safety-checklist"><p className="text-muted-foreground">{t('checklist.none', 'No checklist is set up yet. An Admin adds the items under Safety records in Project setup.')}</p></RecordSection>;
  }
  // Quality Q3: the fan-out answers four questions at a time, the button shows its pending state, and
  // whatever failed comes back as ONE summary sentence — never one toast per question.
  const allYes = () => void (async () => {
    setAnsweringAll(true);
    await saveEntry(t('checklist.savedAll', 'Answers saved'), async (day) => {
      const unread = detail.checklist.some((c) => !c.id);
      const rows = unread ? (await readSafetyDay(day.id))?.checklist ?? [] : detail.checklist;
      // Only the questions with no answer (#3858). Four writes at a time, each keeping the row's own note, then one refresh.
      const results = await m.batch(() => settleLimited(rows.filter((c) => c.answer === null), 4, (c) => m.answerChecklist.mutateAsync({ id: c.id, answer: 'yes', note: c.note })));
      const failures = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (unread && failures.length > 0 && failures.length === results.length) throw failures[0].reason;
      if (failures.length > 0) toast(t('checklist.allYesPartial', { count: failures.length, defaultValue: 'Could not answer {{count}} questions. Try again.' }), undefined, 'warning');
    });
    setAnsweringAll(false);
  })();
  return (
    <RecordSection bodyClassName="min-w-0 [overflow-wrap:anywhere]" title={t('checklist.title', 'Pre-work checklist')} headingId={PART_HEADING.checklist} data-testid="safety-checklist">
      {editable && <div className="mb-2"><Button variant="outline" disabled={answeringAll || saving || m.answerChecklist.isPending} onClick={allYes} data-testid="safety-checklist-all-yes">{answeringAll ? t('checklist.allYesPending', 'Answering…') : t('checklist.allYes', 'Answer the rest yes')}</Button></div>}
      <ul className="divide-y divide-border">
        {detail.checklist.map((c) => (
          <li key={c.id || c.item_id} className="grid grid-cols-1 gap-2 py-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)] sm:items-end" data-testid="safety-checklist-row" data-answer={c.answer ?? ''}>
            <span className="font-medium">{c.label}</span>
            {editable ? (
              <>
                <SelectField label={t('checklist.answerLabel', { defaultValue: 'Answer for {{item}}', item: c.label })} hideLabel value={c.answer ?? ''} onChange={(v) => void save(c, (v || null) as SafetyChecklistAnswer['answer'], c.note)}
                  options={[{ value: '', label: t('checklist.unanswered', 'Not answered') }, ...(['yes', 'no', 'not_applicable'] as const).map((a) => ({ value: a, label: answerLabel(a) }))]} />
                {c.answer === 'no' && (
                  <NoteField label={t('checklist.noteLabel', { defaultValue: 'Note for {{item}}', item: c.label })} placeholder={t('checklist.note', 'Note (required when no)')}
                    saved={c.note ?? ''} onCommit={(note) => void save(c, c.answer, note)} />
                )}
              </>
            ) : (
              <>
                <span>{answerLabel(c.answer)}</span>
                <span className="text-muted-foreground">{c.note}</span>
              </>
            )}
          </li>
        ))}
      </ul>
    </RecordSection>
  );
};
