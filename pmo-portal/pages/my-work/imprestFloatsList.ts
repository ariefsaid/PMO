import type { ImprestFloatListRow } from '@/src/lib/db/imprest';
import { textMatches } from './listSearch';

export const IMPREST_FLOATS_LIST_ID = 'imprest-floats';

export function imprestSearchMatches(row: ImprestFloatListRow, query: string): boolean {
  return textMatches([row.project?.name, row.custodian?.full_name], query);
}
