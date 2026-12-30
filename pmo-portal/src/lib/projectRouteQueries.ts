import type { QueryClient } from '@tanstack/react-query';
import type { projectOverviewFlags } from '@/src/auth/projectOverviewAccess';
import { repositories } from './repositories';
import { externalDomainOwnershipKey } from '@/src/hooks/approvalsQueryKeys';

type PositionRead = { sequence: number; settled?: boolean; failed?: boolean; fallback?: { sequence: number; apply: () => void } };
const positionReads = new WeakMap<QueryClient, Map<string, PositionRead>>();
let positionSequence = 0;
function positionKey(orgId: string | undefined, projectId: string) { return `${orgId ?? ''}:${projectId}`; }
function markPositionRead(client: QueryClient, key: string) {
  let reads = positionReads.get(client);
  if (!reads) { reads = new Map(); positionReads.set(client, reads); }
  const token: PositionRead = { sequence: ++positionSequence, fallback: reads.get(key)?.fallback };
  reads.set(key, token);
  return token;
}

function recoverPositionRead(client: QueryClient, key: string, token: PositionRead) {
  // Let the query settle as an error first, then restore the most recent successful older snapshot.
  token.settled = true;
  token.failed = true;
  setTimeout(() => {
    if (positionReads.get(client)?.get(key) === token) token.fallback?.apply();
    token.fallback = undefined;
  }, 0);
}

/** Coordinate one shared cache entry across overview and standalone reads. */
async function seedMoneySection(qc: QueryClient, orgId: string | undefined, projectId: string,
  section: 'project-finances' | 'project-billing', token: PositionRead, value: unknown) {
  if (value === undefined) return;
  const id = `${section}:${positionKey(orgId, projectId)}`;
  const key = [section, orgId, projectId] as const;
  const seed = () => qc.setQueryData(key, value);
  if (positionReads.get(qc)?.get(id) === token) {
    await qc.cancelQueries({ queryKey: key, exact: true });
    if (positionReads.get(qc)?.get(id) === token) { seed(); token.fallback = undefined; }
  } else {
    const newer = positionReads.get(qc)?.get(id);
    if (newer && (!newer.settled || newer.failed) && (!newer.fallback || newer.fallback.sequence < token.sequence)) {
      newer.fallback = { sequence: token.sequence, apply: () => {
        if (qc.getQueryState(key) || qc.getQueryCache().findAll({ queryKey: ['project-overview-read', orgId, projectId] }).length > 0) seed();
      } };
      if (newer.failed) { newer.fallback.apply(); newer.fallback = undefined; }
    }
  }
}

function projectMoneySectionQuery<T>(orgId: string | undefined, projectId: string,
  section: 'project-finances' | 'project-billing', read: () => Promise<T>) {
  return {
    queryKey: [section, orgId, projectId],
    queryFn: async ({ client }: { client: QueryClient }) => {
      const id = `${section}:${positionKey(orgId, projectId)}`;
      const token = markPositionRead(client, id);
      try {
        const result = await read();
        token.settled = true;
        if (positionReads.get(client)?.get(id) === token) token.fallback = undefined;
        return result;
      } catch (error) {
        recoverPositionRead(client, id, token);
        throw error;
      }
    },
  };
}

export const projectFinancesQuery = (orgId: string | undefined, projectId: string) =>
  projectMoneySectionQuery(orgId, projectId, 'project-finances', () => repositories.revenue.getProjectFinances(projectId));
export const projectBillingQuery = (orgId: string | undefined, projectId: string) =>
  projectMoneySectionQuery(orgId, projectId, 'project-billing', () => repositories.progressBilling.summary(projectId));

