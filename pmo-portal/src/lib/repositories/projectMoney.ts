/** Project money repository implementation. */
import { getMoneyProjectIds, getProjectBudgetPositions, getProjectListHealth, getProjectsMoneyCollection } from '@/src/lib/db/projectMoney';
import { wrap } from './repositoryErrors';
import type { supabase } from '@/src/lib/supabase/client';
import type { ProjectMoneyRepository } from './contracts/projectMoney';

export const sessionProjectMoneyReads = { budgetPositions: (client: typeof supabase, ids: string[]) => wrap(() => getProjectBudgetPositions(ids, undefined, client)) };

export const listProjectHealth = () => wrap(() => getProjectListHealth());

export const projectMoneyRepository: ProjectMoneyRepository = {
  collection: (ids, signal) => wrap(async () => {
    const [collection, positions] = await Promise.all([
      getProjectsMoneyCollection(ids, signal),
      getProjectBudgetPositions(ids, signal),
    ]);
    return Object.fromEntries(Object.entries(collection).map(([id, reading]) => [id, {
      ...reading,
      budgetPosition: positions[id],
    }]));
  }),
  budgetPositions: (ids, signal) => wrap(() => getProjectBudgetPositions(ids, signal)),
  ownProjectIds: () => wrap(() => getMoneyProjectIds()),
};
