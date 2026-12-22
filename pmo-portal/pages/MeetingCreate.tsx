import { personOption } from '@/src/lib/personLabel';
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { FormBar, FormGrid } from '@/src/components/blocks/form';
import { FormCardTitle } from '@/src/components/blocks/form/FormBar';
import { Combobox, DateField, TextField, type ComboboxOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { ProjectSearchField, type ProjectChoice } from '@/src/components/projects/ProjectSearchField';
import { useMeetingMutations } from '@/src/hooks/useMeetings';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { useListReturn } from '@/src/hooks/useListReturn';
import { useOrgProfilesLoader } from '@/src/hooks/useOrgProfilesLoader';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { instantToZonedDatetimeLocal, zonedDatetimeLocalToInstant } from '@/src/lib/format';
import { useEntityForm } from '@/src/components/blocks/form';
import type { NoteBlock } from '@/src/lib/meetingNotes';
import type { MinutesEditorHandle } from '@/src/components/meetings/MinutesEditor';
import { MinutesEditor } from '@/src/components/meetings/minutesEditorChunk';
import { safeTrack, trackJobStarted, trackJobDone } from '@/src/lib/analytics';

interface Values { title: string; occurredAt: string; location: string; projectId: string }
const makeValidate = (t: TFunction) => (values: Values): Partial<Record<keyof Values, string>> => {
  const errors: Partial<Record<keyof Values, string>> = {};
  if (!values.title.trim()) errors.title = t('meetingDetail.form.errors.titleRequired', 'Meeting title is required.');
  if (!zonedDatetimeLocalToInstant(values.occurredAt)) errors.occurredAt = t('meetingDetail.form.errors.whenInvalid', 'Choose a valid date and a local time that exists.');
  return errors;
};

const MeetingCreate: React.FC = () => {
  const { t } = useTranslation();
  const { t: tCreate } = useTranslation('meetingCreate');
  const may = usePermission();
  const { currentUser } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const routerLocation = useLocation();
  const { returnToList } = useListReturn({ list: 'meetings' });
  const [pickedProject, setPickedProject] = useState<ProjectChoice | null>(null);
  const { create, update, addAttendee } = useMeetingMutations();
  const [members, setMembers] = useState<ComboboxOption[]>([]);
  const [guests, setGuests] = useState<string[]>([]);
  const [guestName, setGuestName] = useState('');
  const [minutes, setMinutes] = useState<NoteBlock[]>([]);
  const [minutesPending, setMinutesPending] = useState(false);
  const editorRef = useRef<MinutesEditorHandle>(null);
  const initialMinutesRef = useRef<NoteBlock[]>([]);
  const [savedMeetingId, setSavedMeetingId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const validate = useMemo(() => makeValidate(t), [t]);
  const form = useEntityForm<Values>({
    initialValues: { title: '', occurredAt: instantToZonedDatetimeLocal(new Date()), location: '', projectId: '' },
    validate, idPrefix: 'meeting-create', requiredFields: ['title'], module: 'meetings',
  });
  const title = form.fieldProps('title');
  const when = form.fieldProps('occurredAt');
  const location = form.fieldProps('location');
  const project = form.fieldProps('projectId');
  const normalizedGuest = guestName.trim().toLocaleLowerCase();
  const guestAlreadyAdded = normalizedGuest !== '' && guests.some((guest) => guest.trim().toLocaleLowerCase() === normalizedGuest);
  const dirty = form.isDirty || guestName.trim().length > 0 || guests.length > 0 || members.length > 0 || minutesPending;
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const guardLeave = useUnsavedChangesGuard({ dirty, guardHistory: true, onBlocked: (leave) => setPendingLeave(() => leave) });
  const onEditorReady = useCallback((blocks: NoteBlock[]) => { initialMinutesRef.current = structuredClone(blocks); setMinutes(blocks); }, []);
  const notifyError = (error: unknown, part: string) => {
    const { headline, detail } = classifyMutationError(error);
    toast(headline, `${part}: ${detail}`, 'warning');
  };
  const loadProfiles = useOrgProfilesLoader();
  const pickedKey = members.map((member) => member.value).sort().join(',');
  const selfId = currentUser?.id;
  const loadMembers = useCallback(async (): Promise<ComboboxOption[]> => {
    const picked = new Set(pickedKey ? pickedKey.split(',') : []);
    const profiles = await loadProfiles();
    return profiles.filter((profile) => profile.id !== selfId && !picked.has(profile.id))
      .map((profile) => personOption(profile));
  }, [loadProfiles, pickedKey, selfId]);
  // PM-10 start: the new meeting page mounts.
  useEffect(() => { safeTrack(() => trackJobStarted('PM-10')); }, []);
  const onSave = (event: React.FormEvent) => {
    event.preventDefault();
    void form.handleSubmit(async (values) => {
      const instant = zonedDatetimeLocalToInstant(values.occurredAt);
      if (!instant) return;
      let meetingId = savedMeetingId;
      if (!meetingId) {
        try {
          const meeting = await create.mutateAsync({
            title: values.title.trim(), occurred_at: instant.toISOString(),
            location: values.location.trim() || null, project_id: values.projectId || null,
          });
          meetingId = meeting.id;
          setSavedMeetingId(meetingId);
          safeTrack(() => trackJobDone('PM-10'));
        } catch (error) {
          notifyError(error, tCreate('createFailed', 'Meeting could not be created.'));
          return;
        }
      }
      const failedMembers: ComboboxOption[] = [];
      const failedGuests: string[] = [];
      let failedMinutes = false;
      const pendingGuest = guestName.trim();
      const submittedGuests = pendingGuest && !guests.some((guest) => guest.trim().toLocaleLowerCase() === pendingGuest.toLocaleLowerCase())
        ? [...guests, pendingGuest]
        : guests;
      // Members then guests, serially in pick order (insertion order is the display order); every one is attempted.
      for (const member of members) {
        try { await addAttendee.mutateAsync({ meetingId, identity: { profile_id: member.value } }); }
        catch { failedMembers.push(member); }
      }
      for (const name of submittedGuests) {
        try { await addAttendee.mutateAsync({ meetingId, identity: { display_name: name } }); }
        catch { failedGuests.push(name); }
      }
      const liveMinutes = editorRef.current?.getDocument() ?? minutes;
      const minutesChanged = minutesPending || JSON.stringify(liveMinutes) !== JSON.stringify(initialMinutesRef.current);
      if (minutesChanged) {
        try {
          await update.mutateAsync({ id: meetingId, patch: { notes: liveMinutes } });
          initialMinutesRef.current = structuredClone(liveMinutes);
          setMinutesPending(false);
        } catch { failedMinutes = true; }
      }
      setMembers(failedMembers);
      setGuests(failedGuests);
      if (pendingGuest) setGuestName('');
      if (failedMembers.length || failedGuests.length || failedMinutes) {
        setSaveError(true);
        return;
      }
      navigate(`/meetings/${meetingId}`, { replace: true, state: routerLocation.state });
      toast(t('meetings.toast.created', 'Meeting created'), values.title.trim(), 'success');
    });
  };

  if (!may('create', 'meeting')) return <ListState variant="empty" title={tCreate('denied', 'You do not have permission to create meetings.')} />;

  const submitBusy = form.isSubmitting || create.isPending;
  const barReason = !title.value.trim()
    ? tCreate('bar.enterTitle', 'Enter a meeting title first')
    : undefined;

  return <form onSubmit={onSave} className="mx-auto w-full max-w-[880px]">
    {/* The in-content Back action also guards an unsaved draft on phone. */}
    <BackBar label={t('meetingDetail.backToMeetings', 'Meetings')} phoneOnly onBack={() => guardLeave(() => returnToList())} />
    <div className="rounded-card border border-border bg-surface-canvas"><div className="space-y-6 p-4 sm:p-6">
      <FormCardTitle>{t('meetings.form.newTitle', 'New meeting')}</FormCardTitle>
    <section className="mb-4" aria-label={t('meetingDetail.form.sections.details', 'Details')}>
      <FormGrid className="grid-cols-2 sm:grid-cols-4">
        <TextField id={title.id} label={t('meetings.form.title.label', 'Title')} required placeholder={t('meetings.form.title.placeholder', 'e.g. Weekly site coordination')} value={title.value} onChange={title.onChange} onBlur={title.onBlur} error={title.error} fullWidth disabled={Boolean(savedMeetingId) || form.isSubmitting} />
        <DateField id={when.id} label={t('meetings.form.when.label', 'When')} value={when.value.slice(0, 10)} onChange={(day) => when.onChange(`${day}T${when.value.slice(11) || '09:00'}`)} onBlur={when.onBlur} error={when.error} disabled={Boolean(savedMeetingId) || form.isSubmitting} />
        <TextField label={tCreate('time', 'Time')} type="time" value={when.value.slice(11, 16)} onChange={(time) => when.onChange(`${when.value.slice(0, 10)}T${time}`)} onBlur={when.onBlur} disabled={Boolean(savedMeetingId) || form.isSubmitting} />
        <TextField id={location.id} label={t('meetings.form.location.label', 'Location')} placeholder={t('meetings.form.location.placeholder', 'e.g. Site office, Teams call')} value={location.value} onChange={location.onChange} onBlur={location.onBlur} disabled={Boolean(savedMeetingId) || form.isSubmitting} />
        <ProjectSearchField id={project.id} label={t('meetings.form.project.label', 'Project')} value={project.value} selected={pickedProject} onChange={(projectId, picked) => { setPickedProject(picked); project.onChange(projectId); }} noneLabel={t('meetings.form.project.none', 'No project')} disabled={Boolean(savedMeetingId) || form.isSubmitting} />
      </FormGrid>
    </section>
    {/* C9: the meeting does not exist until Save, so /action here could only remember a block and drop
        the line — the palette withholds the entry (the record's editor owns the real task flow). */}
    <section className="mb-4"><h2 className="mb-3 text-group font-semibold">{t('meetingDetail.attendees.title', 'Attendees')}</h2>
      <fieldset disabled={form.isSubmitting}>
      <ul className="mb-3 flex flex-col gap-1.5" data-testid="attendees-list">
        {members.map((member) => (
          <li key={member.value} className="flex items-center gap-2 text-sm">
            <span className="flex-1">{member.label}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              /* Tone only (A9): the removal is reversible (re-add the same person), so it keeps the
                 quiet ghost weight rather than a filled red control; it gains the destructive text
                 tone on hover so a pointer user reads it as a removal, never as a neutral action. */
              className="hover:text-destructive-text"
              aria-label={`${t('meetingDetail.attendees.remove', 'Remove attendee')}: ${member.label}`}
              onClick={() => setMembers((existing) => existing.filter((item) => item.value !== member.value))}
            >
              {t('meetingDetail.attendees.remove', 'Remove attendee')}
            </Button>
          </li>
        ))}
        {guests.map((guest, index) => (
          <li key={`${guest}-${index}`} className="flex items-center gap-2 text-sm">
            <span className="flex-1">
              {guest} <span className="text-muted-foreground">{t('meetingDetail.attendees.guestTag', 'Guest')}</span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="hover:text-destructive-text"
              aria-label={`${t('meetingDetail.attendees.remove', 'Remove attendee')}: ${guest}`}
              onClick={() => setGuests((existing) => existing.filter((_item, guestIndex) => guestIndex !== index))}
            >
              {t('meetingDetail.attendees.remove', 'Remove attendee')}
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1"><Combobox searchSurface="person-picker" module="meetings" label={t('meetingDetail.attendees.addMember', 'Add attendee')} value={null} onChange={(_value, option) => setMembers((existing) => [...existing, option])} loadOptions={loadMembers} placeholder={t('meetingDetail.attendees.addMemberPlaceholder', 'Pick an organisation member…')} noun={t('meetingDetail.attendees.memberNoun', 'member')} /></div>
        <div className="flex min-w-0 flex-1 items-end gap-2"><div className="min-w-0 flex-1"><TextField id="meeting-create-guest" label={t('meetingDetail.attendees.guestLabel', 'External guest')} value={guestName} onChange={setGuestName} /></div><Button type="button" variant="outline" disabled={!guestName.trim() || guestAlreadyAdded} onClick={() => { const next = guestName.trim(); if (!next || guests.some((guest) => guest.trim().toLocaleLowerCase() === next.toLocaleLowerCase())) return; setGuests((existing) => [...existing, next]); setGuestName(''); }}>{t('meetingDetail.attendees.addGuest', 'Add')}</Button></div>
        {guestAlreadyAdded && <p role="status" className="text-sm text-muted-foreground">{tCreate('duplicateGuest', 'This guest is already on the list.')}</p>}
      </div>
      </fieldset>
    </section>
    <section className="mb-4"><h2 className="mb-3 text-group font-semibold">{t('meetingDetail.minutes.title', 'Minutes')}</h2><Suspense fallback={<ListState variant="loading" rows={3} className="h-28 overflow-hidden" />}><MinutesEditor ref={editorRef} initialBlocks={[]} editable={!form.isSubmitting} tasksExternal onReady={onEditorReady} onChange={(blocks) => { setMinutes(blocks); setMinutesPending(true); }} onRequestAction={() => undefined} /></Suspense></section>
    {saveError && <p role="alert" className="mb-4 text-sm text-destructive-text">{tCreate('partialSaveFailed', 'Meeting saved, but some details were not saved. Save again to retry.')}</p>}
    </div>
    <FormBar placement="card"
      submitLabel={tCreate('save', 'Save meeting')}
      cancelLabel={tCreate('cancel', 'Cancel')}
      onCancel={() => guardLeave(() => returnToList())}
      disabled={submitBusy || Boolean(barReason)}
      loading={submitBusy}
      reason={submitBusy ? undefined : barReason}
    />
    </div>
    <UnsavedChangesDialog open={pendingLeave !== null} onDiscard={() => { const leave = pendingLeave; setPendingLeave(null); leave?.(); }} onKeepEditing={() => setPendingLeave(null)} />
  </form>;
};

export default MeetingCreate;
