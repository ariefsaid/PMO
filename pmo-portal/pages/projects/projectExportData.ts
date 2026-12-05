import { repositories, type ProjectMoneyRead } from '@/src/lib/repositories';
import { throwIfAborted } from '@/src/lib/supabase/abortedFetch';
import type { ProjectDeliverySummary } from '@/src/lib/db/milestones';

/** Read the full filtered set only when the person asks to export it. The cancel signal stops the
 *  later reads when the session ends while the money chunks are still arriving. */
export async function readProjectExportData(ids: string[], mayReadMoney: boolean, signal?: AbortSignal) {
  const money: Record<string, ProjectMoneyRead> = {};
  if (mayReadMoney) {
    for (let start = 0; start < ids.length; start += 500) {
      throwIfAborted(signal);
      Object.assign(money, await repositories.projectMoney.collection(ids.slice(start, start + 500), signal));
    }
  }
  throwIfAborted(signal);
  const delivery: Record<string, ProjectDeliverySummary> = ids.length
    ? await repositories.milestone.deliverySummaryForProjects(ids, signal) : {};
  return { money, delivery };
}
