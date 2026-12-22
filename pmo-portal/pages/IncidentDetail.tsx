import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { IncidentTaskLink } from '@/components/IncidentTaskLink';
import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { ProjectNameLink } from '@/src/components/blocks/ProjectNameLink';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { RecordHolderLine, type RecordHolderLineProps } from '@/src/components/templates/RecordHolderLine';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { RecordDateActivity } from '@/src/components/blocks/ActivityPanel';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import { usePermission } from '@/src/auth/usePermission';
import { can } from '@/src/auth/policy';
import { isLightAccount } from '@/src/auth/lightAccount';
import { useIncident, useIncidentMutations, useIncidentFiles, useIncidentEvidenceMutations, useAssigneeOptions, useSupervisorMayTask } from '@/src/hooks/useIncidents';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useProjectOptions } from '@/src/hooks/useFkOptions';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { severityVariant } from '@/src/lib/status/statusVariants';
import { statusLabel } from '@/src/lib/status/statusMap';
import { NEXT_STATUS, transitionCopy as getTransitionCopy, severityLabel, type AdvanceStatus } from '@/src/lib/incidents/transitions';
import type { IncidentInput } from '@/src/lib/db/incidents';
import { formatDay } from '@/src/lib/format';
import { isIncidentOverdue } from '@/src/lib/incidents/overdue';
import { IncidentFormModal } from '@/components/IncidentFormModal';
import { IncidentCloseDialog } from '@/components/IncidentCloseDialog';
import { IncidentEvidence } from '@/components/IncidentEvidence';
import { IncidentTasks } from '@/components/IncidentTasks';
import { IncidentRootCause } from '@/components/IncidentRootCause';

/**
 * IncidentDetail — the routable `/incidents/:id` record page (CW-4a).
 *
 * Fixes the audit's "Incidents is a dead-end": an Engineer can File an incident, and now anyone
 * with read access can OPEN it to a real detail page to track and (managers) close it. Modeled on
 * the transactional record pattern (ProcurementDetails): the shared `RecordHeader` (page variant —
 * icon + type + severity/status pills via the CW-2 registry + the role-allowed header actions),
 * a `BackBar` "Back to Incidents", and read-only field sections with edit-in-modal. RLS is the
 * enforcement authority; `can()` (via `usePermission`) gates the affordances for clarity only.
 */
