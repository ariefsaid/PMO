/** Dashboard repository implementation. */
import {
  getExecutiveDashboard,
  getPMDashboardProjects,
  getWinRate,
  getLossBreakdown,
  getSalesPipeline,
  getFinanceBudgetReview,
  listDealProjects,
} from '@/src/lib/db/dashboard';
import { wrap } from './repositoryErrors';
import type { supabase } from '@/src/lib/supabase/client';
import type { DashboardRepository } from './contracts/dashboard';

export const sessionDashboardReads = { executive: (client: typeof supabase) => wrap(() => getExecutiveDashboard(client)) };

export const dashboardRepository: DashboardRepository = {
  executive: () => wrap(() => getExecutiveDashboard()),
  pmProjects: () => wrap(() => getPMDashboardProjects()),
  winRate: (from, to) => wrap(() => getWinRate(from, to)),
  lossBreakdown: (from, to) => wrap(() => getLossBreakdown(from, to)),
  salesPipeline: () => wrap(() => getSalesPipeline()),
  financeBudgetReview: () => wrap(() => getFinanceBudgetReview()),
  dealProjects: (statuses) => wrap(() => listDealProjects(statuses)),
};
