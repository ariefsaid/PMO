import React, { useMemo, useState } from 'react';
import { usePageSize } from '@/src/hooks/usePageSize';
import type { TFunction } from 'i18next';
import type { Role } from '@/src/auth/AuthContext';
import { useProjects, useClientCompanies, useProjectManagers, useProjectsMilestoneDates } from '@/src/hooks/useProjects';
import { useCompanyOptions } from '@/src/hooks/useCompanies';
import { useMyTasks } from '@/src/hooks/useMyTasks';
import { useProjectsDeliverySummary } from '@/src/hooks/useProjectsDelivery';
import { useProjectsMoneyCollection } from '@/src/hooks/useProjectsMoneyCollection';
import { useProjectListHealth } from '@/src/hooks/useProjectListHealth';
import { useListWorkingSet, useUrlSearchInput } from '@/src/hooks/useListWorkingSet';
import { readProjectView, writeProjectView, type ProjectView } from '@/src/hooks/useProjectView';
import { currentMonthToken, parseListWorkingSet } from '@/src/lib/listWorkingSet';
import type { MonthCursor } from '@/src/lib/calendar/monthMatrix';
import { activeBuilderCount, matchesProjectBuilder } from '@/src/lib/projects/projectFilterQuery';
import { companyDisplayName } from '@/src/lib/companyDisplayName';
import { ON_HAND_STATUSES, INTERNAL_STATUSES } from '@/src/lib/db/projectTransitions';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { projectManagerLabel, UNASSIGNED_PROJECT_MANAGER } from '@/src/lib/projects/projectManagerLabel';
import { projectLateDays } from '@/src/lib/projects/projectHealth';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { ProjectStatus as ProjectStatusEnum } from '../../types';

export type StatusFilter = 'All' | 'My Projects' | 'Ongoing' | 'Completed' | 'at-risk'
  // #1461 dashboard-drill values (URL-only, no toolbar tab): each holds exactly the record set
  // the figure that drills into it sums or counts. Parity sources: public.on_hand_project_statuses()
  // (0044), the PM dashboard's DELIVERY set, get_win_rate's decided/won rules (0448).
  | 'on-hand' | 'delivery' | 'ongoing-project' | 'won' | 'decided'
  // Finding-line drills (#design-1115): the "n over budget" and "n late" clauses.
  | 'over-budget' | 'late';
const ONGOING = [ProjectStatusEnum.Ongoing, ProjectStatusEnum.WonPendingKoM, ProjectStatusEnum.OnHold] as string[];
const COMPLETED = [ProjectStatusEnum.CloseOut, ProjectStatusEnum.Loss] as string[];
const ON_HAND = [...ON_HAND_STATUSES] as string[];
const DELIVERY = [...ON_HAND_STATUSES, ...INTERNAL_STATUSES] as string[];

/**
 * True when the project's decision instant (decided_at, a UTC ISO timestamptz from PostgREST)
 * falls within the inclusive month window `from`..`to` (`YYYY-MM` tokens, same grammar as the
 * dashboard period). Matches get_win_rate's `decided_at >= p_from and decided_at < (p_to + 1)`.
 */
export function projectDecidedWithinMonthWindow(
  decidedAt: string | null | undefined,
  from: string | undefined,
  to: string | undefined,
): boolean {
  if (!decidedAt) return false;
  const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/u;
  if (!from || !to || !MONTH.test(from) || !MONTH.test(to)) return true;
  const [toYear, toMonth] = to.split('-').map(Number);
  const exclusiveEnd = toMonth === 12
    ? `${toYear + 1}-01-01T00:00:00`
    : `${toYear}-${String(toMonth + 1).padStart(2, '0')}-01T00:00:00`;
  return decidedAt >= `${from}-01T00:00:00` && decidedAt < exclusiveEnd;
}

