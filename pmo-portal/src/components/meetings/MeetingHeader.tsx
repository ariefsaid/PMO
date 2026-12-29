import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { FieldError } from '@/src/components/blocks/form';
import { ProjectSearchField, type ProjectChoice } from '@/src/components/projects/ProjectSearchField';
import { DateField, TextField, TimeField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { useMeetingMutations } from '@/src/hooks/useMeetings';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { formatDay, formatInstantTime, instantToZonedDatetimeLocal, zonedDatetimeLocalToInstant } from '@/src/lib/format';
import type { MeetingWithRefs } from '@/src/lib/db/meetings';

interface HeaderDraft {
  title: string;
  occurredAt: string;
  location: string;
  projectId: string;
}

interface MeetingHeaderProps {
  meeting: MeetingWithRefs;
  canEdit: boolean;
  canArchive: boolean;
  canDelete: boolean;
  onArchive: () => void;
  onRestore: () => void;
  restorePending: boolean;
  onDelete: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

const headerDraftFor = (meeting: MeetingWithRefs): HeaderDraft => ({
  title: meeting.title,
  occurredAt: instantToZonedDatetimeLocal(new Date(meeting.occurred_at)),
  location: meeting.location ?? '',
  projectId: meeting.project_id ?? '',
});

const sameHeaderDraft = (left: HeaderDraft, right: HeaderDraft): boolean =>
  left.title === right.title && left.occurredAt === right.occurredAt &&
  left.location === right.location && left.projectId === right.projectId;

const MeetingHeader: React.FC<MeetingHeaderProps> = ({
  meeting,
  canEdit,
  canArchive,
  canDelete,
  onArchive,
  onRestore,
  restorePending,
  onDelete,
  onDirtyChange,
}) => {
  const { t } = useTranslation();
  const { t: tMeetingCreate } = useTranslation('meetingCreate');
  const { t: tMeetings } = useTranslation('meetings');
  const { toast } = useToast();
  const { update } = useMeetingMutations();
  const [headerDraft, setHeaderDraft] = useState(() => headerDraftFor(meeting));
  const [saveError, setSaveError] = useState<string | null>(null);
  // Facts first: the edit form opens from one action, never as the header's resting state.
  const [editing, setEditing] = useState(false);
  const [pickedProject, setPickedProject] = useState<ProjectChoice | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const headerDraftRef = useRef(headerDraft);
  headerDraftRef.current = headerDraft;
  const syncedHeaderRef = useRef<{ meetingId: string; draft: HeaderDraft } | null>(null);

  useEffect(() => {
    const serverDraft = headerDraftFor(meeting);
    const synced = syncedHeaderRef.current;
    const edited = synced?.meetingId === meeting.id && !sameHeaderDraft(headerDraftRef.current, synced.draft);
    syncedHeaderRef.current = { meetingId: meeting.id, draft: serverDraft };
    if (!edited) setHeaderDraft(serverDraft);
  }, [meeting]);

  const serverDraft = headerDraftFor(meeting);
  const headerDirty = !sameHeaderDraft(headerDraft, serverDraft);
  useEffect(() => onDirtyChange(headerDirty), [headerDirty, onDirtyChange]);

  const [whenDay, whenTime = ''] = headerDraft.occurredAt.split('T');

  const saveHeader = async () => {
    const instant = zonedDatetimeLocalToInstant(headerDraft.occurredAt);
    if (!instant || !headerDraft.title.trim()) return;
    const savedDraft = {
      ...headerDraft,
      title: headerDraft.title.trim(),
      occurredAt: instantToZonedDatetimeLocal(instant),
      location: headerDraft.location.trim(),
    };
    try {
      await update.mutateAsync({ id: meeting.id, patch: {
        title: savedDraft.title,
        occurred_at: instant.toISOString(),
        location: savedDraft.location || null,
        project_id: headerDraft.projectId || null,
      } });
      syncedHeaderRef.current = { meetingId: meeting.id, draft: savedDraft };
      setHeaderDraft(savedDraft);
      setSaveError(null);
      setEditing(false);
      toast(t('meetingDetail.toast.updated', 'Meeting updated'), savedDraft.title, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setSaveError(detail ? joinSentences(headline, detail) : headline);
      toast(headline, detail, 'warning');
    }
  };

  // The primary stays available on phones; cancel and save errors stay with the fields.
  const headerAction = canEdit && editing ? (
    <Button
      variant="primary"
      size="sm"
      data-testid="meeting-header-save"
      disabled={!headerDirty || update.isPending || !headerDraft.title.trim() || !zonedDatetimeLocalToInstant(headerDraft.occurredAt)}
      onClick={() => void saveHeader()}
    >
      <Icon name="check" />{tMeetingCreate('save', 'Save meeting')}
    </Button>
  ) : canEdit && !meeting.archived_at ? (
    <Button
      variant="primary"
      size="sm"
      ref={editButton}
      data-testid="meeting-header-edit"
      onClick={() => setEditing(true)}
    >
      <Icon name="pencil" />{tMeetings('editDetails', 'Edit details')}
    </Button>
  ) : canArchive && meeting.archived_at ? (
    <Button
      variant="primary"
      size="sm"
      data-testid="meeting-restore"
      disabled={restorePending}
      onClick={onRestore}
    >
      <Icon name="refresh" />
      {restorePending
        ? tMeetings('actions.restoring', 'Restoring…')
        : tMeetings('actions.restore', 'Restore')}
    </Button>
  ) : undefined;

  return (
    <RecordHeader panelInset showAllStats dockPrimaryOnMobile statusNoShrinkOnMobile
      name={meeting.title}
      icon={(meeting.title.trim().charAt(0) || '•').toUpperCase()}
      status={meeting.archived_at
        ? <StatusPill variant="neutral">{tMeetings('pill.archived', 'Archived')}</StatusPill>
        : <StatusPill variant="violet">{t('meetingDetail.pill.meeting', 'Meeting')}</StatusPill>}
      metaFullWidth={canEdit && editing}
      meta={canEdit && editing ? (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              id="meeting-header-title"
              autoFocus
              label={t('meetingDetail.form.title.label', 'Title')}
              required
              value={headerDraft.title}
              onChange={(value) => setHeaderDraft((draft) => ({ ...draft, title: value }))}
              error={!headerDraft.title.trim() ? t('meetingDetail.form.errors.titleRequired', 'Meeting title is required.') : undefined}
            />
            <div className="grid grid-cols-2 gap-3">
              <DateField
                id="meeting-header-when"
                label={t('meetingDetail.form.when.label', 'When')}
                value={whenDay}
                onChange={(day) => setHeaderDraft((draft) => ({ ...draft, occurredAt: `${day}T${draft.occurredAt.split('T')[1] ?? ''}` }))}
                error={!zonedDatetimeLocalToInstant(headerDraft.occurredAt) ? t('meetingDetail.form.errors.whenInvalid', 'Choose a valid date and a local time that exists.') : undefined}
              />
              <TimeField
                id="meeting-header-time"
                label={tMeetingCreate('time', 'Time')}
                value={whenTime}
                onChange={(time) => setHeaderDraft((draft) => ({ ...draft, occurredAt: `${draft.occurredAt.split('T')[0]}T${time}` }))}
              />
            </div>
            <TextField id="meeting-header-location" label={t('meetingDetail.form.location.label', 'Location')} value={headerDraft.location} onChange={(value) => setHeaderDraft((draft) => ({ ...draft, location: value }))} />
            <ProjectSearchField id="meeting-header-project" label={t('meetingDetail.form.project.label', 'Project')} value={headerDraft.projectId} selected={headerDraft.projectId === meeting.project_id ? meeting.project : pickedProject} onChange={(projectId, project) => { setPickedProject(project); setHeaderDraft((draft) => ({ ...draft, projectId })); }} noneLabel={t('meetingDetail.form.project.none', 'No project')} />
            <div className="sm:col-span-2">
              <Button variant="ghost" size="sm" data-testid="meeting-header-cancel" onClick={() => { setHeaderDraft(serverDraft); setSaveError(null); setEditing(false); }}><Icon name="x" />{tMeetingCreate('cancel', 'Cancel')}</Button>
              <FieldError id="meeting-header-save-error">{saveError}</FieldError>
            </div>
          </div>
      ) : undefined}
      stats={canEdit && editing ? undefined : [
        { label: t('meetingDetail.form.when.label', 'When'), value: `${formatDay(meeting.occurred_at)}, ${formatInstantTime(meeting.occurred_at)}` },
        ...(meeting.location ? [{ label: t('meetingDetail.form.location.label', 'Location'), value: meeting.location }] : []),
        ...(meeting.project ? [{ label: t('meetingDetail.form.project.label', 'Project'), value: <Link to={`/projects/${meeting.project.id}`} className="text-primary-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" title={meeting.project.name}>{projectDisplayName(meeting.project)}</Link> }] : []),
      ]}
      primaryAction={headerAction}
      menuItems={[
        ...(canArchive && !meeting.archived_at ? [{ key: 'archive', testId: 'meeting-archive', label: t('meetingDetail.archive', 'Archive'), onSelect: onArchive }] : []),
        ...(canDelete ? [{ key: 'delete', testId: 'meeting-delete', label: t('meetingDetail.delete', 'Delete'), onSelect: onDelete, danger: true }] : []),
      ]}
    />
  );
};

export default MeetingHeader;
