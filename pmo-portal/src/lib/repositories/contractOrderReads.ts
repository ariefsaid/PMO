import { listContractOrderAlerts, listContractOrderTasks, listContractOrderVariations } from '@/src/lib/db/contractOrderReads';
import { wrap } from './repositoryErrors';

export const contractOrderReads = {
  tasks: (ids: string[]) => wrap(() => listContractOrderTasks(ids)),
  alerts: (ids: string[]) => wrap(() => listContractOrderAlerts(ids)),
  variations: (ids: string[]) => wrap(() => listContractOrderVariations(ids)),
};