export function projectOverviewQuery(qc: QueryClient, orgId: string | undefined, projectId: string, flags: ReturnType<typeof projectOverviewFlags>) {
  return {
    queryKey: ['project-overview-read', orgId, projectId, flags],
    queryFn: async () => {
      const positionId = positionKey(orgId, projectId);
      const positionToken = flags.money ? markPositionRead(qc, positionId) : undefined;
      const financeId = `project-finances:${positionId}`;
      const billingId = `project-billing:${positionId}`;
      const financeToken = flags.money ? markPositionRead(qc, financeId) : undefined;
      const billingToken = flags.money ? markPositionRead(qc, billingId) : undefined;
      let read: Awaited<ReturnType<typeof repositories.projectOverview.read>>;
      try { read = await repositories.projectOverview.read(projectId, flags); }
      catch (error) {
        if (positionToken) recoverPositionRead(qc, positionId, positionToken);
        if (financeToken) recoverPositionRead(qc, financeId, financeToken);
        if (billingToken) recoverPositionRead(qc, billingId, billingToken);
        throw error;
      }
      if (positionToken) positionToken.settled = true;
      if (financeToken) financeToken.settled = true;
      if (billingToken) billingToken.settled = true;
      const seed = (key: readonly unknown[], value: unknown) => {
        if (value !== undefined) qc.setQueryData(key, value);
      };
      if (financeToken) await seedMoneySection(qc, orgId, projectId, 'project-finances', financeToken, read.finances);
      if (billingToken) await seedMoneySection(qc, orgId, projectId, 'project-billing', billingToken, read.billing);
      if (read.budgetPositions !== undefined && positionReads.get(qc)?.get(positionId) === positionToken) {
        // A later overview supersedes an older in-flight leaf; cancellation prevents that leaf from writing back.
        await qc.cancelQueries({ queryKey: ['project-budget-positions', orgId, projectId], exact: true });
        if (positionReads.get(qc)?.get(positionId) === positionToken) {
          seed(['project-budget-positions', orgId, projectId], read.budgetPositions);
          if (positionToken) positionToken.fallback = undefined;
        }
      }
      else if (read.budgetPositions !== undefined && positionToken) {
        const newer = positionReads.get(qc)?.get(positionId);
        if (newer && (!newer.settled || newer.failed) && (!newer.fallback || newer.fallback.sequence < positionToken.sequence)) {
          newer.fallback = { sequence: positionToken.sequence, apply: () => {
            const cache = qc.getQueryCache();
            if (qc.getQueryState(['project-budget-positions', orgId, projectId]) || cache.findAll({ queryKey: ['project-overview-read', orgId, projectId] }).length > 0) {
              seed(['project-budget-positions', orgId, projectId], read.budgetPositions);
            }
          } };
          if (newer.failed) { newer.fallback.apply(); newer.fallback = undefined; }
        }
      }
      seed(['boq-items', orgId, projectId], read.boqItems);
      seed(['budget-versions', orgId, projectId], read.budgetVersions ?? undefined);
      seed(['project-committed-spend', orgId, projectId], read.committedSpend);
      seed(externalDomainOwnershipKey(orgId), read.externalDomainOwnership);
      seed(['org-reads-erp-ledger', orgId], read.readsErpLedger);
      seed(['milestones', orgId, projectId], read.milestones);
      seed(['project-comment-count', orgId, projectId], read.commentCount);
      seed(['fx-context', orgId ?? ''], read.fxContext ?? undefined);
      return read;
    },
    enabled: Boolean(orgId && projectId),
    retry: false,
    // A read the navigation prefetch saw fail (a project this login may not open) is not sent again when the page mounts; the leaf hooks read for themselves.
    retryOnMount: false,
  };
}

/** The counts on the project page's tabs (#2133). A failed read shows no number, so it is not sent again. */
export const projectTabCountsQuery = (orgId: string | undefined, projectId: string, includeProcurement: boolean) => ({
  queryKey: ['project-tab-counts', orgId, projectId, includeProcurement],
  queryFn: () => repositories.projectTabs.counts(projectId, includeProcurement),
  retry: false,
  retryOnMount: false,
});

export const projectBudgetPositionsQuery = (orgId: string | undefined, ids: string[]) => {
  const stableIds = [...new Set(ids)].sort();
  return {
    queryKey: ['project-budget-positions', orgId, stableIds.join(',')],
    queryFn: async ({ signal, client }: { signal: AbortSignal; client: QueryClient }) => {
      const id = stableIds.length === 1 ? positionKey(orgId, stableIds[0]) : undefined;
      const token = id ? markPositionRead(client, id) : undefined;
      try {
        const result = await repositories.projectMoney.budgetPositions(stableIds, signal);
        if (token) token.settled = true;
        if (token && id && positionReads.get(client)?.get(id) === token) token.fallback = undefined;
        return result;
      }
      catch (error) {
        if (id && token) recoverPositionRead(client, id, token);
        throw error;
      }
    },
    staleTime: 15_000,
  };
};

export const projectTasksQuery = (orgId: string | undefined, projectId: string) => ({
  queryKey: ['tasks', orgId, projectId],
  queryFn: ({ signal }: { signal: AbortSignal }) => repositories.task.list(projectId, { signal }),
});
