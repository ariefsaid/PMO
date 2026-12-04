import type { MaterialRequestListRow } from '@/src/lib/repositories/materialRequests';
import { textMatches } from './listSearch';

export const MATERIAL_REQUESTS_LIST_ID = 'material-requests';

export function materialRequestSearchMatches(row: MaterialRequestListRow, query: string): boolean {
  return textMatches([row.number, row.workOrder?.wo_number, row.workOrder?.title], query);
}

export function waitingMaterialRequestSearchMatches(
  row: { number?: string | null; workOrder?: { wo_number: string | null; title: string } | null },
  query: string,
): boolean {
  return textMatches([row.number, row.workOrder?.wo_number, row.workOrder?.title], query);
}
