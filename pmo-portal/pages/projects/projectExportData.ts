import { repositories, type ProjectMoneyRead } from '@/src/lib/repositories';
import type { ProjectDeliverySummary } from '@/src/lib/db/milestones';

/** Read the full filtered set only when the person asks to export it. */
export async function readProjectExportData(ids: string[], mayReadMoney: boolean) {
  const money: Record<string, ProjectMoneyRead> = {};
  if (mayReadMoney) {
    for (let start = 0; start < ids.length; start += 500) {
      Object.assign(money, await repositories.projectMoney.collection(ids.slice(start, start + 500)));
    }
  }
  const delivery: Record<string, ProjectDeliverySummary> = ids.length
    ? await repositories.milestone.deliverySummaryForProjects(ids) : {};
  return { money, delivery };
}
