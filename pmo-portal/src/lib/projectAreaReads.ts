import type { QueryClient } from '@tanstack/react-query';
import { can, isDeliveryRole, listsPurchaseDocuments, moneyScoped, seesEveryProjectBudget } from '@/src/auth/policy';
import { projectOverviewFlags } from '@/src/auth/projectOverviewAccess';
import type { EarlyIdentity } from './earlyPrimaryRead';
import { INCIDENTS_PAGE_SIZE } from './db/incidentsPageSize';
import { isPriceVisibilityResolved } from './priceReadPath';
import { projectBudgetPositionsQuery, projectOverviewQuery, projectTabCountsQuery, projectTasksQuery } from './projectRouteQueries';
import { areaFromParam, type Area } from './projectDetailAreas';
import { workOrderBillingQuery } from './routeQueries/useWorkOrderBilling';
import { billingReconciliationPageQuery, claimBillingTraceQuery } from './routeQueries/useBillingStages';
import { projectClaimsQuery } from './routeQueries/useProgressBilling';
import { budgetVersionsQuery, erpPurchasesQuery, milestonesQuery, moneyScopeQuery, projectAcceptancesQuery, projectDocumentsQuery, projectDrawdownQuery, projectOrdersTableQuery, projectWorkOrderLinesQuery, projectWorkOrdersQuery, projectTasksTabQuery, incidentsCountQuery, incidentsPageQuery, projectProcurementsQuery, salesInvoicesQuery } from './routeQueries/projectArea';

interface AreaRead {
  queryKey: readonly unknown[];
  queryFn: (context: { signal: AbortSignal; client: QueryClient }) => Promise<unknown>;
  staleTime?: number;
  /** Starts only once the money-scope read has answered and lists this project: the page's own check, asked earlier. */
  afterMoneyScope?: boolean;
  /** Starts only once the money-scope read has answered without this project: the section then shows the Overview. */
  outsideMoneyScope?: boolean;
}

/** What the Overview shows to a person without the project's money: their open tasks and the phases. Neither carries a price. */
const deliveryOverviewReads = (orgId: string, projectId: string): AreaRead[] => [projectTasksQuery(orgId, projectId), milestonesQuery(orgId, projectId)];

/** The sections a person without the project's money does not have (`useVisibleAreas`): their address shows the Overview. */
const MONEY_SECTIONS = ['budget', 'contract', 'procurement'];

/** The record kinds of an address that opens a claim drawer on the Contract section. */
const CLAIM_RECORDS = ['billingClaim', 'workOrderClaim'];

/** The address parameters that make the Issues tab read a different page. */
const ISSUE_PARAMS = ['status', 'q', 'due', 'page', 'pageSize'];

/**
 * What a project section shows first, read with the navigation instead of after its code has loaded. The keys and
 * permission checks are the sections' own, and the database still decides what each person may read.
 * A Project Manager's money scope (the page's own read, same key) starts with the project row on every section.
 * `tab` is the address part: an old address (billing, work-orders, schedule, team) starts the reads of the section it opens.
 */
export function projectAreaReads(client: QueryClient, identity: EarlyIdentity, projectId: string, tab: string | undefined, params: URLSearchParams): AreaRead[] {
  const area = areaFromParam(tab);
  const scope = moneyScoped(identity.profileRole, identity.builtInRoleKey ?? null) ? [moneyScopeQuery(identity.userId)] : [];
  const outside = scope.length && MONEY_SECTIONS.includes(area)
    ? deliveryOverviewReads(identity.orgId, projectId).map((read) => ({ ...read, outsideMoneyScope: true })) : [];
  return [...scope, ...sectionReads(client, identity, projectId, area, params), ...outside];
}

/** The tab counts, on every section. Purchases are counted only for a person who has that tab, so a Project Manager's read waits for the scope answer. */
export function projectTabCountReads({ orgId, profileRole, builtInRoleKey = null }: EarlyIdentity, projectId: string): AreaRead[] {
  const counts = projectTabCountsQuery(orgId, projectId, true);
  if (!moneyScoped(profileRole, builtInRoleKey)) return [counts];
  return [{ ...counts, afterMoneyScope: true }, { ...projectTabCountsQuery(orgId, projectId, false), outsideMoneyScope: true }];
}

