import { CATALOG } from './catalog/catalog.generated.ts';

export const AGENT_READ_ENTITIES = CATALOG.entities.filter((entity) => entity.kind === 'table').map((entity) => entity.key);
export type AgentReadEntity = string;
export const AGENT_MONEY_READ_ENTITIES: ReadonlySet<string> = new Set(CATALOG.entities.filter((entity) => entity.kind === 'table' && entity.money).map((entity) => entity.key));

/** Hard row cap — the effective limit is min(input.limit ?? CAP, CAP). */
export const AGENT_READ_ROW_CAP = 50;
export const AGENT_AGGREGATE_ROW_CAP = 5000;
export const AGENT_AGGREGATE_PAGE_SIZE = 1000;
export const AGENT_AGGREGATE_GROUP_CAP = 200;

/**
 * Agent-curated entity catalogue for the entities NOT covered by ENTITY_WHITELIST. Pure data
 * (dependency-free) so this file stays a leaf. Columns are conservative: business-read fields only.
 *
 * - `table`: the caller-JWT table or masked view used for the read (the database scopes every row).
 * - `allowedColumns`: the only columns a query may SELECT or FILTER on. `org_id` is intentionally
 *   absent on every entry — the tenancy seam is never surfaced to the model.
 */
export interface AgentCuratedEntity {
  table: string;
  allowedColumns: readonly string[];
  numericColumns?: readonly string[];
}

