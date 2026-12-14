import type { RecordHistoryQuery } from '@/src/lib/db/recordChanges';
import type { ProfileRow } from '@/src/lib/db/profiles';

/** `{ old, new }` for a captured column; `{ changed: true }` for a flagged one (no values stored). */
export interface FieldChange {
  old?: unknown;
  new?: unknown;
  changed?: boolean;
}

export interface HistoryEvent {
  id: string;
  /** `change` = a `record_changes` row; `audit` = an audit_events "did X" line (Admin/Operator only). */
  source: 'change' | 'audit';
  seq: number | null;
  entityType: string;
  entityId: string;
  op: 'insert' | 'update' | null;
  action: string | null;
  /** null = system / integration writer. */
  actorId: string | null;
  changes: Record<string, FieldChange>;
  detail: Record<string, unknown> | null;
  currency: string | null;
  createdAt: string;
}

export interface HistoryCursor {
  seq: number | null;
  at: string;
}

export interface HistoryPage {
  events: HistoryEvent[];
  /** null when this was the last page. */
  nextCursor: HistoryCursor | null;
}

export type HistoryNameKind = 'purchase_request' | 'rfq' | 'purchase_order' | 'payment' | 'sales_invoice' | 'procurement_invoice' | 'vendor_withholding_slip_bill' | 'project';

export interface RecordHistoryRepository {
  list(q: RecordHistoryQuery): Promise<HistoryPage>;
  /** Resolve only event IDs on the visible history page; RLS scopes every query to the caller's org. */
  lookupNames(ids: Partial<Record<HistoryNameKind, string[]>>): Promise<Record<string, Map<string, string>>>;
  /** Resolve the actors and person references on loaded pages under the caller's RLS. */
  lookupProfiles(ids: string[]): Promise<Array<Pick<ProfileRow, 'id' | 'full_name' | 'role' | 'built_in_role'>>>;
  lookupMilestones(projectId: string, ids: string[]): Promise<Array<{ id: string; name: string }>>;
  lookupWorkOrders(projectId: string, ids: string[]): Promise<Array<{ id: string; wo_number: string | null; title: string }>>;
  lookupProcurements(projectId: string, ids: string[]): Promise<Array<{ id: string; code: string | null; title: string }>>;
  lookupBudgetVersions(projectId: string, ids: string[]): Promise<Array<{ id: string; name: string; version: number }>>;
  lookupBudgetLines(projectId: string, ids: string[]): Promise<Array<{ id: string; description: string | null; category: string | null }>>;
}
