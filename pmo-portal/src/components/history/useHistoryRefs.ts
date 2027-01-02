import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueries } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { repositories } from '@/src/lib/repositories';
import { WORK_ORDER_LISTS_KEY } from '@/src/hooks/useWorkOrderLists';
import { workOrderListRepository } from '@/src/lib/repositories/workOrderLists';
import { useProcurementDetail } from '@/src/hooks/useProcurementDetail';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { companyDisplayName } from '@/src/lib/companyDisplayName';
import type { NameSource, RefSource } from './historyFields';
import type { HistoryNameKind } from '@/src/lib/repositories/types';

/** id → display name, per source list. A miss renders "Unavailable" (never a raw uuid). */
export type RefMaps = Record<RefSource | NameSource, Map<string, string>>;
export interface HistoryRefsResult {
  refs: RefMaps;
  /** actor id → the job role they held when the record's history is read (M7: name, role, date, time). */
  roles: Map<string, string>;
  nameLookupFailed: boolean;
  /** Initial page actor and person labels are still being resolved. */
  firstPageNamesLoading: boolean;
}

const joinName = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' ');

/**
 * The name lookups the History view needs, from the SAME cached queries the pickers and project tabs
 * Referenced people and records are fetched by the IDs on each loaded page; archived
 * companies remain available by ID.
 */