export const AGENT_ENTITY_TABLES: Readonly<Record<string, AgentCuratedEntity>> = Object.freeze({
  // Procurement cases read through the database's visibility-aware view. Excludes org_id (tenancy), pr_number/po_number
  // (internal system IDs beyond the primary `code`), approval_notes/rejection_notes (sensitive
  // approver rationale), approved_by_id/vendor_invoiced_at (audit trails).
  procurements: {
    table: 'procurements_masked', numericColumns: ['total_value'],
    allowedColumns: [
      'id', 'code', 'title', 'project_id', 'requested_by_id',
      'status', 'total_value', 'vendor_id', 'created_at',
    ],
  },
  // Project milestones (named delivery chunks). Excludes org_id (tenancy) and sort_order (internal).
  milestones: {
    table: 'project_milestones', numericColumns: ['weight', 'input_pct'],
    allowedColumns: ['id', 'project_id', 'name', 'target_date', 'weight', 'input_pct', 'created_at'],
  },
  // Timesheet headers (week + approval state). Excludes org_id (tenancy); approved_by is omitted to
  // keep the read summary-level (the owner is already implied by user_id; hours live in
  // timesheet_entries, deliberately not exposed).
  timesheets: {
    table: 'timesheets',
    allowedColumns: ['id', 'user_id', 'week_start_date', 'status', 'submitted_at', 'approved_at'],
  },
  // CRM activity log (calls/emails/meetings/notes against a company/contact/project). The read
  // counterpart to the create_activity write — lets the agent answer "what activity is there on
  // this deal?". Excludes org_id (tenancy). `subject`+`body` are the user's OWN logged notes
  // (RLS-scoped to their access), so surfacing them is in-scope; `kind` is the activity type.
  crm_activities: {
    table: 'crm_activities',
    allowedColumns: [
      'id', 'contact_id', 'company_id', 'project_id', 'kind',
      'subject', 'body', 'occurred_at', 'logged_by_id', 'created_at',
    ],
  },

  // ── Procure-to-pay lifecycle ────────────────────────────────────────────────
  // Each record links to its procurement case via procurement_id (RLS caps rows to the caller's
  // access). Every entry EXCLUDES: org_id (tenancy seam); import_batch_id/imported_at/import_key
  // (internal ETL plumbing); file_url/link (raw storage refs). Business doc number + status +
  // amount + date are the fields a user asks about ("where's the PO?", "was it paid?").
  purchase_requests: {
    table: 'purchase_requests_masked', numericColumns: ['amount'],
    allowedColumns: ['id', 'procurement_id', 'pr_number', 'reference_number', 'status', 'date', 'amount', 'created_at'],
  },
  rfqs: {
    table: 'rfqs', numericColumns: ['amount'],
    allowedColumns: ['id', 'procurement_id', 'rfq_number', 'reference_number', 'status', 'date', 'amount', 'created_at'],
  },
  // Vendor quotations. Excludes file_url (raw storage) + org_id + import_* plumbing.
  procurement_quotations: {
    table: 'procurement_quotations', numericColumns: ['total_amount'],
    allowedColumns: [
      'id', 'procurement_id', 'rfq_id', 'vendor_id', 'vq_number', 'reference',
      'total_amount', 'received_date', 'valid_until', 'is_selected',
    ],
  },
  purchase_orders: {
    table: 'purchase_orders_masked', numericColumns: ['amount'],
    allowedColumns: ['id', 'procurement_id', 'po_number', 'reference_number', 'status', 'date', 'amount', 'created_at'],
  },
  // Goods receipts (GRN). po_id links to the ordering PO.
  procurement_receipts: {
    table: 'procurement_receipts',
    allowedColumns: ['id', 'procurement_id', 'po_id', 'gr_number', 'reference_number', 'status', 'receipt_date', 'created_at'],
  },
  procurement_invoices: {
    table: 'procurement_invoices', numericColumns: ['amount'],
    allowedColumns: ['id', 'procurement_id', 'po_id', 'vi_number', 'reference_number', 'status', 'invoice_date', 'amount', 'created_at'],
  },
  payments: {
    table: 'payments', numericColumns: ['amount'],
    allowedColumns: ['id', 'procurement_id', 'invoice_id', 'pay_number', 'reference_number', 'status', 'date', 'amount', 'created_at'],
  },
  // Line items within a procurement case (name/qty/rate/amount). Capped at the row cap like any read.
  procurement_items: {
    table: 'procurement_items_masked', numericColumns: ['quantity', 'rate', 'amount'],
    allowedColumns: ['id', 'procurement_id', 'name', 'description', 'quantity', 'rate', 'amount'],
  },
  // Procurement status history (the case's stage transitions). Excludes `notes` (approver
  // rationale — sensitive, consistent with procurements' excluded approval_notes) + org_id.
  procurement_status_events: {
    table: 'procurement_status_events',
    allowedColumns: ['id', 'procurement_id', 'from_status', 'to_status', 'actor_id', 'created_at'],
  },

  // ── Warehouse + stock (#1721; the #1512 stock screens' data) ─────────────────
  // Master data + document records, each SELECT-granted to authenticated with org+active-member RLS
  // (0412 §4, 0413, 0418). Every entry EXCLUDES org_id (tenancy seam). On-hand figures and the
  // movement ledger are NOT here — stock_balances/stock_ledger carry no client SELECT grant (0413
  // D5: cost is read only through the rank-gated RPCs); the query_stock tool (stockRead.ts) answers
  // those through get_stock_on_hand / get_stock_ledger under the caller JWT.
  stock_items: {
    table: 'stock_items', numericColumns: ['lead_time_days'],
    allowedColumns: ['id', 'code', 'name', 'description', 'unit_id', 'lead_time_days', 'archived_at', 'created_at'],
  },
  stock_warehouses: {
    table: 'stock_warehouses',
    allowedColumns: ['id', 'code', 'name', 'kind', 'project_id', 'archived_at', 'created_at'],
  },
  // Stock documents (receive/transfer/issue/return/adjustment/count). Excludes client_request_id
  // (idempotency plumbing), created_by/posted_by/cancelled_by (audit actor ids — the ledger RPC
  // already resolves actor_name for movements) and the cancelled_* timestamps (audit trail).
  stock_documents: {
    table: 'stock_documents',
    allowedColumns: [
      'id', 'number', 'kind', 'status', 'warehouse_id', 'to_warehouse_id', 'project_id',
      'procurement_id', 'reason', 'note', 'occurred_on', 'created_at', 'posted_at',
    ],
  },
  // Lines of a stock document. unit_cost is DELIBERATELY absent: it is outside the client SELECT
  // column grant (0413 D5 — cost is rank-gated through the RPCs, AC-STK-020).
  stock_document_lines: {
    table: 'stock_document_lines', numericColumns: ['quantity', 'counted_quantity', 'expected_quantity'],
    allowedColumns: [
      'id', 'document_id', 'line_no', 'item_id', 'quantity', 'counted_quantity',
      'expected_quantity', 'direction', 'boq_item_id', 'source_line_id',
    ],
  },
  // Reorder levels (0418). NOTE: this table's primary key is (item_id, warehouse_id) — there is no
  // `id` column, so id is NOT whitelisted and query_entity's aggregate path (which projects a forced
  // `id` under group_by) cannot serve this entity; plain reads are the ask here. Reorder SUGGESTIONS
  // live on the screens' RPC, not in the agent surface.
  stock_reorder_levels: {
    table: 'stock_reorder_levels', numericColumns: ['reorder_level', 'reorder_quantity'],
    allowedColumns: ['item_id', 'warehouse_id', 'reorder_level', 'reorder_quantity', 'set_by', 'set_at'],
  },

  // ── Spend detail / docs / team / alerts ─────────────────────────────────────
  // Budget line items (category-level budgeted vs actual). Linked via budget_version_id.
  budget_line_items: {
    table: 'budget_line_items', numericColumns: ['budgeted_amount', 'actual_amount'],
    allowedColumns: ['id', 'budget_version_id', 'category', 'description', 'budgeted_amount', 'actual_amount'],
  },
  // Project document METADATA only — never the file. Excludes file_path (raw storage), org_id,
  // parent_document_id (internal revision linkage).
  project_documents: {
    table: 'project_documents',
    allowedColumns: [
      'id', 'project_id', 'code', 'category', 'title', 'revision',
      'status', 'doc_date', 'author_id', 'created_at',
    ],
  },
  // Procurement document metadata. Excludes link (raw storage) + org_id.
  procurement_documents: {
    table: 'procurement_documents',
    allowedColumns: ['id', 'procurement_id', 'type', 'reference_number', 'status', 'date'],
  },
  // Team directory (resolve "who is the PM/assignee"). Excludes org_id (tenancy) + email &
  // avatar_url (PII / raw storage) + skills/utilization (not needed for identity) + timestamps.
  profiles: {
    table: 'profiles',
    allowedColumns: ['id', 'full_name', 'role', 'title', 'location', 'company_id', 'manager_id', 'status'],
  },
  // The caller's own notifications (owner_id is RLS-implied). Excludes org_id + metadata (internal JSON).
  notifications: {
    table: 'notifications',
    allowedColumns: ['id', 'severity', 'title', 'body', 'read_at', 'created_at'],
  },
});
