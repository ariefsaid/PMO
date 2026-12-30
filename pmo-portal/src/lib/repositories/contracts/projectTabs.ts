/** Project page tabs contract. */
import type { ProjectTabCounts } from '@/src/lib/db/projectTabCounts';

export interface ProjectTabsRepository {
  /** The counts on the project page's tabs in one request; `includeProcurement` only for a person who has that tab. */
  counts(projectId: string, includeProcurement: boolean): Promise<ProjectTabCounts>;
}
