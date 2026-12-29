/** Project page tabs repository implementation. */
import { getProjectTabCounts } from '@/src/lib/db/projectTabCounts';
import { wrap } from './repositoryErrors';
import type { ProjectTabsRepository } from './contracts/projectTabs';

export const projectTabsRepository: ProjectTabsRepository = {
  counts: (projectId, includeProcurement) => wrap(() => getProjectTabCounts(projectId, includeProcurement)),
};