function sectionReads(client: QueryClient, identity: EarlyIdentity, projectId: string, area: Area, params: URLSearchParams): AreaRead[] {
  const { orgId, profileRole, builtInRoleKey = null } = identity;
  const may = (action: Parameters<typeof can>[0], entity: Parameters<typeof can>[1]) => can(action, entity, { realRole: profileRole, builtInRoleKey });
  // An Engineer has no Budget section, and has the Contract section only with a right to see progress claims.
  if (isDeliveryRole(profileRole) && (area === 'budget' || (area === 'contract' && !may('view', 'progressClaim')))) return deliveryOverviewReads(orgId, projectId);
  if (area === 'procurement') {
    // The section reads its rows for every role that opens it; an Engineer's list shows no accounting documents.
    // A Project Manager has the section only on a project in their money scope, so their reads wait for that answer.
    const afterMoneyScope = moneyScoped(profileRole, builtInRoleKey);
    return [projectProcurementsQuery(orgId, projectId, true), ...(listsPurchaseDocuments(profileRole) ? [erpPurchasesQuery(orgId, projectId)] : [])].map((read) => ({ ...read, afterMoneyScope }));
  }
  if (area === 'tasks') {
    // Neither read carries a price. The tab's own hooks use these keys, so they find the read already started.
    return [projectTasksTabQuery(orgId, projectId), milestonesQuery(orgId, projectId)];
  }
  if (area === 'contract') {
    // The contract summary is the page's `useContractBatch` read under the same key. The page starts it for a person in
    // money scope who may view invoices, after the project row. Here it starts at once for a role that sees every project's
    // money, and for a Project Manager once the scope read lists the project.
    if (!isPriceVisibilityResolved() || !may('view', 'salesInvoice')) return [];
    // The section draws its figures only after the invoices and the billing per order, so they start with the summary.
    const billing = workOrderBillingQuery(orgId, projectId);
    const startOnly = ({ queryKey, queryFn }: { queryKey: readonly unknown[]; queryFn: () => Promise<unknown> }) => ({ queryKey, queryFn });
    const claimId = CLAIM_RECORDS.includes(params.get('openType') ?? '') && may('view', 'progressClaim') ? params.get('open') : null;
    return [
      projectOverviewQuery(client, orgId, projectId, { money: true, commitments: false, budget: false }),
      salesInvoicesQuery(orgId, projectId),
      startOnly(billing),
      startOnly(projectWorkOrdersQuery({ org_id: orgId, id: identity.userId, role: profileRole, manager_id: identity.managerId ?? null }, projectId)),
      // The parts below the figures. They are drawn after the top, but waiting to ask made each part arrive on its own (#3757).
      projectDrawdownQuery(orgId, projectId),
      projectWorkOrderLinesQuery(orgId, projectId),
      projectAcceptancesQuery(orgId, projectId),
      ...(may('view', 'progressClaim') ? [startOnly(projectClaimsQuery(orgId, projectId))] : []),
      startOnly(billingReconciliationPageQuery(orgId, projectId, 0)),
      // The address opens a claim: its stages and documents start here, not after the page is drawn (#3512).
      ...(claimId ? [startOnly(claimBillingTraceQuery(orgId, claimId, projectId)), projectDocumentsQuery(orgId, projectId)] : []),
    ].map((read) => ({ ...read, afterMoneyScope: moneyScoped(profileRole, builtInRoleKey) }));
  }
  if (area === 'orders') {
    // The table's figures follow the page's own rights. A Project Manager's figures wait until the scope read lists the project.
    if (!isPriceVisibilityResolved() || !may('view', 'workOrder')) return [];
    const viewer = { orgId, id: identity.userId, role: profileRole };
    const withMoney = projectOrdersTableQuery(viewer, projectId, may('view', 'salesInvoice'), may('view', 'workOrderPlan'));
    if (!moneyScoped(profileRole, builtInRoleKey)) {
      // The phases and the header's budget use: the page showed a loading part until each was read (#3785).
      return [withMoney, milestonesQuery(orgId, projectId), ...(may('view', 'salesInvoice') ? [projectBudgetPositionsQuery(orgId, [projectId])] : [])];
    }
    // On a project outside their scope the page asks for the same orders without the money figures.
    return [{ ...withMoney, afterMoneyScope: true }, { ...projectOrdersTableQuery(viewer, projectId, false, false), outsideMoneyScope: true }];
  }
  if (area === 'budget') {
    // A Project Manager's lens depends on the money scope: the versions start once it lists the project. The budget total does not start here.
    if (moneyScoped(profileRole, builtInRoleKey)) return isPriceVisibilityResolved() ? [{ ...budgetVersionsQuery(orgId, projectId), afterMoneyScope: true }] : [];
    // The budget lines carry prices: start only once the price answer is known, and only for the roles that always
    // see this tab with the money lens. A Project Manager's lens depends on the project row, so that role waits for it.
    if (!isPriceVisibilityResolved() || !seesEveryProjectBudget(profileRole)) return [];
    return [budgetVersionsQuery(orgId, projectId)];
  }
  if (area === 'issues') {
    if (ISSUE_PARAMS.some((key) => params.get(key))) return [];
    return [incidentsPageQuery(orgId, { page: 1, pageSize: INCIDENTS_PAGE_SIZE, projectId }), incidentsCountQuery(orgId, { projectId })];
  }
  // Activity is a drawer over the Overview; its own history read has already started.
  if (area === 'overview' || area === 'activity') {
    const flags = projectOverviewFlags({ may, realRole: profileRole });
    const scoped = moneyScoped(profileRole, builtInRoleKey);
    // Outside the project the server refuses a Project Manager's summary when it asks for money, so these reads wait for the scope answer.
    const withMoney = [
      // The summary carries prices and does not wait for the price answer by itself, so it starts only once that is known.
      ...(isPriceVisibilityResolved() ? [projectOverviewQuery(client, orgId, projectId, flags)] : []),
      ...(flags.budget && flags.money ? [salesInvoicesQuery(orgId, projectId)] : []),
      ...(flags.budget && flags.commitments ? [projectProcurementsQuery(orgId, projectId)] : []),
    ].map((read) => ({ ...read, afterMoneyScope: scoped }));
    if (!scoped) return [projectTasksQuery(orgId, projectId), ...withMoney];
    // Outside it the page's own summary read (same key) brings the phases and the comment count only, instead of failing first (#3785).
    const { queryFn } = projectOverviewQuery(client, orgId, projectId, { money: false, commitments: false, budget: false });
    const { queryKey } = projectOverviewQuery(client, orgId, projectId, flags);
    return [projectTasksQuery(orgId, projectId), ...withMoney, { queryKey, queryFn, outsideMoneyScope: true }];
  }
  return [];
}
