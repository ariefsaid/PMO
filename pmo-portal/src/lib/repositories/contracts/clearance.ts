import type {
  ClearanceItemInput, ClearanceItemRow, ClearanceStateInput, ClearanceSummaryRow, PersonChecklistRow, PersonClearanceDueRow,
} from '@/src/lib/db/clearance';

/** Cleared-for-site checklist contract (#2707, ADR-0017). */
export interface ClearanceRepository {
  items(): Promise<ClearanceItemRow[]>;
  createItem(input: ClearanceItemInput): Promise<void>;
  updateItem(id: string, patch: Partial<ClearanceItemInput> & { archived_at?: string | null }): Promise<void>;
  summary(personIds: readonly string[]): Promise<ClearanceSummaryRow[]>;
  /** Per-(person, item) due day and the database's overdue answer — one batch read (#2800). */
  due(personIds: readonly string[]): Promise<PersonClearanceDueRow[]>;
  checklist(personId: string): Promise<PersonChecklistRow[]>;
  saveState(personId: string, itemId: string, input: ClearanceStateInput): Promise<void>;
  /** Several items in one action: the same dates and note on each (#3159). */
  saveStates(personId: string, itemIds: string[], input: ClearanceStateInput): Promise<void>;
  clearState(personId: string, itemId: string): Promise<void>;
  /** Uploads a proof file for the person and returns its storage path (#3119). */
  uploadFile(personId: string, file: File): Promise<string>;
  /** A short-lived link to a stored proof file. */
  fileUrl(path: string): Promise<string>;
}