export function useHistoryRefs(args: {
  entityType: string;
  entityId: string;
  enabled: boolean;
  companyIdsByPage: string[][];
  profileIdsByPage: string[][];
  taskIdsByPage: string[][];
  milestoneIdsByPage: string[][];
  workOrderIdsByPage: string[][];
  procurementIdsByPage: string[][];
  budgetVersionIdsByPage: string[][];
  budgetLineIdsByPage: string[][];
  recordIdsByPage?: Array<Partial<Record<HistoryNameKind, string[]>>>;
  /** A loaded event names a work order type (#3952): only then is the organisation's type list read. */
  namesWorkOrderType?: boolean;
}): HistoryRefsResult {
  const { entityType, entityId, enabled, companyIdsByPage, profileIdsByPage, taskIdsByPage, milestoneIdsByPage, workOrderIdsByPage, procurementIdsByPage, budgetVersionIdsByPage, budgetLineIdsByPage, recordIdsByPage = [], namesWorkOrderType = false } = args;
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const roleName = useBuiltInRoleName();

  const profilePages = useQueries({
    queries: profileIdsByPage.map((ids, page) => ({
      queryKey: ['history-profile-ids', orgId, entityType, entityId, page, ids],
      queryFn: () => repositories.recordHistory.lookupProfiles(ids),
      enabled: Boolean(orgId) && enabled && ids.length > 0,
      staleTime: 5 * 60_000,
    })),
    combine: (results) => ({ data: results.map((query) => query.data), firstPending: Boolean(results[0]?.isPending) }),
  });
  const profiles = useMemo(() => profilePages.data.flatMap((page) => page ?? []), [profilePages.data]);

  // Project lists: an empty id keeps each hook disabled off the project History.
  const projectId = enabled && entityType === 'project' ? entityId : '';
  const taskPages = useQueries({
    queries: taskIdsByPage.map((ids, page) => ({
      queryKey: ['history-task-ids', orgId, projectId, page, ids],
      queryFn: () => repositories.task.listByIds(ids, projectId),
      enabled: Boolean(orgId && projectId) && ids.length > 0,
      staleTime: 5 * 60_000,
    })),
    combine: (results) => results.map((query) => query.data),
  });
  const taskNames = useMemo(() => new Map(taskPages.flatMap((rows) => (rows ?? [])
    .filter((task) => task.project_id === projectId).map((task) => [task.id, task.name] as [string, string]))), [taskPages, projectId]);
  const milestonePages = useQueries({
    queries: milestoneIdsByPage.map((ids, page) => ({
      queryKey: ['history-milestone-ids', orgId, projectId, page, ids],
      queryFn: () => repositories.recordHistory.lookupMilestones(projectId, ids),
      enabled: Boolean(orgId && projectId) && ids.length > 0,
      staleTime: 5 * 60_000,
    })),
    combine: (results) => results.map((query) => query.data),
  });
  const milestoneNames = useMemo(() => new Map(milestonePages.flatMap((rows) => (rows ?? [])
    .map((milestone) => [milestone.id, milestone.name] as [string, string]))), [milestonePages]);
  const workOrderPages = useQueries({
    queries: workOrderIdsByPage.map((ids, page) => ({
      queryKey: ['history-work-order-ids', orgId, projectId, page, ids],
      queryFn: () => repositories.recordHistory.lookupWorkOrders(projectId, ids),
      enabled: Boolean(orgId && projectId) && ids.length > 0,
      staleTime: 5 * 60_000,
    })),
    combine: (results) => results.map((query) => query.data),
  });
  const workOrderNames = useMemo(() => new Map(workOrderPages.flatMap((rows) => (rows ?? [])
    .map((order) => [order.id, joinName(order.wo_number, order.title)] as [string, string]))), [workOrderPages]);
  const procurementPages = useQueries({
    queries: procurementIdsByPage.map((ids, page) => ({
      queryKey: ['history-procurement-ids', orgId, projectId, page, ids],
      queryFn: () => repositories.recordHistory.lookupProcurements(projectId, ids),
      enabled: Boolean(orgId && projectId) && ids.length > 0,
      staleTime: 5 * 60_000,
    })),
    combine: (results) => results.map((query) => query.data),
  });
  const procurementNames = useMemo(() => new Map(procurementPages.flatMap((rows) => (rows ?? [])
    .map((purchase) => [purchase.id, joinName(purchase.code, purchase.title)] as [string, string]))), [procurementPages]);
  const budgetVersionPages = useQueries({
    queries: budgetVersionIdsByPage.map((ids, page) => ({
      queryKey: ['history-budget-version-ids', orgId, projectId, page, ids],
      queryFn: () => repositories.recordHistory.lookupBudgetVersions(projectId, ids),
      enabled: Boolean(orgId && projectId) && ids.length > 0,
      staleTime: 5 * 60_000,
    })),
    combine: (results) => results.map((query) => query.data),
  });
  const budgetLinePages = useQueries({
    queries: budgetLineIdsByPage.map((ids, page) => ({
      queryKey: ['history-budget-line-ids', orgId, projectId, page, ids],
      queryFn: () => repositories.recordHistory.lookupBudgetLines(projectId, ids),
      enabled: Boolean(orgId && projectId) && ids.length > 0,
      staleTime: 5 * 60_000,
    })),
    combine: (results) => results.map((query) => query.data),
  });
  const versionNames = useMemo(() => new Map(budgetVersionPages.flatMap((rows) => (rows ?? [])
    .map((version) => [version.id, version.name || `v${version.version}`] as [string, string]))), [budgetVersionPages]);
  const lineNames = useMemo(() => new Map(budgetLinePages.flatMap((rows) => (rows ?? [])
    .map((line) => [line.id, line.description || budgetCategoryLabel(line.category, t)] as [string, string]))), [budgetLinePages, t]);
  // #878: on a procurement History the four purchase documents are named from the SAME cached detail
  // query the page itself uses; the hook stays idle (undefined id → disabled) off a procurement.
  const procDetail = useProcurementDetail(enabled && entityType === 'procurement' ? entityId : undefined);
  // Each loaded history page owns its own query, so appending a page never re-reads the IDs
  // from earlier pages. The organization and record remain part of every cache key.
  const eventNames = useQueries({ queries: recordIdsByPage.map((ids, page) => {
    const nameIdsKey = Object.entries(ids).map(([kind, values]) => `${kind}:${(values ?? []).join(',')}`).join('|');
    return {
      queryKey: ['record-history-names', orgId, entityType, entityId, page, nameIdsKey],
      queryFn: () => repositories.recordHistory.lookupNames(ids),
      enabled: Boolean(orgId) && enabled && Boolean(nameIdsKey),
      staleTime: 5 * 60_000,
    };
  }), combine: (results) => ({ data: results.map((query) => query.data), failed: results.some((query) => query.isError) }) });
  const eventNamesData = useMemo(() => {
    const mergedNames: Record<string, Map<string, string>> = {};
    for (const page of eventNames.data) {
      for (const [kind, names] of Object.entries(page ?? {})) {
        const merged = mergedNames[kind] ??= new Map();
        for (const [id, name] of names) merged.set(id, name);
      }
    }
    return mergedNames;
  }, [eventNames.data]);
  // The list holds the archived types too, and the work order page has usually read it already.
  const workOrderTypes = useQueries({
    queries: (orgId && enabled && namesWorkOrderType ? [orgId] : []).map((org) => ({
      queryKey: [WORK_ORDER_LISTS_KEY, org, 'type'], queryFn: () => workOrderListRepository.types(), staleTime: 5 * 60_000,
    })),
    combine: (results) => ({ data: results[0]?.data, failed: Boolean(results[0]?.isError) }),
  });
  const nameLookupFailed = eventNames.failed || workOrderTypes.failed;

  const companies = useQueries({
    queries: companyIdsByPage.map((ids, page) => ({
      queryKey: ['history-company-ids', orgId, entityType, entityId, page, ids],
      queryFn: () => repositories.company.getMany(ids),
      enabled: Boolean(orgId) && enabled && ids.length > 0,
      staleTime: 5 * 60_000,
    })),
    combine: (results) => results.map((query) => query.data),
  });
  const companyNames = useMemo(() => new Map(companies.flatMap((page) => (page ?? []).map((company) =>
    [company.id, companyDisplayName(company)] as [string, string]))), [companies]);
  const firstPageNamesLoading = Boolean(orgId) && enabled && Boolean(profileIdsByPage[0]?.length) && profilePages.firstPending;

  return useMemo(() => {
    const docs = procDetail.data;
    return {
      refs: {
        profiles: new Map(profiles.map((p) => [p.id, p.full_name ?? ''])),
        companies: companyNames,
        tasks: taskNames,
        milestones: milestoneNames,
        procurements: procurementNames,
        workOrders: workOrderNames,
        workOrderTypes: new Map((workOrderTypes.data ?? []).map((entry) => [entry.id, entry.label])),
        budgetVersions: versionNames,
        budgetLines: lineNames,
        // The document number, else the reference — the words a purchase reader knows the row by.
        purchaseRequests: new Map([...(docs?.purchase_requests ?? []).map((d) => [d.id, joinName(d.pr_number, d.reference_number)] as [string, string]), ...(eventNamesData?.purchase_request ?? new Map())]),
        rfqs: new Map([...(docs?.rfqs ?? []).map((d) => [d.id, joinName(d.rfq_number, d.reference_number)] as [string, string]), ...(eventNamesData?.rfq ?? new Map())]),
        purchaseOrders: new Map([...(docs?.purchase_orders ?? []).map((d) => [d.id, joinName(d.po_number, d.reference_number)] as [string, string]), ...(eventNamesData?.purchase_order ?? new Map())]),
        payments: new Map([...(docs?.payments ?? []).map((d) => [d.id, joinName(d.pay_number, d.reference_number)] as [string, string]), ...(eventNamesData?.payment ?? new Map())]),
        salesInvoices: eventNamesData?.sales_invoice ?? new Map(),
        projects: eventNamesData?.project ?? new Map(),
        procurementInvoices: eventNamesData?.procurement_invoice ?? new Map(),
        withholdingSlipBills: eventNamesData?.vendor_withholding_slip_bill ?? new Map(),
      },
      // M7: each history event names the person's job role, so "who did it" is complete on screen.
      roles: new Map(profiles.flatMap((p) => {
        const label = p.built_in_role ? roleName(p.built_in_role) : (p.role ?? '');
        return label ? [[p.id, label] as const] : [];
      })),
      nameLookupFailed,
      firstPageNamesLoading,
    };
  }, [
    companyNames, profiles, taskNames, milestoneNames, procurementNames,
    workOrderNames, workOrderTypes.data, versionNames, lineNames, procDetail.data, eventNamesData, nameLookupFailed, firstPageNamesLoading, roleName,
  ]);
}