export function useProjectListModel(effectiveRole: Role | null, currentUser: { id: string } | null, t: TFunction, canViewMoney = false) {
  const isEngineer = effectiveRole === 'Engineer';
  // B-11 fix: an IC's "My Projects" means projects they are ASSIGNED to (have a task on),
  // NOT projects they manage (an Engineer manages none → the old PM-scoped filter was always
  // empty, so the Engineer default landed on a blank list). Derive the assigned-project set
  // from the Engineer's own tasks (the same cross-project, RLS-org-scoped read My Tasks uses;
  // cached under the shared 'my-tasks' key). Only consumed for the Engineer branch.
  const { data: myTasks, isPending: tasksPending, isError: tasksError, refetch: refetchTasks } = useMyTasks(isEngineer);
  const myProjectIds = useMemo(
    () => new Set((myTasks ?? []).map((t) => t.project_id)),
    [myTasks],
  );
  const { data, isPending, isError, refetch } = useProjects();
  const afterFirstData = useAfterFirstData();
  const clientCompaniesResult = useClientCompanies({ enabled: afterFirstData });
  // #758: the end-customer filter lists ALL the org's companies (not just Client-type), so it
  // uses the shared narrow company-options cache.
  const companiesResult = useCompanyOptions({ enabled: afterFirstData });
  const projectManagersResult = useProjectManagers({ enabled: afterFirstData });
  // Stable array references so the option-list/import useMemos (which list them as deps)
  // don't recompute every render when a query is still resolving to `undefined`.
  const clientCompanies = useMemo(() => clientCompaniesResult.data ?? [], [clientCompaniesResult.data]);
  const allCompanies = useMemo(() => companiesResult.data ?? [], [companiesResult.data]);
  const projectManagers = useMemo(() => projectManagersResult.data ?? [], [projectManagersResult.data]);
  // list-working-set-return (#682): `filter`/`client`/`pm`/`q`/`view` are URL-owned. The URL is
  // authoritative for supported keys; the role default (Engineer keeps "My Projects") and the
  // persisted session view are the fallback, materialized once the role default is known
  // (`defaultsReady`). B-11 (AC-W2-IXD-009): Engineers default to "My Projects" — they are ICs
  // who want their own assigned work, not the full org project list; all other roles default to
  // "All". `effectiveRole` is used so an impersonated-as-Engineer session gets the scoped default.
  // An Engineer whose own list is empty (assigned to no project here) opens on "All", not a blank table.
  // Decided only once both reads have landed; a tab the person picks later is written to the URL and wins.
  const ownListEmpty = !isPending && !tasksPending && !isError && !tasksError
    && !(data ?? []).some((p) => myProjectIds.has(p.id));
  const roleDefault: StatusFilter = effectiveRole === 'Engineer' && !ownListEmpty ? 'My Projects' : 'All';
  const { workingSet, setWorkingSet } = useListWorkingSet('projects', {
    sessionView: readProjectView(),
    projectsDefaultFilter: roleDefault,
    defaultsReady: effectiveRole != null,
  });
  // Search stays LOCAL text written to the URL after a pause (useUrlSearchInput's search
  // contract) — never bound straight to `workingSet.q`.
  const [search, setSearch] = useUrlSearchInput(workingSet.q, (q) =>
    setWorkingSet((ws) => ({ ...ws, q })),
  );
  const filter = workingSet.filter;
  const filterClient = workingSet.client;
  const filterEndCustomer = workingSet.endClient;
  const filterPM = workingSet.pm;
  const view = workingSet.view;
  const onViewChange = (v: ProjectView) => {
    writeProjectView(v);
    setWorkingSet((ws) => ({ ...ws, view: v }));
  };
  // #716: the calendar month is URL-owned (`month=YYYY-MM`, current month omitted), so a Back
  // return from a record lands on the month the user was reviewing.
  const calendarCursor = useMemo(() => {
    const [y, m] = (workingSet.month ?? currentMonthToken()).split('-').map(Number);
    return { year: y, month: m - 1 };
  }, [workingSet.month]);
  const onCalendarCursorChange = (next: MonthCursor) =>
    setWorkingSet((ws) => ({
      ...ws,
      month: `${next.year}-${String(next.month + 1).padStart(2, '0')}`,
    }));
  const all = useMemo<ProjectWithRefs[]>(() => data ?? [], [data]);

  const healthQuery = useProjectListHealth();
  const healthPending = healthQuery.isPending && healthQuery.fetchStatus !== 'idle';
  const healthError = healthQuery.isError;

  // S03 owns risk eligibility, completeness, currency compatibility and the 90% threshold.
  const isAtRiskActual = React.useCallback(
    (p: ProjectWithRefs) => {
      const fact = healthQuery.data?.[p.id];
      return !healthPending && !healthError && fact?.currency === p.currency && fact.budgetCurrency === p.currency && fact.atRisk;
    },
    [healthQuery.data, healthPending, healthError],
  );
  // Over budget and late read the same figures the row shows (Budget used, the record's late pill).
  const orgToday = useOrgToday();
  const isOverBudget = React.useCallback(
    (p: ProjectWithRefs) => {
      const fact = healthQuery.data?.[p.id];
      return !healthPending && !healthError && fact?.currency === p.currency && fact.budgetCurrency === p.currency && fact.overBudget;
    },
    [healthQuery.data, healthPending, healthError],
  );
  const lateDays = React.useCallback((p: ProjectWithRefs) => projectLateDays(p, orgToday), [orgToday]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = all
      .filter((p) => {
        switch (filter) {
          case 'My Projects':
            // Managers: projects I manage. ICs (Engineer): projects I'm assigned to (via tasks).
            return isEngineer
              ? myProjectIds.has(p.id)
              : p.project_manager_id === currentUser?.id;
          case 'Ongoing':
            return ONGOING.includes(p.status as string);
          case 'Completed':
            return COMPLETED.includes(p.status as string);
          case 'at-risk':
            return isAtRiskActual(p);
          // #1461 drill sets — each equals the set its dashboard figure sums/counts.
          case 'on-hand':
            return ON_HAND.includes(p.status as string);
          case 'delivery':
            return DELIVERY.includes(p.status as string);
          case 'ongoing-project':
            return p.status === 'Ongoing Project';
          case 'won':
            // get_win_rate wins: decided in the period, current status still on hand.
            return ON_HAND.includes(p.status as string)
              && projectDecidedWithinMonthWindow(p.decided_at, workingSet.from, workingSet.to);
          case 'decided':
            // get_win_rate's decided population: every project decided in the period.
            return projectDecidedWithinMonthWindow(p.decided_at, workingSet.from, workingSet.to);
          case 'over-budget':
            return isOverBudget(p);
          case 'late':
            return lateDays(p) !== null;
          default:
            return true;
        }
      })
      // #1983: customer, end customer, project manager, status, dates, contract value and the
      // classification fields all come from the filter builder's URL keys (projectFilterQuery).
      .filter((p) => matchesProjectBuilder(p, workingSet, canViewMoney))
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          (p.short_name ?? '').toLowerCase().includes(q) ||
          (p.pmo_project_number ?? '').toLowerCase().includes(q) ||
          (p.code ?? '').toLowerCase().includes(q) ||
          (p.client?.name ?? '').toLowerCase().includes(q) ||
          (p.client?.short_name ?? '').toLowerCase().includes(q) ||
          (p.end_client?.name ?? '').toLowerCase().includes(q) ||
          (p.end_client?.short_name ?? '').toLowerCase().includes(q),
      );
    // AC-IXD-DASH-W5-C2C N18 + #design-1115: worst first — at risk, then over budget, then late
    // (longest late first). Stable: rows with no exception keep their original relative order.
    // Applied to all views so the ordering is consistent regardless of the active segment.
    // Compute date and health ranks once per row, not on every sort comparison.
    return rows.map((project) => ({
      project,
      risk: isAtRiskActual(project) ? 0 : 1,
      over: isOverBudget(project) ? 0 : 1,
      late: -(lateDays(project) ?? 0),
    })).sort((a, b) => a.risk - b.risk || a.over - b.over || a.late - b.late)
      .map(({ project }) => project);
  }, [all, workingSet, filter, search, canViewMoney, currentUser?.id, isEngineer, myProjectIds, isAtRiskActual, isOverBudget, lateDays]);

  const filterKey = JSON.stringify([effectiveRole, currentUser?.id, workingSet, search]);
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const setPage = (next: number) => setPageState({ key: filterKey, page: next });
  const [pageSize, setPageSize] = usePageSize(50);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const pageRows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const visible = view === 'table' || view === 'cards' ? pageRows : [];
  // E03-REQ-07: the money and delivery reads start with the list, beside the health read. While health is
  // pending the page is the provisional order (late first); when health reorders it, the per-row cache reads
  // only the rows that joined the page.
  // ponytail: rows that leave the page after the health sort were read for nothing; fold health into the
  // money read only if that waste shows on the box.
  const detailIds = !isPending && !isError ? visible.map((p) => p.id) : [];
  const deliveryQuery = useProjectsDeliverySummary(detailIds);
  const moneyQuery = useProjectsMoneyCollection(detailIds);
  // E03-REQ-09: health still gates what a row shows, so the figures and the failure state are the same as
  // when the reads waited for it.
  const healthSettled = !healthPending && !healthError;
  const deliverySummary = healthSettled ? deliveryQuery.data : undefined;
  const deliveryPending = !healthSettled || deliveryQuery.isPending;
  const deliveryError = healthSettled && deliveryQuery.isError;
  const projectMoney = healthSettled ? moneyQuery.data : undefined;
  const moneyPending = healthPending || (!healthError && moneyQuery.isPending && moneyQuery.fetchStatus !== 'idle');
  const moneyError = healthError || moneyQuery.isError;
  const refetchMoney = () => healthError ? healthQuery.refetch() : moneyQuery.refetch();

  // The finding line's counts: across every project the list holds, so each clause can filter to its rows.
  const health = useMemo(() => ({
    total: all.length,
    atRisk: all.filter(isAtRiskActual).length,
    overBudget: all.filter(isOverBudget).length,
    late: all.filter((p) => lateDays(p) !== null).length,
  }), [all, isAtRiskActual, isOverBudget, lateDays]);

  // Dated milestones for the calendar view — one batched read for the visible set
  // (NFR-CAL-PERF-001). Gated on view === 'calendar' so the RPC is skipped on table/cards loads.
  const { data: milestoneDates, isPending: datesPending, isError: datesError, refetch: refetchDates } = useProjectsMilestoneDates(
    filtered.map((p) => p.id),
    view === 'calendar',
  );

  /**
   * The label for each status segment. The VALUE stays the untranslated English token — it is
   * `?filter=` URL state, analytics input and `filtersActive`'s comparison basis, so translating
   * it would break a shared drill-in link the moment the viewer's language differs from the
   * sender's. Only the word on the button moves.
   */
  const filterLabels: Record<StatusFilter, string> = {
    All: t('projects.filters.all', 'All'),
    'My Projects': t('projects.filters.myProjects', 'My Projects'),
    Ongoing: t('projects.filters.ongoing', 'Ongoing'),
    Completed: t('projects.filters.completed', 'Completed'),
    'at-risk': t('projects.filters.atRisk', 'At risk'),
    // #1461 drill values — URL-only (never rendered as a tab), so plain literals, no i18n keys.
    'on-hand': 'On hand',
    delivery: 'Delivery',
    'ongoing-project': 'In delivery',
    won: 'Won',
    decided: 'Decided',
    'over-budget': t('projects:health.overBudgetFilter', 'Over budget'),
    late: t('projects:health.lateFilter', 'Late'),
  };

  // Filter-select option lists (the tokened SelectField consumes {value,label});
  // the leading "All …" sentinel value is the cleared state.
  const customerFilterOptions = useMemo(
    () => [
      { value: 'All', label: t('projects.filters.allCustomers', 'All customers') },
      ...clientCompanies.map((c) => ({ value: c.id, label: companyDisplayName(c) })),
    ],
    [clientCompanies, t],
  );
  // #758 / RF-012: options come from actual end-customer associations (any company type); preserve a URL-restored selection if its row is outside this result set.
  const endCustomerFilterOptions = useMemo(() => {
    const associated = new Map<string, NonNullable<ProjectWithRefs['end_client']>>();
    for (const project of all) {
      if (project.end_client_id && project.end_client) associated.set(project.end_client_id, project.end_client);
    }
    // Keep a URL-restored selection visible even if its project is not in this result set.
    if (filterEndCustomer !== 'All' && !associated.has(filterEndCustomer)) {
      const selected = allCompanies.find((company) => company.id === filterEndCustomer);
      if (selected) associated.set(selected.id, selected);
    }
    return [
      { value: 'All', label: t('projects.filters.allEndCustomers', 'All end customers') },
      ...[...associated].map(([id, company]) => ({ value: id, label: companyDisplayName(company) })),
    ];
  }, [all, allCompanies, filterEndCustomer, t]);
  // #495: budget lines are a SECOND importer on this page. There is no budgets route to hang it on
  // (budget is a project tab, `appRouteConfig`), and the sheet is cross-project by construction —
  // its first column is a project ref (DD-BIMP-4).
  // ⚑ The batch id is minted ONCE per mount, exactly as `useProcurementCycleImport` does. It is
  // provenance, NOT the idempotency key: keying on it is what made 0072's re-run leak (DD-BIMP-3).
  const budgetImportBatchId = useMemo(() => crypto.randomUUID(), []);
  // FR-PRJUX-004/005: every PM option carries a nonempty visible label. A blank-name
  // assigned profile renders `Unnamed user · <short ID>` (still filters by its real ID);
  // the genuinely-unassigned filter is a non-ID sentinel, never a profile ID.
  const pmFilterOptions = useMemo(
    () => [
      { value: 'All', label: t('projects.filters.allManagers', 'All managers') },
      {
        value: UNASSIGNED_PROJECT_MANAGER,
        label: t('projects.unassigned', 'Unassigned'),
      },
      ...projectManagers.map((u) => ({
        value: u.id,
        label: projectManagerLabel({
          managerId: u.id,
          fullName: u.full_name,
          unassignedLabel: t('projects.unassigned', 'Unassigned'),
          unnamedUserLabel: t('projects.unnamedUser', 'Unnamed user'),
        }),
      })),
    ],
    [projectManagers, t],
  );

  const builderCount = activeBuilderCount(workingSet, canViewMoney);
  const filtersActive = builderCount > 0 || filter !== 'All' || search.trim() !== '';
  const hasNonDefaultFilter = builderCount > 0 || filter !== roleDefault || search.trim() !== '';

  // AC-PRJUX-002: Clear all returns the list to the role-default status (All for
  // PM/Admin, My Projects for Engineer), not a literal 'All', while clearing customer,
  // PM, and search — ONE working-set update plus the search reset (#683), so the URL and
  // controls move together and no second event drops the first call. Keeps the view.
  const clearFilters = () => {
    setSearch('');
    setWorkingSet(() =>
      parseListWorkingSet('projects', '', {
        projectsDefaultFilter: roleDefault,
        sessionView: readProjectView(),
      }),
    );
  };

  return { isEngineer, tasksPending, tasksError, refetchTasks, data, isPending, isError, refetch,
    clientCompaniesResult, companiesResult, projectManagersResult, workingSet, setWorkingSet, search, setSearch,
    filter, filterClient, filterEndCustomer, filterPM, view, onViewChange, calendarCursor, onCalendarCursorChange,
    all, filtered, pageRows, page: currentPage, pageSize, setPageSize: (size: number) => { setPageSize(size); setPage(1); }, setPage, availability: healthQuery.data, healthPending, deliverySummary, deliveryPending, deliveryError, projectMoney, moneyPending, moneyError, refetchMoney,
    isAtRiskActual, isOverBudget, lateDays, health, milestoneDates, datesPending, datesError, refetchDates, filterLabels, customerFilterOptions,
    endCustomerFilterOptions, pmFilterOptions, clientCompanies, projectManagers, budgetImportBatchId, builderCount, filtersActive, hasNonDefaultFilter, clearFilters };
}
