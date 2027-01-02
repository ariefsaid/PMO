import type {
  CostGroupKey, CostMark, DailyProfitChange, DailyProfitDay, DailyProfitFilter, DailyProfitListFilter, DailyProfitPage, DailyProfitProjects,
  DailyProfitSetup, LeftOutList,
} from '@/src/lib/dailyProfit/contract';

/** The reads of the daily profit screen. Only the page module loads them. */
export interface DailyProfitRepository {
  page(filter: DailyProfitFilter): Promise<DailyProfitPage>;
  projects(filter: DailyProfitListFilter): Promise<DailyProfitProjects>;
  day(projectId: string, date: string): Promise<DailyProfitDay>;
  changes(filter: DailyProfitFilter): Promise<DailyProfitChange[]>;
  leftOut(from: string, to: string): Promise<LeftOutList>;
}

/** The settings of the cost group and fuel price cards. Only the Project setup panel loads them. */
export interface DailyProfitSetupRepository {
  setup(): Promise<DailyProfitSetup>;
  /** Saves only the named settings. The ledger accounts are Admin only. */
  saveSettings(p: Partial<Pick<DailyProfitSetup['settings'], 'fuelMethod' | 'fuelItemIds' | 'erpOnlyAccounts'>>): Promise<void>;
  /** A null name gives back the name of the app. */
  saveGroup(p: { key: CostGroupKey; name: string | null; mark: CostMark }): Promise<void>;
  saveFuelPrice(p: { startsOn: string; pricePerLitre: number; currency: string }): Promise<void>;
  archiveFuelPrice(id: string): Promise<void>;
}
