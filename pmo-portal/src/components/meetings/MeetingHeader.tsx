import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { FieldError } from '@/src/components/blocks/form';
import { ProjectSelect, type ProjectsRead } from './MeetingProjectSelect';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { useMeetingMutations } from '@/src/hooks/useMeetings';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { formatClockTime, formatDay, instantToZonedDatetimeLocal, zonedDatetimeLocalToInstant } from '@/src/lib/format';
import type { MeetingWithRefs } from '@/src/lib/db/meetings';
import type { ProjectPickerOption } from '@/src/lib/db/projects';

interface HeaderDraft {
  title: string;
  occurredAt: string;
  location: string;
  projectId: string;
}

interface MeetingHeaderProps {
  meeting: MeetingWithRefs;
  projects: ProjectPickerOption[];
  projectsRead?: ProjectsRead;
  onEditingChange?: (editing: boolean) => void;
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
  projects,
  projectsRead,
  onEditingChange,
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
  const desktop = useIsDesktop(640);
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  useEffect(() => { onEditingChange?.(editing); }, [editing, onEditingChange]);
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

  // Keep the action with its fields on phones, outside the overflow menu.
  const headerAction = canEdit && editing ? (
    <span className="flex min-w-0 flex-col items-start gap-2">
      <span className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          data-testid="meeting-header-save"
          disabled={!headerDirty || update.isPending || !headerDraft.title.trim() || !zonedDatetimeLocalToInstant(headerDraft.occurredAt)}
          onClick={() => void saveHeader()}
        >
          <Icon name="check" />{tMeetingCreate('save', 'Save meeting')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          data-testid="meeting-header-cancel"
          onClick={() => { setHeaderDraft(serverDraft); setSaveError(null); setEditing(false); }}
        >
          <Icon name="x" />{tMeetingCreate('cancel', 'Cancel')}
        </Button>
      </span>
      <FieldError id="meeting-header-save-error">{saveError}</FieldError>
    </span>
  ) : canEdit && !meeting.archived_at ? (
    <Button
      variant="outline"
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
    <RecordHeader panelInset
      name={meeting.title}
      icon={(meeting.title.trim().charAt(0) || '•').toUpperCase()}
      status={meeting.archived_at
        ? <StatusPill variant="neutral">{tMeetings('pill.archived', 'Archived')}</StatusPill>
        : <StatusPill variant="violet">{t('meetingDetail.pill.meeting', 'Meeting')}</StatusPill>}
      statusBelowMetaOnMobile
      metaFullWidth={canEdit && editing}
      meta={<>
        {canEdit && editing ? (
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
            <TextField
              id="meeting-header-when"
              label={t('meetingDetail.form.when.label', 'When')}
              type="datetime-local"
              value={headerDraft.occurredAt}
              onChange={(value) => setHeaderDraft((draft) => ({ ...draft, occurredAt: value }))}
              error={!zonedDatetimeLocalToInstant(headerDraft.occurredAt)
                ? t('meetingDetail.form.errors.whenInvalid', 'Choose a valid date and a local time that exists.')
                : undefined}
            />
            <TextField
              id="meeting-header-location"
              label={t('meetingDetail.form.location.label', 'Location')}
              value={headerDraft.location}
              onChange={(value) => setHeaderDraft((draft) => ({ ...draft, location: value }))}
            />
            <ProjectSelect
              id="meeting-header-project"
              label={t('meetingDetail.form.project.label', 'Project')}
              noneLabel={t('meetingDetail.form.project.none', 'No project')}
              value={headerDraft.projectId}
              onChange={(value) => setHeaderDraft((draft) => ({ ...draft, projectId: value }))}
              projects={projects.map((item) => ({ value: item.id, label: projectDisplayName(item) }))}
              savedLabel={meeting.project && meeting.project.id === headerDraft.projectId ? projectDisplayName(meeting.project) : null}
              read={projectsRead}
            />
          </div>
        ) : (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{formatDay(meeting.occurred_at)}, {formatClockTime(new Date(meeting.occurred_at))}</span>
            {meeting.location && <span>{meeting.location}</span>}
            {meeting.project && (
              <Link
                to={`/projects/${meeting.project.id}`}
                className="text-primary-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                title={meeting.project.name}
              >
                {projectDisplayName(meeting.project)}
              </Link>
            )}
          </span>
        )}
        {!desktop && headerAction && <div className="mt-3">{headerAction}</div>}
      </>}
      primaryAction={desktop ? headerAction : undefined}
      menuItems={[
        ...(canArchive && !meeting.archived_at ? [{ key: 'archive', testId: 'meeting-archive', label: t('meetingDetail.archive', 'Archive'), onSelect: onArchive }] : []),
        ...(canDelete ? [{ key: 'delete', testId: 'meeting-delete', label: t('meetingDetail.delete', 'Delete'), onSelect: onDelete, danger: true }] : []),
      ]}
    />
  );
};

export default MeetingHeader;
