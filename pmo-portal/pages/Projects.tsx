import { projectsToolbar } from './projects/ProjectsToolbar';
import { useProjectListModel } from './projects/useProjectListModel';
import { projectTableColumns } from './projects/projectTableColumns';
import { ProjectTreeToggle, ProjectTreeDetail } from './projects/ProjectTree';
import { ProjectTreeContext, useProjectTree } from './projects/projectTreeState';
import { LeadsInPipelineHint } from './projects/LeadsInPipelineHint';
import { ProjectsFinding } from './projects/ProjectsFinding';
import { useNavigate } from 'react-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { FigureScope, FigureHiddenLine, useFigureReport } from '@/src/components/blocks/figures';
import { ListPage } from '@/src/components/templates/ListPage';
import { ListBody, CardGrid } from '@/src/components/templates/ListBody';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { firstContentState } from '@/src/components/shell/firstContentState';
import { useListStateCopy } from '@/src/components/blocks/useListStateCopy';
import { useTranslation } from 'react-i18next';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';
import { useProjectMutations } from '@/src/hooks/useProjects';
import { usePrefetchProject } from '@/src/hooks/usePrefetchProject';
import { useProjectStatusLabel } from '@/src/hooks/useProjectStatusLabel';
import { useAuth } from '@/src/auth/useAuth';
import { useListReturn } from '@/src/hooks/useListReturn';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { companyDisplayName } from '@/src/lib/companyDisplayName';
import { projectManagerLabel } from '@/src/lib/projects/projectManagerLabel';
import { trackProjectDetailOpened } from '@/src/lib/analytics';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { useNearOrIdle } from '@/src/hooks/useNearViewport';
import { WorkInHandSummary } from '@/src/components/workInHand/WorkInHandSummary';
import { formatExactCents } from '@/src/lib/exactDecimal';
import { overBudgetTotals } from './projects/overBudgetTotals';
import { formatBandMoney, formatExactMoney } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';

import {
  DataTable,
  cycleSort,
  sortTableRows,
  useColumnVisibility,
  type RowMenuItem,
  type SortState,
} from '@/src/components/templates/table';
const ProjectCalendarView = lazyWithPreload(() => import('../components/ProjectCalendarView'));
const ProjectKanbanBoard = lazyWithPreload(() => import('../components/ProjectKanbanBoard'));
const ProjectCard = lazyWithPreload(() => import('../components/ProjectCard'));
const ProjectListActions = lazyWithPreload(() => import('./projects/ProjectListActions').then((module) => ({ default: module.ProjectListActions })));
/** The page's one hidden-figures line: names a column the table dropped, and where it is fixed. */
const ProjectsHiddenFigures: React.FC<{ reason: string | null; setupLink?: { to: string; label: string } }> = ({ reason, setupLink }) => {
  const { t } = useTranslation();
  useFigureReport(reason ? [{ label: t('projects:columns.spent', 'Spent'), reason, link: setupLink }] : []);
  return <FigureHiddenLine />;
};

/**
 * The status-group SegFilter. Model B (ADR-0020): the pre-win "Leads" partition lives in the
 * Sales Pipeline now (listProjects is scoped to on-hand ∪ internal), so the Projects list has
 * no leads to filter — the "Leads" tab is removed. Surviving filters: All / My Projects /
 * Ongoing / Completed / at-risk (AC-IXD-DASH-W5-C2A: drill destination from dashboard KPIs).
 */

// The table caches cells per row, so these stay the same functions and read the open state from context.
const treeToggle = (project: ProjectWithRefs) => <ProjectTreeToggle project={project} />;
const treeDetail = (project: ProjectWithRefs, card: boolean) => <ProjectTreeDetail project={project} card={card} />;

type ProjectGroupBy = 'none' | 'status' | 'pm' | 'client';

