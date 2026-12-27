import { repositories } from '../repositories';
import { dashboardKey } from '../homeQueryKeys';
import { MONEY_QUERY_OPTIONS } from '../queryPolicies';

export const dashboardQuery = (orgId: string | undefined) => ({
  queryKey: dashboardKey(orgId),
  queryFn: () => repositories.dashboard.executive(),
  enabled: Boolean(orgId),
  ...MONEY_QUERY_OPTIONS,
});

export const salesPipelineQuery = (orgId: string | undefined) => ({
  queryKey: ['sales-pipeline', orgId] as const,
  queryFn: () => repositories.dashboard.salesPipeline(),
});
