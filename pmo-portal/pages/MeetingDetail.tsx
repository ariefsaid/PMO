import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { ConfirmDialog, UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import ActionItemModal from '@/src/components/meetings/ActionItemModal';
import MeetingAttendees from '@/src/components/meetings/MeetingAttendees';
import MeetingHeader from '@/src/components/meetings/MeetingHeader';
import MeetingMinutes, { type MeetingMinutesHandle } from '@/src/components/meetings/MeetingMinutes';
import MeetingSharing from '@/src/components/meetings/MeetingSharing';
import { MeetingActionItemsList } from './MeetingActionItemsList';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useListReturn } from '@/src/hooks/useListReturn';
import {
  useMeeting,
  useMeetingAttendees,
  useMeetingGrants,
  useMeetingActionItems,
  useMeetingMutations,
} from '@/src/hooks/useMeetings';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { routeTaskWrite } from '@/src/lib/adapterSeam/ownershipCache';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';

/**
 * MeetingDetail — the routable `/meetings/:id` record page (#526).
 *
 * The route owns record reads, navigation and mutation sequencing. Editing workflows live in
 * focused meeting components; the minutes editor remains lazy-loaded by MeetingMinutes.
 */
const MeetingDetail: React.FC = () => {
  const { t } = useTranslation(['common', 'meetings']);
  const { t: tMeetings } = useTranslation('meetings');
  const { meetingId, tab: tabParam } = useParams<{ meetingId: string; tab?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const hashTaskId = location.hash.startsWith('#task-') ? location.hash.slice('#task-'.length) : null;
  useEffect(() => {
    if (!hashTaskId) return;
    void navigate(`/tasks/${encodeURIComponent(hashTaskId)}`, { replace: true });
  }, [hashTaskId, navigate]);
  const may = usePermission();
  const { toast } = useToast();
  const { currentUser } = useAuth();
  const currentUserId = currentUser?.id ?? null;

  const query = useMeeting(meetingId);
  const afterFirstData = useAfterFirstData();
  const secondaryReady = afterFirstData && !query.isPending && Boolean(query.data);
  const attendeesQuery = useMeetingAttendees(meetingId, secondaryReady);
  const grantsQuery = useMeetingGrants(meetingId, secondaryReady);
  const actionItemsQuery = useMeetingActionItems(meetingId, secondaryReady);
  const [headerEditing, setHeaderEditing] = useState(false);
  const projectsQuery = useProjectPickerOptions(headerEditing);
  const projects = projectsQuery.data;
  const { archive, restore, remove, createActionItem } = useMeetingMutations();
  const meeting = query.data ?? null;
  const minutesRef = useRef<MeetingMinutesHandle>(null);
  const [headerDirty, setHeaderDirty] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionLine, setActionLine] = useState<string | null>(null);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);

  const backLabel = t('meetingDetail.backToMeetings', 'Meetings');
  const { returnToList } = useListReturn({ list: 'meetings' });
  const goBack = () => {
    const leave = minutesRef.current?.guardLeave;
    if (leave) leave(returnToList);
    else returnToList();
  };

  const onMutationError = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    toast(headline, detail, 'warning');
    return detail ? joinSentences(headline, detail) : headline;
  };

  if (query.isPending) {
    return (
      <>
        <BackBar label={backLabel} phoneOnly onBack={goBack} />
        <div data-testid="meeting-loading"><ListState variant="loading" shape="detail" rows={5} /></div>
      </>
    );
  }

  if (query.isError) {
    return (
      <>
        <BackBar label={backLabel} phoneOnly onBack={goBack} />
        <ListState
          variant="error"
          title={t('meetingDetail.error.title', "Couldn't load meeting")}
          sub={t('meetingDetail.error.sub', 'Something went wrong fetching this meeting.')}
          onRetry={() => query.refetch()}
        />
      </>
    );
  }

  if (!meeting) {
    return (
      <>
        <div data-testid="meeting-not-found">
          <ListState
            variant="empty"
            framed
            action={{ label: t('common:shell.backBar.label', 'Back to {{label}}', { label: backLabel }), onClick: goBack }}
            icon="cal"
            title={t('meetingDetail.notFound.title', 'Meeting not found')}
            sub={t(
              'meetingDetail.notFound.sub',
              "This meeting either doesn't exist or isn't shared with you. Ask an attendee or its author to share it.",
            )}
          />
        </div>
      </>
    );
  }

  const canEdit = may('edit', 'meeting', {
    currentUserId,
    record: { created_by_id: meeting.created_by_id },
  });
  const canArchive = may('archive', 'meeting', {
    currentUserId,
    record: { created_by_id: meeting.created_by_id },
  });
  const canDelete = may('delete', 'meeting');
  const tasksExternal = routeTaskWrite(meeting.project_id ?? undefined) === 'external';
  const actionItems = actionItemsQuery.isError ? [] : (actionItemsQuery.data ?? []); // the list below owns the error state

  const onArchiveConfirm = async () => {
    try {
      await archive.mutateAsync(meeting.id);
      toast(t('meetingDetail.toast.archived', 'Meeting archived'), meeting.title, 'success');
      setArchiveOpen(false);
      returnToList();
    } catch (err) {
      onMutationError(err);
    }
  };

  const onDeleteConfirm = async () => {
    try {
      await remove.mutateAsync(meeting.id);
      toast(t('meetingDetail.toast.deleted', 'Meeting deleted'), meeting.title, 'success');
      setDeleteError(null);
      setDeleteOpen(false);
      returnToList();
    } catch (err) {
      setDeleteError(onMutationError(err));
    }
  };

  const onRestore = async () => {
    try {
      await restore.mutateAsync(meeting.id);
      toast(tMeetings('toast.restored', 'Meeting restored'), meeting.title, 'success');
    } catch (err) {
      onMutationError(err);
    }
  };

  const onCreateActionItem = async (input: { name: string; assigneeId: string; endDate: string }) => {
    const finalName = input.name.trim() || t('meetingDetail.action.placeholderName', 'Untitled action');
    const created = await createActionItem.mutateAsync({
      meetingId: meeting.id,
      projectId: meeting.project_id,
      name: finalName,
      assigneeId: input.assigneeId || null,
      endDate: input.endDate || null,
    });
    minutesRef.current?.insertActionItem(created.id);
    toast(t('meetingDetail.toast.actionCreated', 'Action item created'), finalName, 'success');
    setActionLine(null);
  };

  // The minutes and the action items are the two things people work here (rule 6, one per section).
  type MeetingTab = 'minutes' | 'actionitems';
  const tabs: { value: MeetingTab; label: string; count?: number }[] = [
    { value: 'minutes', label: t('meetings:record.tabs.minutes', 'Minutes') },
    { value: 'actionitems', label: t('meetingDetail.actionItems.title', 'Action items'), count: actionItemsQuery.isPending || actionItemsQuery.isError ? undefined : actionItems.length },
  ];
  const knownTab: MeetingTab = tabs.some((item) => item.value === tabParam) ? (tabParam as MeetingTab) : 'minutes';
  const goTab = (next: string) => navigate(`/meetings/${meeting.id}${next === 'minutes' ? '' : `/${next}`}`);

  return (
    <div data-first-content="ready">
    <RecordShell
      parentInBreadcrumb
      trail={[{ label: tMeetings('title', 'Meetings'), href: '/meetings' }, { label: meeting.title }]}
      back={{ label: backLabel, onBack: goBack, testId: 'mobile-back-bar', className: 'hidden max-[920px]:block' }}
      header={
      <MeetingHeader
        meeting={meeting}
        projects={projects ?? []}
        projectsRead={projectsQuery}
        onEditingChange={setHeaderEditing}
        canEdit={canEdit}
        canArchive={canArchive}
        canDelete={canDelete}
        onArchive={() => setArchiveOpen(true)}
        onRestore={() => void onRestore()}
        restorePending={restore.isPending}
        onDelete={() => { setDeleteError(null); setDeleteOpen(true); }}
        onDirtyChange={setHeaderDirty}
      />}
      items={tabs}
      value={knownTab}
      onChange={goTab}
      ariaLabel={t('meetings:record.tabs.label', 'Meeting sections')}
      idBase="meeting-detail"
    >
      <div
        role="tabpanel"
        id={tabPanelId('meeting-detail', knownTab)}
        aria-labelledby={tabId('meeting-detail', knownTab)}
        data-testid={`meeting-tabpanel-${knownTab}`}
        className="pt-4 md:pt-6"
      >
      <div hidden={knownTab !== 'minutes'}>
        <MeetingMinutes
          ref={minutesRef}
          meeting={meeting}
          canEdit={canEdit}
          tasksExternal={tasksExternal}
          additionalDirty={headerDirty}
          onBlockedLeave={(leave) => setPendingLeave(() => leave)}
          onRequestAction={setActionLine}
        />
      </div>

      {/* The tasks minuted out of this meeting, on the shared list block (#3278): search, filters,
          Group, Columns, export and the pager; a row opens its task where it has one. */}
      {knownTab === 'actionitems' && (
        <MeetingActionItemsList
          rows={actionItems}
          query={actionItemsQuery}
          primaryAction={canEdit && !tasksExternal ? (
            <Button variant="outline" size="sm" onClick={() => setActionLine('')}>{t('meetings:addActionItem', 'Add action item')}</Button>
          ) : undefined}
        />
      )}

      {knownTab === 'minutes' && <MeetingAttendees
        meetingId={meeting.id}
        canEdit={canEdit}
        attendeesQuery={attendeesQuery}
        onError={onMutationError}
      />}
      </div>

      <MeetingSharing
        meetingId={meeting.id}
        meetingAuthorId={meeting.created_by_id}
        currentUserId={currentUserId}
        projectManager={meeting.project?.pm ?? null}
        attendeesQuery={attendeesQuery}
        grantsQuery={grantsQuery}
        onError={onMutationError}
      />

      {actionLine !== null && (
        <ActionItemModal
          initialName={actionLine.trim()}
          projectName={meeting.project ? projectDisplayName(meeting.project) : null}
          onClose={() => setActionLine(null)}
          onCreate={onCreateActionItem}
          onError={onMutationError}
        />
      )}

      <ConfirmDialog
        open={archiveOpen}
        tone="default"
        title={t('meetingDetail.confirm.archiveTitle', 'Archive meeting?')}
        description={t(
          'meetingDetail.confirm.archiveDescription',
          'It will be hidden from the default list. Its minutes, attendees and action items stay intact.',
        )}
        confirmLabel={t('meetingDetail.confirm.archiveConfirm', 'Archive meeting')}
        loading={archive.isPending}
        onConfirm={onArchiveConfirm}
        onCancel={() => setArchiveOpen(false)}
      />

      <ConfirmDialog
        open={deleteOpen}
        tone="destructive"
        title={t('meetingDetail.confirm.deleteTitle', 'Delete meeting?')}
        description={t(
          'meetingDetail.confirm.deleteDescription',
          'This permanently removes the meeting and its minutes. A meeting whose action items still exist as tasks cannot be deleted; archive it instead.',
        )}
        confirmLabel={t('meetingDetail.confirm.deleteConfirm', 'Delete meeting')}
        loading={remove.isPending}
        error={deleteError}
        onConfirm={onDeleteConfirm}
        onCancel={() => { setDeleteOpen(false); setDeleteError(null); }}
      />

      <UnsavedChangesDialog
        open={pendingLeave !== null}
        onDiscard={() => {
          const leave = pendingLeave;
          setPendingLeave(null);
          leave?.();
        }}
        onKeepEditing={() => setPendingLeave(null)}
      />
    </RecordShell>
    </div>
  );
};

export default MeetingDetail;
