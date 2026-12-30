import { searchMaterialRequestHits, searchWorkOrderHits } from '@/src/lib/db/deliveryRecordSearch';
import { wrap } from './repositoryErrors';

export type { DeliveryHit } from '@/src/lib/db/deliveryRecordSearch';

/** Repository leaf for the palette's work order and material request searches (#3591). */
export const deliveryRecordSearchRepository = {
  workOrders: (query: string) => wrap(() => searchWorkOrderHits(query)),
  materialRequests: (query: string) => wrap(() => searchMaterialRequestHits(query)),
};