const IncidentDetail: React.FC = () => {
  const { incidentId, tab: tabParam } = useParams<{ incidentId: string; tab?: string }>();
  const navigate = useNavigate();
  const { t: tStatus } = useTranslation('status');
  const { t } = useTranslation('incidents');
  const may = usePermission();
  const { toast } = useToast();

  const query = useIncident(incidentId);
  const { update, transition } = useIncidentMutations();
  const { makeTask, addTask, saveRootCause } = useIncidentEvidenceMutations();
  const { currentUser } = useAuth();
  const { realRole, effectiveRole } = useEffectiveRole();
  const files = useIncidentFiles(incidentId);
  const { data: assigneeOptions } = useAssigneeOptions();
  // The project's work orders name the issue's own work order; an issue with none reads no list.
  const workOrders = useProjectWorkOrders(query.data?.work_order_id ? query.data.project_id ?? '' : '');
  // Project FK options (cached, org-scoped) resolve the linked project's display name for the
  // click-to-open link (ADR-0028). org_id is never threaded — RLS scopes the list.
  const { data: projectOptions } = useProjectOptions();

  const [editOpen, setEditOpen] = useState(false);
  const [rootCauseOpen, setRootCauseOpen] = useState(false);
  const [transitionTo, setTransitionTo] = useState<AdvanceStatus | null>(null);

  // Manager-only investigate/close + edit (FE clarity projection; the incident_reports RLS
  // role gate is the real authority — a non-manager attempt is rejected/hidden server-side).
  const canEdit = may('edit', 'incident');
  const canTransition = may('transition', 'incidentClose');

  // The person in charge may move their own issue forward (status, note, photos) — the database limits them to that.
  const isAssignee = Boolean(currentUser?.id && query.data?.assignee_id === currentUser.id);
  const reporterMayFollowUp = Boolean(currentUser?.id && query.data?.reported_by === currentUser.id
    && query.data?.status !== 'Closed' && !isLightAccount(currentUser) && realRole === effectiveRole);
  const canMakeTask = canEdit;
  // The Site Supervisor job role adds tasks to an issue on a work order it supervises (add_task_to_incident, 2041).
  const supervisorMayTask = useSupervisorMayTask(query.data?.id, !canEdit && currentUser?.built_in_role === 'site_supervisor'
    && realRole === effectiveRole);
  // The root cause may be written by a manager or the person in charge (the issue guard decides).
  const canEditRootCause = canEdit || isAssignee || reporterMayFollowUp;

  const goBack = () => navigate('/incidents');

  // ── Loading ───────────────────────────────────────────────────────────────
  if (query.isPending) {
    return (
      <>
        <BackBar label={t('title', 'Incidents')} phoneOnly onBack={goBack} />
        <div data-testid="incident-loading">
          <ListState variant="loading" shape="detail" rows={5} />
        </div>
      </>
    );
  }

  // ── Error (a genuine transient failure — offer Retry) ─────────────────────
  if (query.isError) {
    return (
      <>
        <BackBar label={t('title', 'Incidents')} phoneOnly onBack={goBack} />
        <ListState
          variant="error"
          title={t('detail.errorTitle', 'Incident could not be loaded.')}
          sub={t('detail.errorSub', 'Something went wrong fetching the incident report.')}
          onRetry={() => query.refetch()}
        />
      </>
    );
  }

  // ── Not found / no access — a calm empty state (RLS scoped it out, or a bad id) ──
  const incident = query.data;
  if (!incident) {
    return (
      <>
        <BackBar label={t('title', 'Incidents')} phoneOnly onBack={goBack} />
        <div data-testid="incident-not-found">
          <ListState
            variant="empty"
            icon="alert"
            title={t('detail.notFoundTitle', 'Incident not found')}
            sub={t('detail.notFoundSub', "This incident either doesn't exist or isn't visible to you. Return to the register to find it.")}
          />
        </div>
      </>
    );
  }

  const next = NEXT_STATUS[incident.status];
  const overdue = isIncidentOverdue(incident);
  const assigneeName = incident.assignee_id ? assigneeOptions?.find((o) => o.value === incident.assignee_id)?.label ?? '…' : null;
  const workOrder = incident.work_order_id ? workOrders.data?.find((w) => w.id === incident.work_order_id) : null;
  // No link, no project to read from, pending, failed and answered-without-it are different words.
  const recovery = lookupRecovery(workOrders);
  const workOrderValue = !incident.work_order_id ? '—'
    : workOrder ? (workOrder.wo_number ?? workOrder.title)
    : !incident.project_id ? t('detail.workOrderUnavailable', 'Work order unavailable')
    : recovery.visible ? (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span role="status">{recovery.retrying ? t('detail.workOrderLoading', 'Loading work order…') : t('detail.workOrderUnavailable', 'Work order unavailable')}</span>
        <Button variant="outline" size="sm" {...recovery.button}>
          {t('detail.workOrderRetry', 'Retry work order')}
        </Button>
      </span>
    )
    : workOrders.isPending ? t('detail.workOrderLoading', 'Loading work order…')
    : t('detail.workOrderNotFound', 'Work order not found');
  const canAddEvidence = canEdit || isAssignee || Boolean(currentUser?.id && incident.reported_by === currentUser.id);
  // The roles the closing rule allows (policy `incidentClose.transition`), named for the reader.
  const roleWords: Record<string, string> = {
    'Project Manager': t('nextSteps.rolePm', 'Project Manager'), Executive: t('nextSteps.roleExecutive', 'Executive'), Admin: t('nextSteps.roleAdmin', 'Admin'),
  };
  const closerNames = (['Project Manager', 'Executive', 'Admin'] as const).filter((r) => can('transition', 'incidentClose', { realRole: r })).map((r) => roleWords[r]);
  const closerRoles = closerNames.length > 1 ? `${closerNames.slice(0, -1).join(', ')} ${t('nextSteps.and', 'and')} ${closerNames[closerNames.length - 1]}` : (closerNames[0] ?? '');
  const transitionCopy = transitionTo ? getTransitionCopy(t, transitionTo) : null;

  // Resolve the linked project's name from the cached FK options (falls back to a generic
  // label until the list loads — the link still targets the correct /projects/:id).
  const linkedProjectName = incident.project_id
    ? projectOptions?.find((o) => o.value === incident.project_id)?.label ?? t('detail.viewProject', 'View project')
    : null;

  const onMutationError = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    toast(headline, detail, 'warning');
  };

  const onTransitionConfirm = async () => {
    if (!transitionTo) return;
    try {
      await transition.mutateAsync({ id: incident.id, status: transitionTo });
      toast(
        transitionTo === 'Closed' ? t('toast.closed', 'Incident closed') : t('toast.started', 'Investigation started'),
        incident.type,
        'success',
      );
      setTransitionTo(null);
    } catch (err) {
      onMutationError(err);
    }
  };

  const onCloseWithProof = async (note: string) => {
    await transition.mutateAsync({ id: incident.id, status: 'Closed', ...(note.trim() ? { closeNote: note.trim() } : {}) });
    toast(t('toast.closed', 'Incident closed'), incident.type, 'success');
    setTransitionTo(null);
  };

  const taskLines = incident.incident_tasks ?? [];
  const showTaskList = taskLines.length > 0;
  // The form that takes a name, a person and a day is there from the start, not only once a first task exists.
  const canAddTask = may('act', 'incident', {record: {project_id: incident.project_id, status: incident.status, mayTaskIssue: supervisorMayTask, reporterMayFollowUp, viewOnly: realRole !== effectiveRole}});

  const onMakeTask = async () => {
    try {
      await makeTask.mutateAsync(incident.id);
      toast(t('toast.taskMade', 'Task created'), incident.type, 'success');
    } catch (err) {
      onMutationError(err);
    }
  };

  // Three things people work on an issue: the case itself, its tasks and the photo evidence (rule 10).
  type IncidentTab = 'overview' | 'tasks' | 'photos';
  const tabs: { value: IncidentTab; label: string; count?: number }[] = [
    { value: 'overview', label: t('detail.tabs.overview', 'Overview') },
    // Offered exactly when the page offered the card before: there are tasks, or this person can add one.
    ...(showTaskList || canAddTask ? [{ value: 'tasks' as const, label: t('tasks.heading', 'Tasks'), count: taskLines.length }] : []),
    { value: 'photos', label: t('detail.photos', 'Photos'), count: (files.data ?? []).length },
  ];
  const knownTab: IncidentTab = tabs.some((item) => item.value === tabParam) ? (tabParam as IncidentTab) : 'overview';
  const goTab = (next: string) => navigate(`/incidents/${incident.id}${next === 'overview' ? '' : `/${next}`}`);
  const showNextAction = Boolean((canTransition || isAssignee) && next);
  // Held line: the person in charge holds an open issue. A closed issue is held by no one.
  const assigneeLoading = Boolean(incident.assignee_id) && assigneeOptions === undefined;
  let holderProps: RecordHolderLineProps = {};
  if (incident.status !== 'Closed') {
    const nextStep = incident.action
      ? `${incident.action}.`
      : incident.status === 'Open' ? t('holder.nextOpen', 'the person in charge starts looking into it.') : t('holder.nextInvestigating', 'the person in charge fixes it and closes it.');
    holderProps = assigneeLoading ? { state: 'loading' }
      : {
        holder: assigneeName ?? undefined,
        unavailable: assigneeName ? undefined : t('holder.nobody', 'Nobody is in charge yet.'),
        next: nextStep,
        // Who can close comes from the policy, never from a fixed list.
        whoCanAct: showNextAction ? undefined : closerRoles,
      };
  }
  const showRootAction = canEditRootCause && !incident.root_cause && !rootCauseOpen;

  return (
    <RecordShell
      headerCard
      sidePanel={<RecordDateActivity title={t('recordActivity.title')} description={t('recordActivity.description')} label={t('recordActivity.reported')} date={formatDay(incident.incident_date)} />}
      parentInBreadcrumb
      backOnPhone
      trail={[{ label: t('title', 'Incidents'), href: '/incidents' }, { label: t(`type.${incident.type}`, incident.type) }]}
      back={{ label: t('title', 'Incidents'), onBack: goBack, testId: 'mobile-back-bar', className: 'hidden max-[920px]:block' }}
      header={<RecordHeader
        statusBelowMetaOnMobile
        name={t(`type.${incident.type}`, incident.type)}
        iconColor="hsl(var(--primary-text))"
        icon={<Icon name="alert" />}
        status={
          <span className="flex items-center gap-2" data-testid="incident-pills" data-status={incident.status}>
            <StatusPill variant={severityVariant(incident.severity)}>{severityLabel(t, incident.severity)}</StatusPill>
            <StatusPill record="incident" state={incident.status} />
            {overdue && <StatusPill variant="lost">{t('overdue', 'Overdue')}</StatusPill>}
          </span>
        }
        dockPrimaryOnMobile mobilePrimaryHidden={editOpen || transitionTo !== null}
        primaryAction={showNextAction && next
          ? <Button variant="primary" size="sm" data-testid="incident-advance" onClick={() => setTransitionTo(next)}><Icon name="check" />{getTransitionCopy(t, next).menu}</Button>
          : showRootAction ? <Button variant="primary" size="sm" data-testid="incident-root-cause-add" onClick={() => setRootCauseOpen(true)}><Icon name="plus" />{t('rootCause.add', 'Record the root cause')}</Button> : undefined}
        meta={<span className="tabular">{t('reported', 'Reported {{date}}', { date: formatDay(incident.incident_date) })}</span>}
        holder={<RecordHolderLine {...holderProps} />}
        showAllStats
        stats={[
          { label: t('form.project', 'Project'), value: incident.project_id ? <ProjectNameLink projectId={incident.project_id} name={linkedProjectName} /> : '—' },
          { label: t('col.location', 'Location'), value: incident.location || '—' },
          { label: t('form.assignee', 'Person in charge'), value: assigneeName ?? '—' },
          { label: t('form.due', 'Fix by'), value: incident.due_at ? formatDay(incident.due_at) : '—' },
        ]}
        menuItems={[
          ...(showNextAction && showRootAction ? [{ key: 'root', label: t('rootCause.add', 'Record the root cause'), testId: 'incident-root-cause-add', onSelect: () => setRootCauseOpen(true) }] : []),
          ...(canEdit ? [{ key: 'edit', label: t('action.edit', 'Edit'), testId: 'incident-edit', onSelect: () => setEditOpen(true) }] : []),
        ]}
      />}
      items={tabs}
      value={knownTab}
      onChange={goTab}
      ariaLabel={t('detail.tabs.label', 'Issue sections')}
      idBase="incident-detail"
    >
      <RecordStack>
      {(showNextAction || incident.status !== 'Closed') && (
        <RecordSection subline={t('recordFrame.next', 'The next step and who can close this issue.')} title={showNextAction ? t('action.next', 'Next action') : t('nextSteps.title', 'What happens next')}>
      {incident.status !== 'Closed' && (
        <div role="status" data-testid="incident-next-steps" className={showNextAction ? 'mt-4 space-y-1 text-control' : 'space-y-1 text-control'}>
          {showNextAction && <div className="font-semibold">{t('nextSteps.title', 'What happens next')}</div>}
          <p>
            {assigneeName
              ? t('nextSteps.inCharge', { defaultValue: 'Person in charge: {{name}}.', name: assigneeName })
              : t('nextSteps.nobody', 'Nobody is in charge yet. The project manager picks the person in charge.')}
          </p>
          <p>
            {incident.action
              ? t('nextSteps.next', { defaultValue: 'Next: {{action}}.', action: incident.action })
              : incident.status === 'Open'
                ? t('nextSteps.nextOpen', 'Next: the person in charge starts looking into it.')
                : t('nextSteps.nextInvestigating', 'Next: the person in charge fixes it and closes it.')}
          </p>
          <p className="text-muted-foreground">
            {t('nextSteps.whoCloses', { defaultValue: '{{roles}} can close this issue, with proof.', roles: closerRoles })}
          </p>
        </div>
      )}

        </RecordSection>
      )}
      <div
        role="tabpanel"
        id={tabPanelId('incident-detail', knownTab)}
        aria-labelledby={tabId('incident-detail', knownTab)}
        data-testid={`incident-tabpanel-${knownTab}`}
        className="flex flex-col gap-[var(--space-panel-gap)] empty:hidden"
      >

      {knownTab === 'overview' && incident.escalated_at && incident.status !== 'Closed' && (
        <StatusNotice tone="plain" density="inset" flow role="status" data-testid="incident-escalated">
          <span className="font-semibold">{t('detail.escalated', 'Escalated')}</span>{' '}
          {t('detail.escalatedBody', 'This issue passed its due time on {{date}}; the person in charge and the project manager were told.', { date: formatDay(incident.due_at ?? incident.escalated_at) })}
        </StatusNotice>
      )}

      {/* Body — the incident's fields (read-only; edit-in-modal). */}
      {knownTab === 'overview' && <RecordSection title={t('detail.section', 'Incident detail')} subline={t('recordFrame.details', 'Status, location and responsibility.')}>
          <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
            <Field label={t('detail.type', 'Type')} value={t(`type.${incident.type}`, incident.type)} />
            <Field label={t('col.date', 'Date')} value={formatDay(incident.incident_date)} />
            <Field label={t('col.severity', 'Severity')} value={severityLabel(t, incident.severity)} />
            <Field label={t('col.status', 'Status')} value={statusLabel('incident', incident.status, tStatus)} />
            <Field label={t('form.workOrder', 'Work order')} value={workOrderValue} />
            <Field label={t('form.action', 'What must be done')} value={incident.action || '—'} />
            {incident.closed_at && <Field label={t('detail.closedOn', 'Closed on')} value={formatDay(incident.closed_at)} />}
            {incident.close_note && <Field label={t('close.note', 'Close note')} value={incident.close_note} />}
            {taskLines.length === 0 && (
              <Field
                label={t('detail.task', 'Task')}
                value={
                  incident.task_id ? (
                    <IncidentTaskLink taskId={incident.task_id} />
                  ) : canMakeTask && incident.project_id ? (
                    <Button variant="outline" size="sm" data-testid="incident-make-task" loading={makeTask.isPending} onClick={() => void onMakeTask()}>
                      {t('detail.makeTask', 'Make a task')}
                    </Button>
                  ) : canMakeTask && incident.status !== 'Closed' ? (
                    <span className="text-muted-foreground">{t('detail.needsProject', 'Choose a project for this issue before you make a task.')}</span>
                  ) : (
                    '—'
                  )
                }
              />
            )}
          </dl>
      </RecordSection>}

      {/* The issue's tasks are a collection on the shared list block (#3278): the block is the section. */}
      {knownTab === 'tasks' && (showTaskList || canAddTask) && (
        <IncidentTasks
          lines={taskLines}
          assigneeOptions={assigneeOptions ?? []}
          canAdd={canAddTask}
          onAdd={async (input) => {
            await addTask.mutateAsync({ incidentId: incident.id, ...input });
            toast(t('toast.taskMade', 'Task created'), incident.type, 'success');
          }}
          onError={onMutationError}
        />
      )}

      {knownTab === 'overview' && (incident.root_cause || rootCauseOpen) && (
        <RecordSection title={t('rootCause.heading', 'Root cause')} subline={t('recordFrame.rootCause', 'The recorded cause of this issue.')}>
            <IncidentRootCause
              value={incident.root_cause ?? null}
              canEdit={canEditRootCause}
              startEditing={rootCauseOpen && !incident.root_cause}
              onDone={() => setRootCauseOpen(false)}
              onSave={async (text) => {
                await saveRootCause.mutateAsync({ id: incident.id, rootCause: text });
                toast(t('toast.updated', 'Incident updated'), incident.type, 'success');
              }}
              onError={onMutationError}
            />
        </RecordSection>
      )}

      {knownTab === 'photos' && <RecordSection title={t('detail.photos', 'Photos')} subline={t('recordFrame.photos', 'Evidence attached to this issue.')}>
          <IncidentEvidence incident={incident} files={files.data ?? []} canAdd={canAddEvidence && incident.status !== 'Closed'} />
      </RecordSection>}

      {knownTab === 'overview' && <RecordSection title={t('detail.description', 'Description')} subline={t('recordFrame.description', 'What was reported.')}>
          {incident.description ? (
            <p className="whitespace-pre-wrap text-control leading-relaxed">{incident.description}</p>
          ) : (
            <p className="text-control text-muted-foreground">{t('detail.noDescription', 'No description was recorded.')}</p>
          )}
      </RecordSection>}
      </div>
      </RecordStack>

      {/* Edit modal (managers only) — reuses the shared File/Edit form. */}
      {editOpen && (
        <IncidentFormModal
          incident={incident}
          onClose={() => setEditOpen(false)}
          // Create is unreachable from the detail page (incident is non-null); kept for the shared
          // contract.
          onCreate={() => Promise.reject(new Error('create is not available from the detail page'))}
          onUpdate={async (id, input: IncidentInput) => {
            await update.mutateAsync({ id, input });
            toast(t('toast.updated', 'Incident updated'), input.type, 'success');
            setEditOpen(false);
          }}
          onError={onMutationError}
        />
      )}

      {/* Status transition confirm (default tone — a state-machine move, not destructive). */}
      {transitionTo === 'Closed' && (
        <IncidentCloseDialog incident={incident} closeProofCount={(files.data ?? []).filter((f) => f.kind === 'at_close').length} onClose={onCloseWithProof} onCancel={() => setTransitionTo(null)} onError={onMutationError} />
      )}
      <ConfirmDialog
        open={transitionTo === 'Investigating'}
        tone="default"
        title={transitionCopy ? transitionCopy.title(incident.type) : t('transition.advance', 'Advance incident?')}
        description={transitionCopy?.body ?? ''}
        confirmLabel={transitionCopy?.confirm ?? t('transition.confirm', 'Confirm')}
        loading={transition.isPending}
        onConfirm={onTransitionConfirm}
        onCancel={() => setTransitionTo(null)}
      />
    </RecordShell>
  );
};

/** A labelled read-only field (definition-list row) — body field primitive for the record page. */
const Field: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div className="flex flex-col gap-0.5">
    <dt className="text-control font-semibold text-muted-foreground">
      {label}
    </dt>
    <dd className="text-control text-foreground">{value}</dd>
  </div>
);

export default IncidentDetail;
