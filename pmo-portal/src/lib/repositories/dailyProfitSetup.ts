/** Daily profit settings repository. The Project setup cards import it directly, so the build adds no script file for it. */
import * as dal from '@/src/lib/db/dailyProfitSetup';
import { wrap } from './repositoryErrors';
import type { DailyProfitSetupRepository } from './contracts/dailyProfit';

export const dailyProfitSetupRepository: DailyProfitSetupRepository = {
  setup: () => wrap(() => dal.getDailyProfitSetup()),
  saveSettings: (p) => wrap(() => dal.saveDailyProfitSettings(p)),
  saveGroup: (p) => wrap(() => dal.saveDailyCostGroup(p)),
  saveFuelPrice: (p) => wrap(() => dal.saveFuelPrice(p)),
  archiveFuelPrice: (id) => wrap(() => dal.archiveFuelPrice(id)),
};
