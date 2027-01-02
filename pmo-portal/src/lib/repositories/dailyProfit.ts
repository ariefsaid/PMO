/**
 * Daily profit repository. The page module imports it directly, not through `repositories`: a lazy entry there is one more
 * script file, and the build is at its limit (chunkCount.test.ts).
 */
import * as dal from '@/src/lib/db/dailyProfit';
import { wrap } from './repositoryErrors';
import type { DailyProfitRepository } from './contracts/dailyProfit';

export const dailyProfitRepository: DailyProfitRepository = {
  page: (filter) => wrap(() => dal.dailyProfitPage(filter)),
  projects: (filter) => wrap(() => dal.dailyProfitProjects(filter)),
  file: (from, to) => wrap(() => dal.dailyProfitFile(from, to)),
  day: (projectId, date) => wrap(() => dal.dailyProfitDay(projectId, date)),
  leftOut: (from, to) => wrap(() => dal.dailyProfitLeftOut(from, to)),
};
