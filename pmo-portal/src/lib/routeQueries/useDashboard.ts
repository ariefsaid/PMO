import { repositories } from '../repositories';
import { dashboardKey } from '../homeQueryKeys';
import { MONEY_QUERY_OPTIONS } from '../queryPolicies';

export const dashboardQuery = (orgId: string | undefined) => ({
  queryKey: dashboardKey(orgId),
  queryFn: () => repositories.dashboard.executive(),
  enabled: Boolean(orgId),
  ...MONEY_QUERY_OPTIONS,
});
