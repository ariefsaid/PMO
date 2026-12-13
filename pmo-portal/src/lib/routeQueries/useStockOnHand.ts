import { repositories } from '../repositories';
import type { StockOnHandPageFilter } from '../db/stockReports';
export const stockOnHandPageQuery = (orgId: string | undefined, filters: StockOnHandPageFilter) => ({
  queryKey: ['stock-on-hand', orgId, 'page', filters] as const,
  queryFn: () => repositories.stock.reports.onHandPage(filters),
});