const Projects: React.FC = () => {
  const { t } = useTranslation();
  const copy = useListStateCopy();
  const [workInHandRef, workInHandNear] = useNearOrIdle();
  const statusLabel = useProjectStatusLabel();
  const { effectiveRole, realRole } = useEffectiveRole();
  const may = usePermission();
  const projectTree = useProjectTree();
  const { toast } = useToast();
  const { currentUser } = useAuth();
  const prefetchProject = usePrefetchProject();
  // Contract amounts follow the shared money-view permission (same as project detail).
  const canViewMoney = may('view', 'salesInvoice');
  const canManageAccounting = may('manage', 'orgAccounting');
  // An export in flight stops reading when the session's identity changes or the page unmounts.
  const identityKey = `${currentUser?.id ?? ''}|${currentUser?.org_id ?? ''}|${currentUser?.role ?? ''}|${currentUser?.built_in_role ?? ''}`;
  const exportAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => { exportAbortRef.current?.abort(); }, [identityKey]);
  const model = useProjectListModel(effectiveRole, currentUser, t, canViewMoney);
  const { isEngineer, tasksPending, tasksError, refetchTasks, data, isPending, isError, refetch,
    filter, view, calendarCursor, onCalendarCursorChange,
    all, filtered, page, pageSize, setPageSize, setPage, availability, healthPending, deliverySummary, deliveryPending, deliveryError, projectMoney, moneyPending, moneyError, refetchMoney,
    isAtRiskActual, isOverBudget, lateDays, health, milestoneDates, datesPending, datesError, refetchDates, filtersActive, clearFilters } = model;
  const projectScopeRead = isEngineer && filter === 'My Projects';
  const riskScopeRead = filter === 'at-risk' && all.length > 0;
  const secondaryReadPending = (projectScopeRead && tasksPending) || (riskScopeRead && moneyPending);
  const secondaryReadError = (projectScopeRead && tasksError) || (riskScopeRead && moneyError);
  const secondaryReadUnavailable = secondaryReadPending || secondaryReadError;
  const filteredSnapshotKey = JSON.stringify([effectiveRole, currentUser?.id, currentUser?.org_id, model.workingSet, model.search]);
  const lastFilteredSnapshot = useRef<{ key: string; rows: ProjectWithRefs[] } | null>(null);
  const lastAtRiskSnapshot = useRef<{ viewerId: string | undefined; byProjectId: Map<string, boolean> } | null>(null);
  const currentProjectsById = new Map<string, ProjectWithRefs>(all.map((project) => [project.id, project] as const));
  const cachedFiltered = lastFilteredSnapshot.current?.key === filteredSnapshotKey
    ? lastFilteredSnapshot.current.rows.flatMap((project) => {
      const current = currentProjectsById.get(project.id);
      return current ? [current] : [];
    })
    : null;
  const displayFiltered = secondaryReadUnavailable && cachedFiltered ? cachedFiltered : filtered;
  const [sort, setSort] = useState<SortState | undefined>(undefined);
  const [groupByMode, setGroupByMode] = useState<ProjectGroupBy>('none');
  const handleSort = (key: string) => setSort((current) => cycleSort(current, key));
  // Keep the table's controls and headings visible while the risk read decides which rows belong.
  const tableShellLoading = riskScopeRead && moneyPending && cachedFiltered === null && view === 'table';
  const viewerId = currentUser?.id;
  const displayIsAtRiskActual = useCallback((project: ProjectWithRefs) => {
    const cachedRisk = lastAtRiskSnapshot.current;
    if ((moneyPending || moneyError) && cachedRisk && cachedRisk.viewerId === viewerId && cachedRisk.byProjectId.has(project.id)) {
      return cachedRisk.byProjectId.get(project.id)!;
    }
    return isAtRiskActual(project);
  }, [moneyPending, moneyError, viewerId, isAtRiskActual]);
  useEffect(() => {
    if (isPending || isError || !data || secondaryReadUnavailable) return;
    lastFilteredSnapshot.current = { key: filteredSnapshotKey, rows: filtered };
  }, [data, filtered, filteredSnapshotKey, isError, isPending, secondaryReadUnavailable]);
  useEffect(() => {
    if (moneyPending || moneyError) return;
    lastAtRiskSnapshot.current = {
      viewerId: currentUser?.id,
      byProjectId: new Map<string, boolean>(all.map((project) => [project.id, isAtRiskActual(project)] as const)),
    };
  }, [all, currentUser?.id, isAtRiskActual, moneyError, moneyPending]);
  const navigate = useNavigate();
  const { openRecord } = useListReturn({ list: 'projects', contentReady: !isPending && !isError });
  const { updateHeader, archive } = useProjectMutations();

  const canCreate = may('create', 'project');
  const canEdit = may('edit', 'project');
  const canArchive = may('archive', 'project');
  const canRowWrite = canEdit || canArchive;

  // More actions closes after an export dispatch but is deliberately left OPEN when an Import wizard
  // opens (the wizard must stay mounted for its own lifecycle — DD-BIMP-3); controlled here so the
  // toolbar can drive it.
  const [moreOpen, setMoreOpen] = useState(false);
  // null = closed; { project } = edit modal open.
  const [editTarget, setEditTarget] = useState<ProjectWithRefs | null>(null);
  // null = closed; project = archive confirm open.
  const [archiveTarget, setArchiveTarget] = useState<ProjectWithRefs | null>(null);
  const [actionsRequested, setActionsRequested] = useState(false);

  // Row/card drill captures the current list URL + scroll as validated return context
  // via `openRecord` (AC-LRC-003) — the canonical `/projects/:id` route is unchanged
  // (AC-NAV-006, no tab). `source` distinguishes the table/list row path from every
  // card-shaped surface (cards, kanban, calendar) for `project_detail_opened`.
  const onOpen = (p: ProjectWithRefs, source: 'list' | 'card' = 'list') => {
    prefetchProject(p.id);
    trackProjectDetailOpened('/projects/:projectId', source);
    openRecord(`/projects/${p.id}`);
  };
  const latestOpen = useRef(onOpen);
  latestOpen.current = onOpen;
  const openFromCell = useCallback((p: ProjectWithRefs) => latestOpen.current(p), []);

  // ── rowMenu: Edit (→ editHeader modal) + Archive (→ confirm) ───────────────
  // Mirrors Companies.tsx:141-147 pattern. Gated by the same can() checks the
  // detail-header uses (edit | archive project). ARCHIVE_ROLES = Admin·Exec.
  const rowMenu = (p: ProjectWithRefs): RowMenuItem[] => {
    const items: RowMenuItem[] = [{ label: t('projects:actions.viewTasks', 'View tasks'), onClick: () => navigate(`/projects/${p.id}/tasks`) }];
    if (canEdit)
      items.push({ label: t('projects.actions.edit', 'Edit'), onClick: () => { setActionsRequested(true); setEditTarget(p); } });
    if (canArchive)
      items.push({
        label: t('projects.actions.archive', 'Archive'),
        onClick: () => { setActionsRequested(true); setArchiveTarget(p); },
      });
    return items;
  };

  const onArchiveConfirm = async () => {
    if (!archiveTarget) return;
    const target = archiveTarget;
    try {
      await archive.mutateAsync(target.id);
      toast(t('projects.toast.archived', 'Project archived'), target.name, 'success');
      setArchiveTarget(null);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
      setArchiveTarget(null);
    }
  };

  // The table keeps its drawn cells only while it gets the same columns and rows, so both stay the same until their data changes (#3785).
  const { tableColumns, actualHiddenReason, absenceNote, contractBasisNote, sharedManager, mobileCardTitle, mobileCardDetails } = useMemo(() => projectTableColumns({
    filtered: displayFiltered, availability, healthPending, deliverySummary, deliveryPending, deliveryError, projectMoney, moneyPending,
    moneyError, canViewMoney, viewerId, isAtRiskActual: displayIsAtRiskActual, isOverBudget, lateDays, onOpen: openFromCell, onPrefetch: prefetchProject, t,
  }), [displayFiltered, availability, healthPending, deliverySummary, deliveryPending, deliveryError, projectMoney, moneyPending, moneyError,
    canViewMoney, viewerId, displayIsAtRiskActual, isOverBudget, lateDays, openFromCell, prefetchProject, t]);
  const columnVisibility = useColumnVisibility('projects-list', tableColumns, currentUser?.id);
  const sortedFiltered = useMemo(
    () => (sort ? sortTableRows(displayFiltered, tableColumns, sort) : displayFiltered),
    [displayFiltered, tableColumns, sort],
  );
  const groupByFn = useMemo<((p: ProjectWithRefs) => string) | undefined>(() => {
    if (groupByMode === 'status') return (p) => statusLabel(p.status);
    if (groupByMode === 'pm') {
      return (p) =>
        projectManagerLabel({
          managerId: p.project_manager_id,
          fullName: p.pm?.full_name,
          unassignedLabel: t('projects.unassigned', 'Unassigned'),
          unnamedUserLabel: t('projects.unnamedUser', 'Unnamed user'),
        });
    }
    if (groupByMode === 'client') {
      return (p) => (p.client ? companyDisplayName(p.client) : t('projects:groupBy.noClient', 'No client'));
    }
    return undefined;
  }, [groupByMode, statusLabel, t]);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(sortedFiltered.length / pageSize)));
  const pageRows = useMemo(() => sortedFiltered.slice((currentPage - 1) * pageSize, currentPage * pageSize), [sortedFiltered, currentPage, pageSize]);
  const prepareExport = async () => {
    exportAbortRef.current?.abort();
    const controller = new AbortController();
    exportAbortRef.current = controller;
    const { readProjectExportData } = await import('./projects/projectExportData');
    const { money, delivery } = await readProjectExportData(filtered.map((p) => p.id), canViewMoney, controller.signal);
    const { exportColumns } = projectTableColumns({
      filtered, deliverySummary: delivery, deliveryPending: false, deliveryError,
      projectMoney: money, moneyPending: false, moneyError, canViewMoney,
      viewerId: currentUser?.id, isAtRiskActual, isOverBudget, lateDays, onOpen, onPrefetch: prefetchProject, t,
    });
    return { rows: filtered, columns: exportColumns };
  };

  // ── States ──────────────────────────────────────────────────────────────
  const primaryAction = newProjectAction(
    canCreate,
    () => openRecord('/projects/new'),
    t('projects.actions.new', 'New project'),
  );

  if (isPending) {
    return (
      <ListPage
        firstContent="pending"
        title={t('projects.title', 'Projects')}
        primaryAction={primaryAction}
      >
        <ListState variant="loading" shape="table" columns={6} rows={6} framed frameTestId="projects-loading" />
      </ListPage>
    );
  }

  if (isError || !data) {
    return (
      <ListPage
        title={t('projects.title', 'Projects')}
        primaryAction={primaryAction}
      >
        <ListState
          variant="error"
          title={t('projects.states.errorTitle', 'Projects could not be loaded.')}
          sub={t('projects.states.errorSub', 'Something went wrong fetching your projects.')}
          onRetry={() => refetch()}
        />
      </ListPage>
    );
  }

  if (all.length === 0 && filter !== 'at-risk') {
    return (
      <ListPage
        firstContent="ready"
        title={t('projects.title', 'Projects')}
        count={0}
        total={0}
        primaryAction={primaryAction}
      >
        <ListState
          variant="empty"
          icon="folder"
          title={t('projects.states.emptyTitle', 'No projects yet')}
          sub={t('projects.states.emptySub', 'Projects you create or win will appear here.')}
          stateId="projects-empty"
          role={realRole ?? undefined}
          module="projects"
          action={
            canCreate
              ? {
                  label: t('projects.actions.new', 'New project'),
                  onClick: () => openRecord('/projects/new'),
                  create: true,
                  returnFocus: 'projects:new',
                }
              : undefined
          }
        />
      </ListPage>
    );
  }

  const emptyState = {
    title: filter === 'at-risk'
      ? t('projects.empty.nothingAtRiskTitle', 'Nothing at risk')
      : filtersActive ? copy.noMatch(t('projects:recordPlural', 'projects'))
        : copy.empty(t('projects:recordPlural', 'projects')),
    sub: filter === 'at-risk'
      ? t('projects.empty.nothingAtRiskSub', "No confirmed budget-risk signal is showing. Missing spending or Active budget data can't be assessed.")
      : model.search.trim() ? <LeadsInPipelineHint /> : undefined,
    action: filter !== 'at-risk' && filtersActive
      ? { label: copy.clearAll, onClick: clearFilters } : undefined,
  };

  const overBudgetProjects = canViewMoney ? all.filter(isOverBudget) : [];
  const amountsOver = !moneyPending && !moneyError ? overBudgetTotals(overBudgetProjects, projectMoney) : null;
  const overBudgetExact = amountsOver ? [...amountsOver].map(([currency, cents]) => formatExactMoney(formatExactCents(cents), currency, getNumberLocale()) ?? `${currency} ${formatExactCents(cents)}`).join(' · ') : undefined;
  const overBudgetAmount = amountsOver ? t('projects:health.amountOver', { amount: [...amountsOver].map(([currency, cents]) => formatBandMoney(formatExactCents(cents), currency) ?? `${currency} ${formatExactCents(cents)}`).join(' · ') }) : undefined;

  const toolbar = projectsToolbar({ model, prepareExport, t, canViewMoney, moreOpen, setMoreOpen });

  return (
    <>
    <ListPage
      firstContent={firstContentState({ isPending: secondaryReadPending && cachedFiltered === null, isError: secondaryReadError })}
      title={t('projects.title', 'Projects')}
      count={all.length}
      primaryAction={primaryAction}
      toolbarBreakpoint={1280}
      summaryFlush
      toolbarCount={displayFiltered.length === all.length
        ? t('projects:listCount', { count: all.length, defaultValue_one: '{{count}} project', defaultValue_other: '{{count}} projects' })
        : t('projects:listCountFiltered', { matching: displayFiltered.length, total: all.length, count: all.length, defaultValue_one: '{{matching}} of {{total}} project', defaultValue_other: '{{matching}} of {{total}} projects' })}
      summary={<ProjectsFinding health={health} filter={filter} t={t} overBudgetAmount={overBudgetAmount} overBudgetExact={overBudgetExact}
        onFilter={(next) => model.setWorkingSet((ws) => ({ ...ws, filter: next }))} />}
      groupConfig={{
        label: t('projects:groupBy.label', 'Group by'),
        value: groupByMode,
        onChange: (next) => setGroupByMode(next as ProjectGroupBy),
        hidden: view !== 'table',
        options: [
          { value: 'none', label: t('projects:groupBy.none', 'Group by: None') },
          { value: 'status', label: t('projects:groupBy.status', 'Group by: Status') },
          { value: 'pm', label: t('projects:groupBy.pm', 'Group by: PM') },
          { value: 'client', label: t('projects:groupBy.client', 'Group by: Client') },
        ],
      }}
      columnsConfig={view === 'table' ? columnVisibility.columnsConfig : undefined}
      pagination={view === 'cards' && displayFiltered.length > 0 && !secondaryReadUnavailable
        ? { page: currentPage, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }
        : undefined}
      paginationTotal={view === 'cards' ? displayFiltered.length : undefined}
      paginationShown={view === 'cards' ? pageRows.length : undefined}
      {...toolbar}
    >
      <ListBody
        data-testid={view === 'table' ? 'projects-table-container' : undefined}
        onPointerOver={view === 'table' ? (e) => {
          const tr = (e.target as HTMLElement).closest('tr');
          if (tr?.id) prefetchProject(tr.id);
        } : undefined}
        onFocusCapture={view === 'table' ? (e) => {
          const tr = (e.target as HTMLElement).closest('tr');
          if (tr?.id) prefetchProject(tr.id);
        } : undefined}
        notes={view === 'table' && (
          <>
            <FigureScope>
              <ProjectsHiddenFigures reason={actualHiddenReason} setupLink={canManageAccounting ? { to: '/administration/accounting#budget-account-map', label: t('projects:coverage.setUp', 'Set up') } : undefined} />
            </FigureScope>
            {(sharedManager || contractBasisNote) && (
              <p>{[sharedManager && t('projects:sharedManagerNote', 'Project manager: {{name}}', { name: sharedManager }), contractBasisNote].filter(Boolean).join(' · ')}</p>
            )}
          </>
        )}
      >
      {projectScopeRead && tasksError && (
        <ListState variant="error" title={t('projectDetail.tasks.errorTitle', 'Tasks could not be loaded.')} onRetry={() => void refetchTasks()} />
      )}
      {riskScopeRead && moneyError && (
        <ListState
          variant="error"
          title={t('uxs02.riskUnavailableTitle', "Couldn't check project budget risk")}
          sub={t('uxs02.riskUnavailableSub', 'Project spending and Active budget information could not be checked.')}
          onRetry={() => void refetchMoney()}
        />
      )}
      {secondaryReadPending && cachedFiltered === null && !tableShellLoading && (
        <ListState
          variant="loading"
          shape={view === 'table' ? 'table' : view === 'calendar' ? 'chart' : 'cards'}
          columns={6}
          rows={6}
        />
      )}
      {secondaryReadPending && <span role="status" className="sr-only">{t('common:ui.listState.loading', 'Loading…')}</span>}
      {view === 'kanban' ? (
        <React.Suspense fallback={<ListState variant="loading" shape="cards" />}><ProjectKanbanBoard projects={displayFiltered} onOpen={(p) => onOpen(p, 'card')} /></React.Suspense>
      ) : view === 'calendar' ? (
        <React.Suspense fallback={<ListState variant="loading" shape="chart" />}>
        <ProjectCalendarView
          projects={displayFiltered}
          milestoneDates={milestoneDates}
          isPending={filtered.length > 0 && datesPending}
          isError={datesError}
          onRetry={() => void refetchDates()}
          cursor={calendarCursor}
          onCursorChange={onCalendarCursorChange}
          onOpenProject={(id) => {
            prefetchProject(id);
            trackProjectDetailOpened('/projects/:projectId', 'card');
            openRecord(`/projects/${id}`);
          }}
        />
        </React.Suspense>
      ) : view === 'table' ? (
          <ProjectTreeContext.Provider value={projectTree}>
          <DataTable<ProjectWithRefs>
            rowExpander={treeToggle}
            rowDetail={treeDetail}
            openRowIds={projectTree.openIds}
            rows={tableShellLoading ? [] : pageRows}
            total={displayFiltered.length}
            pagination={{ page: currentPage, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }}
            footerNote={absenceNote && displayFiltered.length > 0 ? <span data-testid="projects-absence-note">{absenceNote}</span> : undefined}
            columns={tableColumns}
            hiddenColumns={columnVisibility.hiddenColumns}
            groupBy={groupByFn}
            sort={sort}
            onSort={handleSort}
            onSortChange={setSort}
            engine="grid"
            compactRows
            mobileCardTitle={mobileCardTitle}
            mobileCardDetails={mobileCardDetails}
            cardBelow={900}
            rowKey={(p) => p.id}
            rowTarget={(p) => p.id}
            wholeRows={false}
            tableId="projects-list"
            onActivate={onOpen}
            rowMenu={canRowWrite ? rowMenu : undefined}
            state={tableShellLoading ? 'loading' : displayFiltered.length === 0 && !secondaryReadUnavailable ? 'empty' : undefined}
            emptyTitle={emptyState.title}
            emptySub={emptyState.sub}
            emptyAction={emptyState.action}
          />
          </ProjectTreeContext.Provider>
      ) : displayFiltered.length === 0 && !secondaryReadUnavailable ? (
        <ListState
          variant="empty"
          icon="folder"
          title={emptyState.title}
          sub={emptyState.sub}
          action={emptyState.action}
        />
      ) : (
        <React.Suspense fallback={<ListState variant="loading" shape="cards" />}><CardGrid>
          {pageRows.map((p) => (
            <div
              key={p.id}
              onPointerEnter={() => prefetchProject(p.id)}
              onFocusCapture={() => prefetchProject(p.id)}
            >
              <ProjectCard
                project={p}
                onOpen={(proj) => onOpen(proj, 'card')}
                deliverySummary={deliverySummary?.[p.id]}
                projectMoney={projectMoney?.[p.id]}
                moneyPending={moneyPending}
                moneyError={moneyError}
                onEdit={canEdit ? (proj) => { setActionsRequested(true); setEditTarget(proj); } : undefined}
              />
            </div>
          ))}
        </CardGrid></React.Suspense>
      )}

      {actionsRequested && <React.Suspense fallback={<span role="status">{t('common:ui.listState.loading', 'Loading…')}</span>}><ProjectListActions
        editTarget={editTarget}
        setEditTarget={setEditTarget}
        archiveTarget={archiveTarget}
        setArchiveTarget={setArchiveTarget}
        archivePending={archive?.isPending ?? false}
        onArchiveConfirm={onArchiveConfirm}
        onSave={async (id, input, opened) => {
          await updateHeader.mutateAsync({ id, input, opened });
          toast(t('projects.toast.updated', 'Project updated'), input.name, 'success');
          setEditTarget(null);
        }}
        onError={(err) => {
          const { headline, detail } = classifyMutationError(err);
          toast(headline, detail, 'warning');
        }}
      /></React.Suspense>}
      </ListBody>
    </ListPage>
    {/* Work in hand is its own card on the page background, not a panel inside the list card. It sits below the list, so it reads when it is near the screen or the browser is idle. */}
    <div ref={workInHandRef}><WorkInHandSummary testId="projects-work-in-hand" className="mt-4" enabled={workInHandNear} /></div>
    </>
  );
};

/**
 * The single per-screen primary "New project" CTA (gated by can('create','project')).
 *
 * The label is passed in rather than written here: this is module scope, so it cannot call a hook,
 * and a literal here would be the one CTA on the page that never follows the viewer's language.
 */
const newProjectAction = (canCreate: boolean | undefined, onNew: () => void, label: string) =>
  canCreate ? (
    <Button variant="primary" onClick={onNew} data-list-return-focus="projects:new">
      <Icon name="plus" />
      {label}
    </Button>
  ) : undefined;

export default Projects;
