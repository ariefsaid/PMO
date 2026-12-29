import { ReturnedBanner } from '@/src/components/blocks/ReturnedBanner';
import { projectDisplayName, projectOptionSub } from '@/src/lib/projectDisplayName';
import React, { useEffect, useMemo, useState } from 'react';
import { getISOWeek } from 'date-fns/getISOWeek';
import { formatNumberMax2 } from '@/src/lib/format';
import { editRowId } from '@/src/lib/timesheet-edit';
import { useApproverName } from '@/src/hooks/useApproverName';
import { TimesheetGrid } from '@/src/components/blocks/TimesheetGrid';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { ConfirmDialog, UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { Card } from '@/src/components/blocks/Card';
import { Combobox } from '@/src/components/blocks/fields';
import { CostAttributionFields } from '@/src/components/workOrders/CostAttributionFields';
import type { CostAttribution } from '@/src/lib/repositories/workOrderCosts';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { useNavigate, useSearchParams } from 'react-router';
import { safeTrack, trackJobStarted } from '@/src/lib/analytics';
import { Trans, useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { TimesheetStatus } from '../types';
import { useTimesheets } from '@/src/hooks/useTimesheets';
import {
  useTimesheetMutations,
  useTimesheetsAwaitingApproval,
  useOwnTimesheetPushState,
} from '@/src/hooks/useTimesheetApproval';
import { useTimesheetApprovalRoute, timesheetWaitingForText } from '@/src/hooks/useTimesheetApprovalRoute';
import { waitingForText, waitingRoleLabel } from '@/src/lib/approvals/waitingFor';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import type { UserRole } from '@/src/lib/db/adminUsers';
import { PushStateBadge } from '@/src/components/timesheets/PushStateBadge';
import { useTimesheetEntryMutations } from '@/src/hooks/useTimesheetEntries';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { useAuth } from '@/src/auth/useAuth';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { dayKey, weekStart, datesInWeek, entriesToGridRows, gridDaysForWeek } from './timesheets/timesheetWeekModel';
import { useTimesheetWeekEditor } from './timesheets/useTimesheetWeekEditor';
import { TimesheetWeekToolbar } from './timesheets/TimesheetWeekToolbar';
import { TimesheetWeekActions } from './timesheets/TimesheetWeekActions';
import { TimesheetRowIdentity } from './timesheets/TimesheetRowIdentity';
import { TimesheetAttributionSummary, TimesheetDisciplineLabel, TimesheetRowEdit } from './timesheets/TimesheetAttributionSummary';
import { useTimesheetSpkRequirements } from './timesheets/useTimesheetSpkRequirements';
import { spkBarMessage } from './timesheets/timesheetSpkRequirement';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { orgDayDate } from '@/src/hooks/useOrgToday';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';

const TimesheetsPage: React.FC = () => {
  const { t } = useTranslation(['common', 'timesheets', 'waitingList', 'meetingCreate']);
  const roleLabels = useRoleLabels();
  const isDesktop = useIsDesktop();
  const { submit, reopen } = useTimesheetMutations();
  const { currentUser } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const may = usePermission();
  // A-6 / OD-W2 (rbac-visibility §I): Finance has NO Workforce surface (Timesheets ○,
  // Approvals ○) and `timesheet.create` excludes Finance. When Finance reaches /timesheets by
  // URL they get a clean access-denied surface — no entry/save affordance. This is the FE
  // clarity gate ONLY this wave (ADR-0016: the FE may be stricter than RLS); the server-side
  // RLS tightening (Finance cannot insert timesheet_entries) is a SEPARATE pgTAP-owned security
  // follow-up, not built here.
  const canEnterTimesheet = may('create', 'timesheet');
  // CW-6 (was AC-W3-N2): the approvals queue no longer lives on this page — it has ONE home at
  // /approvals. Timesheets shows only a cross-link there, gated on the same approval capability
  // as the rail's Approvals item — `may('transition','approval')` (DELIVERY = Admin·Exec·PM).
  // Engineer cannot approve timesheets (OD-W2-2), so showing them the cross-link is a RBAC leak.
  const isApprover = may('transition', 'approval');
  const canReview = may('review', 'timesheet');
  const signedInUserId = currentUser?.id;
  // Pending-approval count for the queue toggle badge (shared cache; cheap). Unknown (not yet
  // loaded) is null — the badge withholds the count; it never reads as a confirmed zero.
  // Only an approver's toolbar shows the count, so no one else reads the list here.
  const afterFirstData = useAfterFirstData();
  const { data: awaiting } = useTimesheetsAwaitingApproval(isApprover && afterFirstData);
  const pendingCount = awaiting?.length ?? null;

  // R2: the selected week is URL-owned (`?week=YYYY-MM-DD`) so Back/refresh return to it; the
  // current week is the default and stays out of the URL (empty = default).
  const [searchParams, setSearchParams] = useSearchParams();
  const currentDate = useMemo(() => {
    const match = searchParams.get('week')?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : orgDayDate();
  }, [searchParams]);
  const setCurrentDate = (date: Date) => setSearchParams((current) => {
    const next = new URLSearchParams(current);
    next.set('week', dayKey(date));
    return next;
  });

  const { date: weekStartDate, key: weekStartString } = weekStart(currentDate);
  // Windowed read: current + recent weeks; stepping back past it fetches the older weeks (perf q12).
  const { data: sheets, isPending, isError, refetch } = useTimesheets(true, weekStartString);
  const weekDates = useMemo(() => datesInWeek(weekStartDate), [weekStartDate]);

  const currentTimesheet = useMemo(
    () => (sheets ?? []).find((t) => t.week_start_date === weekStartString) ?? null,
    [sheets, weekStartString]
  );

  const currentWeekEntries = useMemo(
    () => currentTimesheet?.entries ?? [],
    [currentTimesheet]
  );

  // "Copy last week" source: LAST week's sheet (same repository list, already fetched) — the
  // entries the copy merges into the current week's edit buffer.
  const lastWeekStartDate = useMemo(() => {
    const shifted = new Date(weekStartDate);
    shifted.setDate(shifted.getDate() - 7);
    return shifted;
  }, [weekStartDate]);
  const lastWeekStartString = useMemo(() => dayKey(lastWeekStartDate), [lastWeekStartDate]);
  const lastWeekEntries = useMemo(
    () => (sheets ?? []).find((t) => t.week_start_date === lastWeekStartString)?.entries ?? [],
    [sheets, lastWeekStartString]
  );

  // ⚑ I-16/I-17 — the owner's own ERP push state (rendered by `PushStateBadge` beside the status pill
  // below). Declared here, with the other top-level reads, so it stays above every early return.
  const { data: ownPushState } = useOwnTimesheetPushState(currentTimesheet?.id);

  // fix-waiting item 3 (FR-WAIT-006): who THIS Submitted week waits for. One visible sheet only; a draft
  // or absent week passes null and pays no read. The route is server-computed through existing RLS.
  const submittedTimesheetId = currentTimesheet?.status === TimesheetStatus.Submitted
    ? currentTimesheet.id
    : null;
  const approvalRoute = useTimesheetApprovalRoute(submittedTimesheetId);

  const gridRows = useMemo(() => entriesToGridRows(currentWeekEntries, weekDates, t('timesheets.unknownProject', 'Unknown Project'), { groupByAttribution: true }), [currentWeekEntries, weekDates, t]);
  const gridDays = useMemo(() => gridDaysForWeek(weekDates), [weekDates]);

  // ── timesheet-entry: editable-state machine (FR-TSE-001/002/003) ───────────
  // Editable iff the sheet is absent, or the signed-in user owns it AND it is Draft.
  const editable =
    currentTimesheet == null ||
    (currentTimesheet.user_id === signedInUserId && currentTimesheet.status === 'Draft');

  const entryMutations = useTimesheetEntryMutations();
  const { saveWeek, deleteRow, isReconciling, retryDeleteRefresh } = entryMutations;
  const { data: allProjects, isPending: projectsPending, isError: projectsError, refetch: refetchProjects } = useProjectPickerOptions();

  // Who a submitted week goes to: the person's line manager, read only once a submit is in view (the confirmation and the toast say it).
  const [wantsApprover, setWantsApprover] = useState(false);
  const approverName = useApproverName(wantsApprover);
  const editor = useTimesheetWeekEditor({
    currentTimesheet, currentWeekEntries, gridRows, weekDates, weekStartDate, weekStartString,
    allProjects, signedInUserId, currentDate, setCurrentDate, lastWeekEntries, entryMutations, submit, approverName,
  });
  useEffect(() => { if (editor.view.confirmSubmit) setWantsApprover(true); }, [editor.view.confirmSubmit]);
  const { pickerOptions, invalidCells, editValid, duplicateRows, editTotals, editGridRows, editNotes, rowAttributions,
    editRawHours, rowToDelete, dirty, hasUnsavedBuffer, pendingWeekDelta, weekRangeLabel,
    isOwner, editBufferHasHours, canSubmit, confirmSubmit, saveState, staleWeek, copyPlan } = editor.view;
  const { setCell, setNote, setAttribution, addProject, copyLastWeek, requestDelete, cancelDelete, confirmDeleteRow,
    commitSave, stepWeek, cancelWeekChange, confirmWeekChange, requestSubmit,
    cancelSubmit, commitSubmit } = editor.actions;
  const spk = useTimesheetSpkRequirements(currentUser, rowAttributions, canEnterTimesheet && editable && afterFirstData);
  const pendingPrefill = editor.view.prefillDefault;
  const prefillOrders = pendingPrefill ? spk.ordersByProject?.[pendingPrefill.projectId] : undefined;
  useEffect(() => {
    if (pendingPrefill && prefillOrders) editor.actions.resolvePrefillDefault(pendingPrefill.projectId, prefillOrders);
  }, [pendingPrefill, prefillOrders, editor.actions]);
  // A missing SPK blocks Submit only: the database accepts a Draft row without one. Unknown requirements block both.
  const spkReady = !spk.unavailable && spk.missing.length === 0;
  // The row says why ("Pilih SPK. Proyek ini memakai SPK."); the bar names the next step and how many rows it covers.
  const spkMessage = spkBarMessage(spk, t);
  const [addOpen, setAddOpen] = useState(false);
  const [chosenProject, setChosenProject] = useState<string | null>(null);
  const [chosenAttribution, setChosenAttribution] = useState<CostAttribution>({ workOrderId: null, disciplineId: null });
  const addRequirement = useTimesheetSpkRequirements(currentUser, chosenProject ? [{ projectId: chosenProject, attribution: chosenAttribution }] : [], canEnterTimesheet && editable && afterFirstData);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerLimit, setPickerLimit] = useState(100);
  const addProjectOptions = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase().replace(/_/g, ' ');
    return pickerOptions
      .map((p) => ({
        value: p.id,
        label: projectDisplayName(p),
        sub: projectOptionSub(p),
        wrapLabel: true,
      }))
      .filter((o) => !q
        || o.label.toLowerCase().replace(/_/g, ' ').includes(q)
        || Boolean(o.sub && o.sub.toLowerCase().replace(/_/g, ' ').includes(q)));
  }, [pickerOptions, pickerQuery]);
  const [pendingLeave, setPendingLeave] = useState<{ leave: () => void; stay: () => void } | null>(null);
  useUnsavedChangesGuard({
    dirty: hasUnsavedBuffer,
    guardHistory: true,
    onBlocked: (leave, stay) => setPendingLeave({ leave, stay }),
  });

  // ── Copy last week enablement ───────────────────────────────────────────────
  // VD-14: the control stays visible beside Add row — with its row count while rows can be
  // added, disabled with its reason while they cannot (not a draft, nothing logged last week,
  // or everything already present). While projects load the reason stays blank (transient).
  const copyBusy = deleteRow.isPending || isReconciling || saveWeek.isPending || submit.isPending;
  const copyDisabledReason = projectsPending
    ? null
    : !editable
      ? t('timesheets:copyLastWeek.reasonNotDraft', 'This week is no longer a draft')
      : copyPlan.addedCount === 0
        ? copyPlan.lastWeekHasRows
          ? t('timesheets:copyLastWeek.reasonNothingNew', "Last week's projects are already in this week")
          : t('timesheets:copyLastWeek.reasonEmpty', 'Nothing to copy — no time was logged last week')
        : null;
  const copyDisabled = projectsPending || copyDisabledReason !== null || copyBusy;
  const copyLabel = copyDisabledReason === null && copyPlan.addedCount > 0
    ? t('timesheets:copyLastWeek.buttonWithCount', 'Copy last week ({{count}})', { count: copyPlan.addedCount })
    : t('timesheets:copyLastWeek.button', 'Copy last week');

  const saveStatusText = {
    reconciling: t('timesheets:reconcile.message', 'Refresh this week before continuing.'),
    saving: t('timesheets:saveState.saving', 'Saving…'),
    invalid: spkMessage ?? (duplicateRows ? t('timesheets:duplicateRows', 'Choose a different work order or discipline for each row.') : t('timesheets:saveState.invalid', 'Fix the hours marked in red to save')),
    failed: t('timesheets:saveState.failed', 'Save failed. Your hours are kept: try again.'),
    unsaved: t('uxs28.save.dirty', 'Unsaved changes'),
    saved: t('uxs28.save.saved', 'All changes saved'),
    idle: null,
  }[saveState];
  // The missing SPK replaces only a status that needs no action; a stale week, a failed save and a finished save still show, with the SPK reason after them.
  const spkOnly = spkMessage && (saveState === 'unsaved' || saveState === 'idle' || saveState === 'invalid');
  const shownSaveStatus = staleWeek ? t('timesheets:saveState.stale', 'This week changed elsewhere. Reload the page, then review your changes.') : spkOnly ? spkMessage : saveStatusText;

  const actionProps = {
    total: editTotals.weekly, weekStartDate, hasRows: editGridRows.length > 0, statusText: shownSaveStatus, saveFailed: saveState === 'failed',
    invalidHours: invalidCells.size > 0, dirty, editValid: editValid && !spk.unavailable, duplicateRows, canSubmit: canSubmit && spkReady, spkMessage, hasHours: editBufferHasHours,
    hasEntries: currentWeekEntries.length > 0, saving: saveWeek.isPending, submitting: submit.isPending,
    deleting: deleteRow.isPending, isReconciling, onSave: () => { if (!spk.unavailable) commitSave(); }, onSubmit: () => { if (spkReady) requestSubmit(); },
  };

  // T1 confirm dialog — shared across the grid-view renders below.
  // OD-W3-1: no longer requires `currentTimesheet` to be non-null — on a fresh (no-prior-Save)
  // week the confirm still shows and commitSubmit auto-saves first, then submits.
  const submitConfirm = confirmSubmit && (
    <ConfirmDialog
      open
      tone="default"
      title={t('timesheets.submitConfirm.title', 'Submit this week for approval?')}
      description={approverName
        ? t('timesheets:submitConfirm.descriptionTo', { defaultValue: "This sends {{hours}} hours for {{week}} to {{name}} for approval. You can't edit the week again until it's returned.", hours: formatNumberMax2(editTotals.weekly), week: weekRangeLabel, name: approverName })
        : t('timesheets.submitConfirm.description', "This sends the whole week to your line manager. You can't edit it again until it's returned.")}
      confirmLabel={t('timesheets.submitConfirm.confirmLabel', 'Submit week')}
      loading={submit.isPending || saveWeek.isPending}
      confirmDisabled={!spkReady}
      onCancel={cancelSubmit}
      onConfirm={() => { if (spkReady) void commitSubmit(); }}
    />
  );

  // A-6 page view-gate (after all hooks — Rules of Hooks): a denied role (Finance) gets the
  // shared access-denied surface, not a savable grid or the approvals queue.
  if (!canEnterTimesheet) {
    return (
      <AccessDenied
        title={t('timesheets.accessDenied.title', "You don't have access to Timesheets")}
        sub={t(
          'timesheets.accessDenied.sub',
          'Timesheets and approvals are part of the workforce surface. Finance work lives on your dashboard, projects, and procurement.',
        )}
        onBack={() => navigate('/')}
      />
    );
  }

  // fix-waiting item 3: the requester is told who a Submitted week waits for. While the route loads,
  // and if it fails, the honest generic sentence is shown (never a fabricated name); a failed read
  // also offers a retry. A known empty configured route says nobody active can decide, without claiming
  // the week is done. `unavailable` (read raced a status change) shows no route sentence at all.
  const waitingFor = submittedTimesheetId == null
    ? null
    : approvalRoute.isError || (approvalRoute.isPending && !approvalRoute.data)
      ? waitingForText({ names: [] }, t)
      : timesheetWaitingForText(approvalRoute.data, t, {
          lineManager: waitingRoleLabel('roleManager', t),
          role: (role) => roleLabels.label(role as UserRole),
        });

  // VD-05: the flat page head reports the week's own facts — status pill, ISO week number and
  // row count — so two SPK rows of one project are never miscounted as "2 projects".
  const headerStatus = (currentTimesheet?.status as TimesheetStatus | undefined) ?? null;
  const headerRowCount = isPending || isError ? undefined : (editable ? editGridRows.length : gridRows.length);
  const headerWeekNumber = isPending || isError ? undefined : getISOWeek(weekStartDate);

  // Owner ruling 21 Dec 2026: "Add row" opens a new row inside the grid; its project, SPK and
  // discipline choices sit in that row's cells. No separate card above or beside the table.
  const closeDraft = () => { setChosenProject(null); setChosenAttribution({ workOrderId: null, disciplineId: null }); setAddOpen(false); };
  const chosenRequirement = chosenProject ? addRequirement.requirements[chosenProject] : undefined;
  const emptyDraftWeek = editable && editGridRows.length === 0;
  const draftRow = addOpen ? {
    label: t('timesheets:newRow', 'New row'),
    project: (
      <>
        {projectsPending ? <span role="status">{t('timesheets:picker.loading', 'Loading projects…')}</span> : projectsError ? (
          <div role="alert" data-testid="timesheets-picker-error" className="flex flex-col items-start gap-2">
            <div className="flex items-start gap-2">
              <Icon name="alert" aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive-text" />
              <div className="grid gap-0.5">
                <p className="text-control font-medium text-foreground">{t('timesheets:picker.error', 'Projects could not be loaded.')}</p>
                <p className="text-control text-muted-foreground">{t('timesheets:picker.errorCause', 'The connection or the server has a problem.')}</p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => refetchProjects()}>
              <Icon name="refresh" aria-hidden />
              {t('timesheets:picker.retry', 'Retry projects')}
            </Button>
            <p className="text-control text-muted-foreground">{t('timesheets:picker.loadFirst', 'Load the projects first to add a row.')}</p>
          </div>
        ) : (
          <Combobox id="ts-add-project" noun="project" label={t('timesheets.addAProject', 'Add a project')} compact hideLabel
            value={chosenProject} onChange={(value) => { setChosenProject(value || null); setChosenAttribution({ workOrderId: null, disciplineId: null }); }}
            serverSearch={{ options: addProjectOptions.slice(0, pickerLimit), status: 'ready', onQueryChange: (q) => { setPickerQuery(q); setPickerLimit(100); }, onOpenChange: (open) => { if (!open) setPickerLimit(100); }, onRetry: () => void refetchProjects(), hasMore: addProjectOptions.length > pickerLimit, onLoadMore: () => setPickerLimit((n) => n + 100), moreLabel: t('meetingCreate:projectSearch.more', 'Show more projects') }}
            placeholder={pickerOptions.length === 0 ? t('timesheets.picker.none', 'No projects to add') : t('timesheets.picker.select', 'Select a project…')} />
        )}
        {chosenProject && <CostAttributionFields key={chosenProject} only="workOrder" compact hideLabels idPrefix="ts-new" projectId={chosenProject} value={chosenAttribution} onChange={setChosenAttribution} preselectSoleWorkOrder enabled={afterFirstData} requireWorkOrder={chosenRequirement !== 'optional'} />}
      </>
    ),
    discipline: chosenProject
      ? <CostAttributionFields key={chosenProject} only="discipline" compact hideLabels idPrefix="ts-new" projectId={chosenProject} value={chosenAttribution} onChange={setChosenAttribution} enabled={afterFirstData} />
      : null,
    actions: (
      <>
        <Button variant="ghost" size="icon" className="touch-target" aria-label={t('timesheets:cancelRow', 'Cancel')} title={t('timesheets:cancelRow', 'Cancel')} onClick={closeDraft}>
          <Icon name="x" aria-hidden />
        </Button>
        <Button variant="primary" size="icon" className="touch-target" aria-label={t('timesheets:addRowConfirm', 'Add this row')} title={t('timesheets:addRowConfirm', 'Add this row')}
          disabled={!chosenProject || addRequirement.unavailable} onClick={() => { if (!chosenProject) return; addProject(chosenProject, chosenAttribution); closeDraft(); }}>
          <Icon name="check" aria-hidden />
        </Button>
      </>
    ),
  } : null;

  const head = <TimesheetWeekToolbar
    weekRangeLabel={weekRangeLabel} weekNumber={headerWeekNumber} rowCount={headerRowCount}
    status={isPending || isError ? undefined : (headerStatus ?? TimesheetStatus.Draft)}
    pushBadge={<PushStateBadge state={ownPushState ?? null} canRetry={false} />}
    waitingFor={waitingFor ? (
      <span data-testid="timesheet-waiting-for" className="min-w-0 text-control text-muted-foreground">{waitingFor}</span>
    ) : null}
    waitingRetry={approvalRoute.isError && submittedTimesheetId ? (
      <Button variant="outline" size="sm" onClick={() => void approvalRoute.refetch()}>
        {t('common:ui.listState.retry', 'Retry')}
      </Button>
    ) : null}
    isApprover={isApprover} canReview={canReview} pendingCount={pendingCount}
    busy={deleteRow.isPending || isReconciling || saveWeek.isPending || submit.isPending}
    stepWeek={stepWeek} pendingWeekDelta={pendingWeekDelta}
    discardHasInvalid={!editValid}
    onCancelDiscard={cancelWeekChange}
    onConfirmDiscard={confirmWeekChange}
  />;

  // ── Weekly grid view ────────────────────────────────────────────────────────
  if (isPending) {
    return (
      <div data-first-content="pending">
        {head}
        <ListState variant="loading" rows={5} framed frameTestId="timesheets-loading" />
      </div>
    );
  }

  if (isError) {
    return (
      <div>
        {head}
        <Card>
          <ListState
            variant="error"
            title={t('timesheets.error.title', "Couldn't load timesheets")}
            sub={t('timesheets.error.sub', 'Something went wrong fetching your hours.')}
            onRetry={() => refetch()}
          />
        </Card>
      </div>
    );
  }

  const status = (currentTimesheet?.status as TimesheetStatus | undefined) ?? null;
  const returned = status === TimesheetStatus.Rejected;

  const canRevise = returned && isOwner && !!currentTimesheet?.id;
  const commitReopen = () => {
    if (!currentTimesheet?.id || reopen.isPending) return;
    reopen.mutate(
      { id: currentTimesheet.id },
      {
        onSuccess: () => {
          safeTrack(() => trackJobStarted('ENG-2'));
          toast(
            t('timesheets.toast.reopened.headline', 'Reopened for editing'),
            t(
              'timesheets.toast.reopened.detail',
              'Week moved back to Draft. Make your changes and resubmit.',
            ),
            'success',
          );
        },
        onError: (err: unknown) => {
          const { headline, detail } = classifyMutationError(err);
          toast(headline, detail, 'warning');
        },
      },
    );
  };

  return (
    // Room under the last row for the fixed phone action strip, outside the card so the card ends with its rows.
    <div data-first-content="ready" className={editable ? 'pb-[calc(8rem+env(safe-area-inset-bottom))] md:pb-0' : undefined}>
      {head}

      {/* Returned-for-changes is an expected, recoverable state (role=status). */}
      {(returned || (status === TimesheetStatus.Draft && !!(currentTimesheet?.rejected_at || currentTimesheet?.rejection_reason || currentTimesheet?.rejected_by))) && (
        <ReturnedBanner
          record="timesheet"
          reason={currentTimesheet?.rejection_reason}
          person={currentTimesheet?.rejecter?.full_name}
          at={currentTimesheet?.rejected_at}
          action={canRevise ? {
            label: t('timesheets.returned.revise', 'Revise this week'),
            onClick: commitReopen,
            disabled: reopen.isPending,
          } : undefined}
        />
      )}

      <Card clip={isDesktop} variant={isDesktop ? 'framed' : 'bare'}>
        {/* An empty draft week offers the copy once, on its empty line inside the grid. On a phone "Add row" and "Copy last week" sit side by side above the days. */}
        {canEnterTimesheet && editable && (!emptyDraftWeek || !isDesktop) && <div className="border-b border-border px-3.5 py-2.5 max-md:border-0 max-md:px-0 max-md:pt-0">
          <div data-testid="timesheets-entry-actions" className="flex min-w-0 flex-wrap items-center gap-2 max-md:grid max-md:grid-cols-2">
            {!isDesktop && editable && (
              <span data-testid="timesheets-add-project-control" className="contents">
                <Button variant="outline" className="min-h-11 w-full" onClick={() => setAddOpen(true)}>
                  <Icon name="plus" aria-hidden />
                  {t('timesheets:addRow', 'Add row')}
                </Button>
              </span>
            )}
            {(
              <div data-testid="timesheets-copy-last-week" className="inline-flex items-center gap-2 max-md:contents">
                <Button
                  variant="outline"
                  className="max-md:min-h-11 max-md:w-full"
                  onClick={copyLastWeek}
                  disabled={copyDisabled}
                  title={copyDisabledReason ?? undefined}
                >
                  <Icon name="clipboard-check" aria-hidden />
                  {copyLabel}
                </Button>
                {copyDisabledReason && (
                  <span data-testid="timesheets-copy-reason" className="text-control text-muted-foreground max-md:col-span-2 max-md:px-1">
                    {copyDisabledReason}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>}

        {editable ? (
          <TimesheetGrid days={gridDays} rows={editGridRows} editable notes={editNotes} rawHours={editRawHours}
            invalidCells={invalidCells} onCellChange={setCell} onNoteChange={setNote} onDeleteRow={requestDelete}
            hideMobileWeekTotal={!isDesktop} hideMobileAddRow
            onAddRow={() => setAddOpen(true)} addRowLabel={t('timesheets:addRow', 'Add row')} draftRow={draftRow}
            emptyContent={
              // The approved empty week: one line, then the two ways to fill it, side by side.
              <div data-testid="timesheets-empty" className="grid justify-items-start gap-3 px-3.5 py-4 text-start">
                <p className="text-control font-medium text-foreground">{t('timesheets.emptyEdit.title', 'No rows this week yet.')}</p>
                {isDesktop && <div data-testid="timesheets-empty-actions" className="flex flex-wrap items-center gap-2">
                  <span data-testid="timesheets-add-project-control">
                    <Button variant="outline" onClick={() => setAddOpen(true)}>
                      <Icon name="plus" aria-hidden />
                      {t('timesheets:addRow', 'Add row')}
                    </Button>
                  </span>
                  <Button variant="outline" onClick={copyLastWeek} disabled={copyDisabled} title={copyDisabledReason ?? undefined}>
                    <Icon name="clipboard-check" aria-hidden />
                    {copyLabel}
                  </Button>
                  {copyDisabledReason && (
                    <span data-testid="timesheets-copy-reason" className="text-control text-muted-foreground">{copyDisabledReason}</span>
                  )}
                </div>}
              </div>}
            renderAttribution={(rowId) => { const row = rowAttributions.find((item) => item.rowId === rowId); return row ? <TimesheetAttributionSummary hideEdit row={row} onChange={setAttribution} requirement={spk.requirements[row.projectId] ?? 'unknown'} missing={spk.missing.includes(rowId)} enabled={afterFirstData} /> : null; }}
            renderRowTools={(rowId) => { const row = rowAttributions.find((item) => item.rowId === rowId); return row ? <TimesheetRowEdit row={row} onChange={setAttribution} requirement={spk.requirements[row.projectId] ?? 'unknown'} enabled={afterFirstData} /> : null; }}
            renderDiscipline={(rowId) => { const row = rowAttributions.find((item) => item.rowId === rowId); return row ? <TimesheetDisciplineLabel id={row.attribution.disciplineId} enabled={afterFirstData} /> : null; }}
            renderIdentity={(rowId) => { const row = rowAttributions.find((item) => item.rowId === rowId); return row ? <TimesheetRowIdentity {...row} enabled={afterFirstData} missing={spk.missing.includes(rowId)} /> : null; }} />
        ) : (
          <TimesheetGrid days={gridDays} rows={gridRows}
            emptyContent={<div data-testid="timesheets-empty"><ListState variant="empty" icon="clock" title={t('timesheets.empty.title', 'No hours logged this week')} /></div>} />
        )}
      </Card>

      {/* R2-c2c: the week's actions live in ONE place — the shared sticky form footer below the
          grid (desktop) or the fixed phone strip (mobile); never a copy at the top. Outside the
          Card because its clipped overflow would otherwise pin the sticky footer to the card. */}
      {editable && (isDesktop
        ? <TimesheetWeekActions mode="desktop" {...actionProps} />
        : <TimesheetWeekActions mode="mobile" {...actionProps} />)}

      {/* AC-IXD-TS-004: the per-project + recent-entries rollup panels are removed — the grid's own
          TOTAL column + daily-total row + header weekly total are the single source of truth; the
          rollups live on the Engineer dashboard only (plan task 16). */}

      {isReconciling && !deleteRow.isPending && (
        <div role="alert">
          {t('timesheets:reconcile.message', 'Refresh this week before continuing.')}
          <Button variant="outline" onClick={() => void retryDeleteRefresh()}>
            {t('timesheets:reconcile.retry', 'Retry week refresh')}
          </Button>
        </div>
      )}
      {submitConfirm}

      <UnsavedChangesDialog
        open={pendingLeave !== null}
        onKeepEditing={() => { pendingLeave?.stay(); setPendingLeave(null); }}
        onDiscard={() => { const leave = pendingLeave?.leave; setPendingLeave(null); leave?.(); }}
      />

      {rowToDelete && (
        <ConfirmDialog
          open
          tone="destructive"
          title={t('timesheets.deleteRow.title', 'Delete this project row?')}
          description={
            <>
            <Trans
              i18nKey="timesheets.deleteRow.description"
              defaults="This removes <strong>{{project}}</strong> and all its hours from this week. You can add it back, but the entered hours won’t be restored."
              values={{ project: rowToDelete.project }}
              components={{ strong: <strong /> }}
            />
            <br />
            <TimesheetRowIdentity project={rowToDelete.project} projectId={rowToDelete.project_id} attribution={rowToDelete.attribution ?? { workOrderId: null, disciplineId: null }} enabled={afterFirstData} missing={spk.missing.includes(editRowId(rowToDelete))} />
            </>
          }
          confirmLabel={t('timesheets.deleteRow.confirmLabel', 'Delete row')}
          loading={deleteRow.isPending}
          onCancel={cancelDelete}
          onConfirm={confirmDeleteRow}
        />
      )}
    </div>
  );
};

export default TimesheetsPage;
