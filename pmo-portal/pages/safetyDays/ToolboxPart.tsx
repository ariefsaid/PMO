import { getActiveOrgTimezone } from "@/src/lib/locale/activeLocale";
import React, { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { useSafetyMutations, type StartSafetyDay } from '@/src/hooks/useSafetyDays';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { repositories } from '@/src/lib/repositories';
import { formatDay, zonedDatetimeLocalToInstant } from '@/src/lib/format';
import type { RosterWorker, SafetyDayDetail, SafetyTalk } from '@/src/lib/db/safetyDays';
import { PART_HEADING, workerName } from './partHelpers';
import { useSaveEntry } from './useSaveEntry';

const PhotoLink: React.FC<{ path: string; label: string }> = ({ path, label }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <><Button variant="outline" size="sm" disabled={busy} onClick={async () => {
      setBusy(true); setError(null);
      try { window.open(await repositories.safetyDay.photoUrl(path), '_blank', 'noopener'); } catch (err) { setError(classifyMutationError(err).headline); } finally { setBusy(false); }
    }}>{label}</Button>{error && <p role="alert">{error}</p>}</>
  );
};

const TalkCard: React.FC<{ talk: SafetyTalk; detail: SafetyDayDetail; roster: RosterWorker[]; editable: boolean; seePeople: boolean }> = ({ talk, detail, roster, editable, seePeople }) => {
  const { t } = useTranslation('safety');
  const { toast } = useToast();
  const m = useSafetyMutations();
  const file = useRef<HTMLInputElement>(null);
  const fail = (err: unknown) => { const { headline, detail: d } = classifyMutationError(err); toast(headline, d, 'warning'); };
  return (
    <li className="py-3" data-testid="safety-talk">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-medium">{talk.topic}</div>
          <div className="text-muted-foreground">{t('toolbox.presentedBy', { defaultValue: 'Presented by {{name}}', name: talk.presenter })} · {formatDay(talk.held_at)}</div>
          <div className="mt-1" data-testid="safety-talk-attendees">
            {seePeople
              ? talk.attendees.map((a) => a.visitor_name ?? workerName(roster, a.worker_id, t('fitness.worker', 'Worker'))).join(', ')
              : t('toolbox.attendeeCount', { defaultValue: '{{count}} attendees', count: talk.attendees.length })}
          </div>
        </div>
        {editable && <Button variant="ghost" size="sm" onClick={() => void m.deleteTalk.mutateAsync(talk.id).catch(fail)}>{t('form.remove', 'Remove')}</Button>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="safety-talk-photos">
        {seePeople && talk.photos.map((p, i) => <PhotoLink key={p.id} path={p.file_path} label={t('toolbox.viewPhoto', { defaultValue: 'Attendance photo {{n}}', n: i + 1 })} />)}
        {!seePeople && talk.photos.length > 0 && <span className="text-muted-foreground">{t('toolbox.photoCount', { defaultValue: '{{count}} photos', count: talk.photos.length })}</span>}
        {editable && (
          <>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" capture="environment" className="sr-only" data-testid="safety-photo-input" aria-label={t('toolbox.photoInput', 'Attendance photo')}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void m.uploadTalkPhoto.mutateAsync({ day: detail.day, talkId: talk.id, file: f }).catch(fail); }} />
            <Button variant="outline" size="sm" loading={m.uploadTalkPhoto.isPending} onClick={() => file.current?.click()}>{t('toolbox.addPhoto', 'Add attendance photo')}</Button>
          </>
        )}
      </div>
    </li>
  );
};

/** Toolbox talk (FR-DSF-003): topic, presenter, time, attendees from the roster (or visitors) and the attendance photo. */
export const ToolboxPart: React.FC<{ detail: SafetyDayDetail; roster: RosterWorker[]; editable: boolean; seePeople: boolean; start?: StartSafetyDay }> = ({ detail, roster, editable, seePeople, start }) => {
  const { t } = useTranslation('safety');
  const m = useSafetyMutations();
  const { save: saveEntry, saving } = useSaveEntry(detail.day.id, start);
  const [topic, setTopic] = useState('');
  const [presenter, setPresenter] = useState('');
  const [time, setTime] = useState('07:00');
  const [picked, setPicked] = useState<string[]>([]);
  const [visitor, setVisitor] = useState('');
  const requestId = useRef(crypto.randomUUID());   // kept across a retry of the same talk
  const attendees = [...picked.map((workerId) => ({ workerId })), ...(visitor.trim() ? [{ visitorName: visitor.trim() }] : [])];
  // F2: the database refuses a talk with no attendee (safety_save_talk, 1412), so the form says that
  // rule where attendees are picked and again beside the Save it keeps disabled.
  const attendeeRuleId = useId();
  const saveRuleId = useId();
  const needsAttendee = attendees.length === 0;
  const heldAt = zonedDatetimeLocalToInstant(`${detail.day.work_date}T${time}`, getActiveOrgTimezone())?.toISOString();
  const ok = heldAt && topic.trim() && presenter.trim() && /^\d{2}:\d{2}$/.test(time) && attendees.length > 0;

  const save = async () => {
    const saved = await saveEntry(t('toolbox.saved', 'Toolbox talk saved'), ({ id }) => m.saveTalk.mutateAsync({ dayId: id, topic, presenter, heldAt: heldAt!, attendees, requestId: requestId.current }));
    if (!saved) return;
    requestId.current = crypto.randomUUID();   // the next talk is a new request
    setTopic(''); setPresenter(''); setPicked([]); setVisitor('');
  };
  return (
    <RecordSection bodyClassName="min-w-0 [overflow-wrap:anywhere]" title={t('toolbox.title', 'Toolbox talk')} headingId={PART_HEADING.toolbox} data-testid="safety-toolbox">
      {detail.talks.length === 0 && <p className="text-muted-foreground">{t('toolbox.none', 'No toolbox talk recorded')}</p>}
      <ul className="divide-y divide-border">{detail.talks.map((x) => <TalkCard key={x.id} talk={x} detail={detail} roster={roster} editable={editable} seePeople={seePeople} />)}</ul>
      {editable && (
        <form className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (ok) void save(); }}>
          <TextField label={t('toolbox.topic', 'Topic')} value={topic} onChange={setTopic} required />
          <TextField label={t('toolbox.presenter', 'Presenter')} value={presenter} onChange={setPresenter} required />
          <TextField label={t('toolbox.time', 'Held at')} type="time" value={time} onChange={setTime} required error={heldAt ? undefined : t("form.invalidWallTime", "This time does not exist in the organisation timezone")} />
          <TextField label={t('toolbox.visitor', 'Named visitor (optional)')} value={visitor} onChange={setVisitor} />
          <fieldset className="min-w-0 sm:col-span-2">
            <legend className="mb-1 font-medium">{t('toolbox.attendees', 'Attendees from the roster')}</legend>
            {roster.length === 0 && <p className="text-muted-foreground">{t('toolbox.noRoster', 'No one is rostered on this work order for this date')}</p>}
            <p id={attendeeRuleId} className="mb-2 text-muted-foreground">{t('toolbox.attendeeRule', 'At least one attendee is required: tick a name on the roster or name a visitor.')}</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {roster.map((w) => (
                <Checkbox key={w.worker_id} className="min-w-0 max-w-full [&>span:last-child]:min-w-0" label={w.display_name} checked={picked.includes(w.worker_id)} onChange={(on) => setPicked((p) => (on ? [...p, w.worker_id] : p.filter((x) => x !== w.worker_id)))}>{w.display_name}</Checkbox>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <Button
              type="submit"
              variant="primary"
              disabled={!ok || saving || m.saveTalk.isPending}
              data-testid="safety-talk-save"
              aria-describedby={needsAttendee ? saveRuleId : undefined}
            >
              {t('toolbox.save', 'Save toolbox talk')}
            </Button>
            {needsAttendee && <p id={saveRuleId} className="text-muted-foreground">{t('toolbox.attendeeNeeded', 'At least one attendee is required to save a toolbox talk.')}</p>}
          </div>
        </form>
      )}
    </RecordSection>
  );
};
