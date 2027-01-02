// Slice 6, task 6.5 — the `procurement` read-model writer's purchase-invoice/payment kinds, and the
// `companies`-domain-adjacent... no: this file owns ONLY procurement_invoices/payments (money). Deno-
// native test (no vitest import), matches readModelWriters.poGr.test.ts's idiom. Additive: leaves
// every other kind's switch case untouched.
//
// Slice 5.5/6 (P3a, FR-SAR-050/052/053): the same money-doc lineage contract (cancel/amend writes an
// `external_ref_lineage` row) is ALSO asserted here for the `revenue` domain's sales-invoice /
// incoming-payment kinds — the outbound counterpart to the inbound apply path's lineage.ts
// applyCancel/applyAmend, mirroring the procurement proofs below.
// Verify: cd supabase/functions/adapter-dispatch && deno test readModelWriters.money.test.ts

import { getReadModelWriter } from './readModelWriters.ts';

function assertEquals<T>(actual: T, expected: T, msg?: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(msg ?? `expected ${e}, got ${a}`);
}
function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

/** Same fake-client shape as readModelWriters.poGr.test.ts, extended with a `select().eq().maybeSingle()`
 *  chain (SF7 cross-org FK guard's lookup shape) keyed per table — `rows[table]` is the row a
 *  `maybeSingle()` returns (e.g. `{ org_id: 'org-1' }`). Backward compatible: defaults to {} so existing
 *  callers that pass nothing still work. */
/** B10 (round-7): the procurement mirror writers now verify each NOT-NULL link row belongs to the
 *  caller's org before the service-role insert, so every fixture needs those link rows to EXIST in
 *  org-1 (the ctx.orgId these tests use). A test that wants the cross-org/missing case overrides the
 *  entry — the dedicated proofs live in readModelWriters.crossOrg.test.ts. */
const OWN_ORG_LINK_ROWS: Record<string, unknown> = {
  procurements: { org_id: 'org-1' },
  companies: { org_id: 'org-1' },
  procurement_invoices: { org_id: 'org-1' },
};

function makeFakeClient(rows: Record<string, unknown> = {}, listRows: Record<string, unknown[]> = {}) {
  rows = { ...OWN_ORG_LINK_ROWS, ...rows };
  const calls: { table: string; method: string; args: unknown[] }[] = [];

  function selectChain(table: string) {
    const chain = {
      eq(column: string, value: string) {
        calls.push({ table, method: 'eq', args: [column, value] });
        return chain;
      },
      async maybeSingle() {
        calls.push({ table, method: 'maybeSingle', args: [] });
        return { data: rows[table] ?? null, error: null };
      },
      // A bare (non-maybeSingle) select is directly awaitable — matching supabase-js's thenable
      // PostgrestFilterBuilder. Used by the SI-cancel auto-unlink's referencing-PE list query (B3).
      then(resolve: (v: { data: unknown; error: null }) => void) {
        calls.push({ table, method: 'list', args: [] });
        resolve({ data: listRows[table] ?? [], error: null });
      },
    };
    return chain;
  }

  const client = {
    from(table: string) {
      return {
        insert: async (row: unknown) => {
          calls.push({ table, method: 'insert', args: [row] });
          return { error: null };
        },
        upsert: async (row: unknown, options: unknown) => {
          calls.push({ table, method: 'upsert', args: [row, options] });
          return { error: null };
        },
        update: (patch: unknown) => {
          calls.push({ table, method: 'update', args: [patch] });
          const updateChain = {
            eq(column: string, value: string) {
              calls.push({ table, method: 'update.eq', args: [column, value] });
              return updateChain;
            },
            then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
          };
          return updateChain;
        },
        select(columns: string) {
          calls.push({ table, method: 'select', args: [columns] });
          return selectChain(table);
        },
      };
    },
    // Fenced outcome writers (0155) and the #1825 read-back merge (0695) route through
    // security-definer RPCs — the fake records the call so tests assert the exact server-side args.
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ table: 'rpc', method: fn, args: [args] });
      return Promise.resolve({ error: null });
    },
  };
  return { client, calls };
}

Deno.test({
  name: "READ_MODEL_WRITERS['procurement'].upsert (kind purchase-invoice) inserts a procurement_invoices row on create, deriving status from erp_outstanding_amount",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      {
        id: 'pmo-pi-1',
        vi_number: 'ACC-PINV-2026-00001',
        invoice_date: '2026-07-12',
        reference_number: 'BILL-001',
        amount: '150000.00',
        erp_outstanding_amount: '150000.00',
        erp_docstatus: 1,
        erp_modified: '2026-07-12 10:00:00.000000',
        erp_amended_from: null,
        withheld_amount: '0.00',
      },
      { domain: 'procurement', operation: 'create', record: { id: 'pmo-pi-1', procurementId: 'proc-1', erp_doc_kind: 'purchase-invoice' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'procurement_invoices');
    assert(insertCall !== undefined, 'expected an insert into procurement_invoices');
    const row = insertCall!.args[0] as Record<string, unknown>;
    assertEquals(row.org_id, 'org-1');
    assertEquals(row.procurement_id, 'proc-1');
    assertEquals(row.vi_number, 'ACC-PINV-2026-00001');
    assertEquals(row.invoice_date, '2026-07-12');
    assertEquals(row.reference_number, 'BILL-001');
    assertEquals(row.amount, '150000.00');
    assertEquals(row.erp_outstanding_amount, '150000.00');
    assertEquals(row.status, 'Received', 'outstanding > 0 -> Received (not yet Paid)');
    assertEquals(row.erp_docstatus, 1);
  },
});

// ============================================================================
// #505 (0196) — the PI mirror must carry the tax facts, exactly as the SI mirror does for #478.
// `tax_treatment` and `tax_amount` are NOT NULL with no DB default, so a create that omits them
// fails outright (23502); and a status-sync update must never write null over a recorded figure.
// ============================================================================

Deno.test({
  name: '#505 — a created PI mirror carries tax_amount, tax_template and tax_treatment=inclusive (amount IS the ERP grand_total)',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      {
        id: 'pmo-pi-505-1', vi_number: 'ACC-PINV-2026-00505', invoice_date: '2026-08-20',
        reference_number: 'BILL-505', amount: '111000.00', erp_outstanding_amount: '111000.00',
        erp_docstatus: 1, erp_modified: '2026-08-20 10:00:00.000000',
        tax_amount: '11000.00', tax_template: 'Indonesia PPN 11% - RIS', withheld_amount: '0.00',
      },
      { domain: 'procurement', operation: 'create', record: { id: 'pmo-pi-505-1', procurementId: 'proc-1', erp_doc_kind: 'purchase-invoice' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'procurement_invoices');
    assert(insertCall !== undefined, 'expected an insert into procurement_invoices');
    const row = insertCall!.args[0] as Record<string, unknown>;
    assertEquals(row.tax_amount, '11000.00');
    assertEquals(row.tax_template, 'Indonesia PPN 11% - RIS');
    assertEquals(row.tax_treatment, 'inclusive', 'amount is the ERP grand_total, which includes taxes by definition');
  },
});

Deno.test({
  name: '#505 — a PI create with no ERP tax total still states tax_amount (0.00 = untaxed document, never unknown)',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      {
        id: 'pmo-pi-505-2', vi_number: 'ACC-PINV-2026-00506', invoice_date: '2026-08-20',
        amount: '5000.00', erp_outstanding_amount: '5000.00', erp_docstatus: 0,
        erp_modified: '2026-08-20 10:00:00.000000', withheld_amount: '0.00',
      },
      { domain: 'procurement', operation: 'create', record: { id: 'pmo-pi-505-2', procurementId: 'proc-1', erp_doc_kind: 'purchase-invoice' } },
    );
    const row = (calls.find((c) => c.method === 'insert' && c.table === 'procurement_invoices'))!.args[0] as Record<string, unknown>;
    assertEquals(row.tax_amount, '0.00', 'tax_amount is NOT NULL with no DB default — the create branch must always state it');
    assertEquals(row.tax_treatment, 'inclusive');
    assert(!('tax_template' in row), 'an absent template must be omitted, not written as null');
  },
});

Deno.test({
  name: '#505 — a PI status-sync UPDATE omits tax_amount/tax_template when the canonical does not carry them (never null over a recorded fact)',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      {
        id: 'pmo-pi-505-3', vi_number: 'ACC-PINV-2026-00507', invoice_date: '2026-08-20',
        amount: '5000.00', erp_outstanding_amount: '0.00', erp_docstatus: 1,
        erp_modified: '2026-08-20 11:00:00.000000', withheld_amount: '0.00',
      },
      { domain: 'procurement', operation: 'transition', record: { id: 'pmo-pi-505-3', erp_doc_kind: 'purchase-invoice', externalRecordId: 'ACC-PINV-2026-00507', verb: 'submit' } },
    );
    const patch = (calls.find((c) => c.method === 'update' && c.table === 'procurement_invoices'))!.args[0] as Record<string, unknown>;
    assert(!('tax_amount' in patch), 'tax_amount is NOT NULL — an absent value must be omitted, not written as null');
    assert(!('tax_template' in patch), 'nulling a recorded template on a status tick would erase a fact ERP still holds');
    assertEquals(patch.tax_treatment, 'inclusive', 'the marker rides with amount, which this patch sets from grand_total');
  },
});

Deno.test({
  name: "READ_MODEL_WRITERS['procurement'].upsert (kind purchase-invoice) derives status Paid when erp_outstanding_amount is exactly 0",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      {
        id: 'pmo-pi-1',
        vi_number: 'ACC-PINV-2026-00001',
        amount: '150000.00',
        erp_outstanding_amount: '0.00',
        erp_docstatus: 1,
        erp_modified: '2026-07-12 11:00:00.000000',
      },
      { domain: 'procurement', operation: 'transition', record: { id: 'pmo-pi-1', erp_doc_kind: 'purchase-invoice' } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'procurement_invoices');
    assert(updateCall !== undefined, 'expected an update on procurement_invoices');
    const patch = updateCall!.args[0] as Record<string, unknown>;
    assertEquals(patch.status, 'Paid', 'erp_outstanding_amount 0.00 -> Paid (R9 paid-detection)');
    const eqCalls = calls.filter((c) => c.method === 'update.eq' && c.table === 'procurement_invoices');
    assertEquals(eqCalls.length, 2, 'expected two scoping .eq() calls (org_id, id)');
  },
});

Deno.test({
  name: "READ_MODEL_WRITERS['procurement'].upsert (kind purchase-invoice) throws when a create carries no procurementId",
  fn: async () => {
    const { client } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    let threw = false;
    try {
      await writer.upsert(
        { serviceClient: client as never, orgId: 'org-1' },
        { id: 'pmo-pi-1', vi_number: 'ACC-PINV-2026-00001' },
        { domain: 'procurement', operation: 'create', record: { id: 'pmo-pi-1', erp_doc_kind: 'purchase-invoice' } },
      );
    } catch {
      threw = true;
    }
    assert(threw, 'expected a create with no procurementId to throw (never a silent partial insert)');
  },
});

Deno.test({
  name: "READ_MODEL_WRITERS['procurement'].upsert (kind payment) inserts a payments row on create, linking invoice_id from the command's invoiceId (PMO id, no resolution needed)",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      {
        id: 'pmo-pe-1',
        pay_number: 'ACC-PAY-2026-00001',
        amount: '150000.00',
        reference_number: null,
        erp_docstatus: 1,
        erp_modified: '2026-07-12 12:00:00.000000',
      },
      {
        domain: 'procurement',
        operation: 'create',
        record: { id: 'pmo-pe-1', procurementId: 'proc-1', invoiceId: 'pmo-pi-1', paid_amount: 150000, erp_doc_kind: 'payment' },
      },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'payments');
    assert(insertCall !== undefined, 'expected an insert into payments');
    const row = insertCall!.args[0] as Record<string, unknown>;
    assertEquals(row.org_id, 'org-1');
    assertEquals(row.procurement_id, 'proc-1');
    assertEquals(row.invoice_id, 'pmo-pi-1', 'invoice_id is the PMO id already known at command time — no external_refs round-trip needed');
    assertEquals(row.pay_number, 'ACC-PAY-2026-00001');
    assertEquals(row.amount, '150000.00');
    assertEquals(row.status, 'Paid', 'a submitted (docstatus 1) Payment Entry is Paid');
    assertEquals(row.erp_docstatus, 1);
  },
});

Deno.test({
  name: "READ_MODEL_WRITERS['procurement'].upsert (kind payment) leaves invoice_id null for an unreferenced (on-account) payment",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-pe-2', pay_number: 'ACC-PAY-2026-00002', amount: '50000.00', erp_docstatus: 1, erp_modified: '2026-07-12 13:00:00.000000' },
      { domain: 'procurement', operation: 'create', record: { id: 'pmo-pe-2', procurementId: 'proc-1', erp_doc_kind: 'payment' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'payments');
    const row = insertCall!.args[0] as Record<string, unknown>;
    assertEquals(row.invoice_id, null);
  },
});

// ── #910 (DD-VPAY-9, FR-VPAY-009, AC-VPAY-008): the payer-attribution stamp. The create-path insert
// stamps `recorded_by_id` from the dispatch caller (ctx.callerUserId — the verified JWT sub); a
// machine write (sweep finalize/replay — no caller) leaves it null; and an UPDATE (finalize retry,
// cancel tombstone) never writes the column, so the original attribution is never overwritten.
// ====================================================================================================
Deno.test({
  name: "#910 (kind payment) a create with a dispatch caller stamps recorded_by_id from ctx.callerUserId",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-b' },
      { id: 'pmo-pe-910', pay_number: 'ACC-PAY-2026-00910', amount: '1090000.00', erp_docstatus: 1, erp_modified: '2026-10-08 10:00:00.000000' },
      { domain: 'procurement', operation: 'create', record: { id: 'pmo-pe-910', procurementId: 'proc-1', invoiceId: 'pmo-pi-1', paid_amount: 1090000, erp_doc_kind: 'payment' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'payments');
    assert(insertCall !== undefined, 'expected an insert into payments');
    const row = insertCall!.args[0] as Record<string, unknown>;
    assertEquals(row.recorded_by_id, 'user-b', 'the pay artifact names the verified dispatch caller');
  },
});

Deno.test({
  name: "#910 (kind payment) a create with NO caller (sweep finalize/replay) leaves recorded_by_id null",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-pe-911', pay_number: 'ACC-PAY-2026-00911', amount: '1090000.00', erp_docstatus: 1, erp_modified: '2026-10-08 10:00:00.000000' },
      { domain: 'procurement', operation: 'create', record: { id: 'pmo-pe-911', procurementId: 'proc-1', invoiceId: 'pmo-pi-1', paid_amount: 1090000, erp_doc_kind: 'payment' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'payments');
    const row = insertCall!.args[0] as Record<string, unknown>;
    assertEquals(row.recorded_by_id ?? null, null, 'a machine write is never attributed to a user');
  },
});

Deno.test({
  name: "#910 (kind payment) an UPDATE (finalize retry, cancel tombstone) never writes recorded_by_id",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-b' },
      { id: 'pmo-pe-910', pay_number: 'ACC-PAY-2026-00910', amount: '1090000.00', erp_docstatus: 2, erp_modified: '2026-10-09 09:00:00.000000' },
      { domain: 'procurement', operation: 'transition', record: { id: 'pmo-pe-910', erp_doc_kind: 'payment', externalRecordId: 'ACC-PAY-2026-00910', verb: 'cancel' } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'payments');
    assert(updateCall !== undefined, 'expected an update on payments');
    const patch = updateCall!.args[0] as Record<string, unknown>;
    assertEquals('recorded_by_id' in patch, false, 'the original attribution is never overwritten');
  },
});

Deno.test({
  name: "READ_MODEL_WRITERS['procurement'].upsert (kind payment) updates the mirror row on a non-create operation",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-pe-1', pay_number: 'ACC-PAY-2026-00001', amount: '150000.00', erp_docstatus: 2, erp_modified: '2026-07-13 09:00:00.000000' },
      { domain: 'procurement', operation: 'transition', record: { id: 'pmo-pe-1', erp_doc_kind: 'payment' } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'payments');
    assert(updateCall !== undefined, 'expected an update on payments');
    const eqCalls = calls.filter((c) => c.method === 'update.eq' && c.table === 'payments');
    assertEquals(eqCalls.length, 2, 'expected two scoping .eq() calls (org_id, id)');
  },
});

// ── Slice-6 task 6.10/6.11 (FR-ENA-052/053, NFR-ENA-DOC-001): the cancel/amend lineage write. The
// invoice/payment mirror writers set erp_cancelled_at on a cancel (docstatus 2) AND write an
// external_ref_lineage row for both cancel and amend — the audit record of the supersession (the
// outbound counterpart to the inbound apply path's lineage.ts applyCancel/applyAmend, which slice 8
// wires for webhook/sweep events). A regular create/update writes NO lineage row.

Deno.test({
  name: "READ_MODEL_WRITERS['procurement'].upsert (kind purchase-invoice, verb cancel) sets erp_cancelled_at and writes an external_ref_lineage row (reason='cancelled')",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-pi-1', vi_number: 'ACC-PINV-2026-00001', amount: '150000.00', erp_outstanding_amount: '0.00', erp_docstatus: 2, erp_modified: '2026-07-13 09:00:00.000000', erp_amended_from: null },
      { domain: 'procurement', operation: 'transition', record: { id: 'pmo-pi-1', erp_doc_kind: 'purchase-invoice', externalRecordId: 'ACC-PINV-2026-00001', verb: 'cancel' } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'procurement_invoices');
    assert(updateCall !== undefined, 'expected an update on procurement_invoices');
    const patch = updateCall!.args[0] as Record<string, unknown>;
    assert(patch.erp_cancelled_at != null, 'erp_cancelled_at must be set when erp_docstatus=2 (cancel tombstone)');
    assertEquals(patch.erp_docstatus, 2);
    const lineageCall = calls.find((c) => c.method === 'insert' && c.table === 'external_ref_lineage');
    assert(lineageCall !== undefined, 'expected an insert into external_ref_lineage for a cancel');
    const lineage = lineageCall!.args[0] as Record<string, unknown>;
    assertEquals(lineage.org_id, 'org-1');
    assertEquals(lineage.domain, 'procurement');
    assertEquals(lineage.pmo_record_id, 'pmo-pi-1');
    assertEquals(lineage.superseded_external_record_id, 'ACC-PINV-2026-00001');
    assertEquals(lineage.successor_external_record_id, null);
    assertEquals(lineage.reason, 'cancelled');
    assertEquals(lineage.erp_docstatus, 2);
  },
});

Deno.test({
  name: "READ_MODEL_WRITERS['procurement'].upsert (kind purchase-invoice, amend) writes an external_ref_lineage row (reason=' amended', successor=new name) and does NOT set erp_cancelled_at",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-pi-1', vi_number: 'ACC-PINV-2026-00002', amount: '160000.00', erp_outstanding_amount: '160000.00', erp_docstatus: 1, erp_modified: '2026-07-13 10:00:00.000000', erp_amended_from: 'ACC-PINV-2026-00001' },
      { domain: 'procurement', operation: 'transition', record: { id: 'pmo-pi-1', erp_doc_kind: 'purchase-invoice', externalRecordId: 'ACC-PINV-2026-00001', verb: 'amend' } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'procurement_invoices');
    assert(updateCall !== undefined, 'expected an update on procurement_invoices');
    const patch = updateCall!.args[0] as Record<string, unknown>;
    assertEquals(patch.erp_amended_from, 'ACC-PINV-2026-00001');
    assertEquals(patch.erp_cancelled_at, null, 'the NEW amended doc is docstatus 1 (submitted), not cancelled');
    const lineageCall = calls.find((c) => c.method === 'insert' && c.table === 'external_ref_lineage');
    assert(lineageCall !== undefined, 'expected an insert into external_ref_lineage for an amend');
    const lineage = lineageCall!.args[0] as Record<string, unknown>;
    assertEquals(lineage.superseded_external_record_id, 'ACC-PINV-2026-00001', 'the old (amended-from) name');
    assertEquals(lineage.successor_external_record_id, 'ACC-PINV-2026-00002', 'the new amended name');
    assertEquals(lineage.reason, 'amended');
  },
});

Deno.test({
  name: "READ_MODEL_WRITERS['procurement'].upsert (kind payment, verb cancel) sets erp_cancelled_at and writes an external_ref_lineage row (reason='cancelled')",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-pe-1', pay_number: 'ACC-PAY-2026-00001', amount: '150000.00', erp_docstatus: 2, erp_modified: '2026-07-13 11:00:00.000000', erp_amended_from: null },
      { domain: 'procurement', operation: 'transition', record: { id: 'pmo-pe-1', erp_doc_kind: 'payment', externalRecordId: 'ACC-PAY-2026-00001', verb: 'cancel' } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'payments');
    assert(updateCall !== undefined, 'expected an update on payments');
    const patch = updateCall!.args[0] as Record<string, unknown>;
    assert(patch.erp_cancelled_at != null, 'erp_cancelled_at must be set when erp_docstatus=2 (cancel tombstone)');
    const lineageCall = calls.find((c) => c.method === 'insert' && c.table === 'external_ref_lineage');
    assert(lineageCall !== undefined, 'expected an insert into external_ref_lineage for a PE cancel');
    const lineage = lineageCall!.args[0] as Record<string, unknown>;
    assertEquals(lineage.superseded_external_record_id, 'ACC-PAY-2026-00001');
    assertEquals(lineage.successor_external_record_id, null);
    assertEquals(lineage.reason, 'cancelled');
  },
});

Deno.test({
  name: "READ_MODEL_WRITERS['procurement'].upsert (kind purchase-invoice, create) writes NO external_ref_lineage row (a fresh create supersedes nothing)",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('procurement');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-pi-1', vi_number: 'ACC-PINV-2026-00001', amount: '150000.00', erp_outstanding_amount: '150000.00', erp_docstatus: 1, erp_modified: '2026-07-12 10:00:00.000000', withheld_amount: '0.00' },
      { domain: 'procurement', operation: 'create', record: { id: 'pmo-pi-1', procurementId: 'proc-1', erp_doc_kind: 'purchase-invoice' } },
    );
    const lineageCall = calls.find((c) => c.method === 'insert' && c.table === 'external_ref_lineage');
    assert(lineageCall === undefined, 'a create must NOT write a lineage row (nothing superseded)');
  },
});

// ── Slice 5.5/6 (P3a, FR-SAR-050/052/053): the `revenue` read-model writer's sales-invoice /
// incoming-payment kinds carry the SAME cancel/amend lineage contract the procurement money docs do
// (the audit record of the supersession — the outbound counterpart to the inbound apply path's
// lineage.ts applyCancel/applyAmend). A PMO-initiated cancel writes a reason='cancelled' lineage row
// (domain='revenue', no successor); an amend writes a reason='amended' row (superseded=old name,
// successor=new name). A regular create writes NO lineage row.

Deno.test({
  name: "READ_MODEL_WRITERS['revenue'].upsert (kind sales-invoice, verb cancel) sets erp_cancelled_at and writes an external_ref_lineage row (reason='cancelled', domain='revenue')",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-si-1', si_number: 'ACC-SINV-2026-00001', amount: '50000.00', erp_outstanding_amount: '0.00', erp_docstatus: 2, erp_modified: '2026-07-13 09:00:00.000000', erp_amended_from: null },
      { domain: 'revenue', operation: 'transition', record: { id: 'pmo-si-1', erp_doc_kind: 'sales-invoice', externalRecordId: 'ACC-SINV-2026-00001', verb: 'cancel' } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'sales_invoices');
    assert(updateCall !== undefined, 'expected an update on sales_invoices');
    const patch = updateCall!.args[0] as Record<string, unknown>;
    assert(patch.erp_cancelled_at != null, 'erp_cancelled_at must be set when erp_docstatus=2 (cancel tombstone)');
    assertEquals(patch.erp_docstatus, 2);
    const lineageCall = calls.find((c) => c.method === 'insert' && c.table === 'external_ref_lineage');
    assert(lineageCall !== undefined, 'expected an insert into external_ref_lineage for a revenue SI cancel');
    const lineage = lineageCall!.args[0] as Record<string, unknown>;
    assertEquals(lineage.org_id, 'org-1');
    assertEquals(lineage.domain, 'revenue');
    assertEquals(lineage.pmo_record_id, 'pmo-si-1');
    assertEquals(lineage.superseded_external_record_id, 'ACC-SINV-2026-00001');
    assertEquals(lineage.successor_external_record_id, null);
    assertEquals(lineage.reason, 'cancelled');
    assertEquals(lineage.erp_docstatus, 2);
  },
});

Deno.test({
  name: "READ_MODEL_WRITERS['revenue'].upsert (kind sales-invoice, amend) writes an external_ref_lineage row (reason='amended', domain='revenue', successor=new name) and does NOT set erp_cancelled_at",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-si-1', si_number: 'ACC-SINV-2026-00002', amount: '100000.00', erp_outstanding_amount: '100000.00', erp_docstatus: 1, erp_modified: '2026-07-13 10:00:00.000000', erp_amended_from: 'ACC-SINV-2026-00001' },
      { domain: 'revenue', operation: 'transition', record: { id: 'pmo-si-1', erp_doc_kind: 'sales-invoice', externalRecordId: 'ACC-SINV-2026-00001', verb: 'amend' } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'sales_invoices');
    assert(updateCall !== undefined, 'expected an update on sales_invoices');
    const patch = updateCall!.args[0] as Record<string, unknown>;
    assertEquals(patch.erp_amended_from, 'ACC-SINV-2026-00001');
    assertEquals(patch.erp_cancelled_at, null, 'the NEW amended doc is docstatus 1 (submitted), not cancelled');
    const lineageCall = calls.find((c) => c.method === 'insert' && c.table === 'external_ref_lineage');
    assert(lineageCall !== undefined, 'expected an insert into external_ref_lineage for a revenue SI amend');
    const lineage = lineageCall!.args[0] as Record<string, unknown>;
    assertEquals(lineage.domain, 'revenue');
    assertEquals(lineage.superseded_external_record_id, 'ACC-SINV-2026-00001', 'the old (amended-from) name');
    assertEquals(lineage.successor_external_record_id, 'ACC-SINV-2026-00002', 'the new amended name');
    assertEquals(lineage.reason, 'amended');
  },
});

Deno.test({
  name: "READ_MODEL_WRITERS['revenue'].upsert (kind incoming-payment, verb cancel) sets erp_cancelled_at and writes an external_ref_lineage row (reason='cancelled', domain='revenue')",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-ip-1', ip_number: 'ACC-PAY-2026-00001', amount: '50000.00', erp_docstatus: 2, erp_modified: '2026-07-13 11:00:00.000000', erp_amended_from: null },
      { domain: 'revenue', operation: 'transition', record: { id: 'pmo-ip-1', erp_doc_kind: 'incoming-payment', externalRecordId: 'ACC-PAY-2026-00001', verb: 'cancel' } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'incoming_payments');
    assert(updateCall !== undefined, 'expected an update on incoming_payments');
    const patch = updateCall!.args[0] as Record<string, unknown>;
    assert(patch.erp_cancelled_at != null, 'erp_cancelled_at must be set when erp_docstatus=2 (cancel tombstone)');
    const lineageCall = calls.find((c) => c.method === 'insert' && c.table === 'external_ref_lineage');
    assert(lineageCall !== undefined, 'expected an insert into external_ref_lineage for a revenue PE cancel');
    const lineage = lineageCall!.args[0] as Record<string, unknown>;
    assertEquals(lineage.domain, 'revenue');
    assertEquals(lineage.superseded_external_record_id, 'ACC-PAY-2026-00001');
    assertEquals(lineage.successor_external_record_id, null);
    assertEquals(lineage.reason, 'cancelled');
  },
});

Deno.test({
  name: "READ_MODEL_WRITERS['revenue'].upsert (kind sales-invoice, create) writes NO external_ref_lineage row (a fresh create supersedes nothing)",
  fn: async () => {
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' }, projects: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-si-1', si_number: 'ACC-SINV-2026-00001', amount: '50000.00', erp_outstanding_amount: '50000.00', erp_docstatus: 1, erp_modified: '2026-07-12 10:00:00.000000' },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-si-1', projectId: 'proj-1', customerId: 'cust-1', erp_doc_kind: 'sales-invoice' } },
    );
    const lineageCall = calls.find((c) => c.method === 'insert' && c.table === 'external_ref_lineage');
    assert(lineageCall === undefined, 'a create must NOT write a lineage row (nothing superseded)');
  },
});

// ============================================================================
// #478 (0187/0188) — the SI mirror must carry the currency and the tax facts. `tax_treatment` and
// `tax_amount` are NOT NULL with no DB default, so a create that omits them fails outright; and a
// status-sync update must never write null over a recorded currency/tax figure.
// ============================================================================

Deno.test({
  name: '#478 — a created SI mirror carries currency, tax_amount, tax_template and tax_treatment=inclusive (amount IS the ERP grand_total)',
  fn: async () => {
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' }, projects: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-author-1' },
      {
        id: 'pmo-si-478-1', si_number: 'ACC-SINV-2026-00478', amount: '111000.00',
        erp_outstanding_amount: '111000.00', erp_docstatus: 0, erp_modified: '2026-08-19 10:00:00.000000',
        currency: 'IDR', tax_amount: '11000.00', tax_template: 'Indonesia PPN 11% - RIS',
      },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-si-478-1', projectId: 'proj-1', customerId: 'cust-1', erp_doc_kind: 'sales-invoice' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'sales_invoices');
    assert(insertCall !== undefined, 'expected an insert into sales_invoices');
    const row = insertCall!.args[0] as Record<string, unknown>;
    assertEquals(row.currency, 'IDR', 'the mirror preserves the SOURCE doc currency, never a PMO constant');
    assertEquals(row.tax_amount, '11000.00');
    assertEquals(row.tax_template, 'Indonesia PPN 11% - RIS');
    assertEquals(row.tax_treatment, 'inclusive', 'amount is the ERP grand_total, which includes taxes by definition');
  },
});

Deno.test({
  name: '#478 — a create with no ERP tax total still states tax_amount (0.00 = untaxed document, never unknown)',
  fn: async () => {
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' }, projects: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-si-478-2', si_number: 'ACC-SINV-2026-00479', amount: '5000.00', erp_outstanding_amount: '5000.00', erp_docstatus: 0, erp_modified: '2026-08-19 10:00:00.000000' },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-si-478-2', projectId: 'proj-1', customerId: 'cust-1', erp_doc_kind: 'sales-invoice' } },
    );
    const row = (calls.find((c) => c.method === 'insert' && c.table === 'sales_invoices'))!.args[0] as Record<string, unknown>;
    assertEquals(row.tax_amount, '0.00', 'tax_amount is NOT NULL with no DB default — the create branch must always state it');
    assertEquals(row.tax_treatment, 'inclusive');
  },
});

Deno.test({
  name: '#478 — a status-sync UPDATE omits currency/tax_amount/tax_template when the canonical does not carry them (never null over a recorded fact)',
  fn: async () => {
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' }, projects: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-si-478-3', si_number: 'ACC-SINV-2026-00480', amount: '5000.00', erp_outstanding_amount: '0.00', erp_docstatus: 1, erp_modified: '2026-08-19 11:00:00.000000' },
      { domain: 'revenue', operation: 'transition', record: { id: 'pmo-si-478-3', erp_doc_kind: 'sales-invoice', externalRecordId: 'ACC-SINV-2026-00480', verb: 'submit' } },
    );
    const patch = (calls.find((c) => c.method === 'update' && c.table === 'sales_invoices'))!.args[0] as Record<string, unknown>;
    assert(!('currency' in patch), 'currency is NOT NULL — an absent value must be omitted, not written as null');
    assert(!('tax_amount' in patch), 'tax_amount is NOT NULL — an absent value must be omitted, not written as null');
    assert(!('tax_template' in patch), 'nulling a recorded template on a status tick would erase a fact ERP still holds');
    assertEquals(patch.tax_treatment, 'inclusive', 'the marker rides with amount, which this patch sets from grand_total');
  },
});

// ============================================================================
// Luna money audit — BLOCK 4: a PMO-created SI must stamp author_user_id = the caller (creator) so
// the submit_sales_invoice SoD (approver≠author) is NOT a no-op (the RPC skips the check when the
// author is null). An inbound-adopted SI (no PMO caller) keeps author_user_id null — SoD-exempt.
// ============================================================================

Deno.test({
  name: "Luna BLOCK 4 — READ_MODEL_WRITERS['revenue'].upsert (kind sales-invoice, create) stamps author_user_id = the caller's user id (creator) so the submit SoD is not a no-op",
  fn: async () => {
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' }, projects: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-author-1' },
      { id: 'pmo-si-block4-1', si_number: 'ACC-SINV-2026-00001', amount: '50000.00', erp_outstanding_amount: '50000.00', erp_docstatus: 0, erp_modified: '2026-07-12 10:00:00.000000' },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-si-block4-1', projectId: 'proj-1', customerId: 'cust-1', erp_doc_kind: 'sales-invoice' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'sales_invoices');
    assert(insertCall !== undefined, 'expected an insert into sales_invoices');
    const row = insertCall!.args[0] as Record<string, unknown>;
    assertEquals(row.author_user_id, 'user-author-1', 'a PMO-created SI must stamp author_user_id = the caller (creator) so submit SoD is not a no-op');
  },
});

Deno.test({
  name: "Luna BLOCK 4 — an inbound-adopted SI (no PMO caller) keeps author_user_id null (SoD-exempt)",
  fn: async () => {
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' }, projects: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' }, // no callerUserId — the inbound-adopted path
      { id: 'pmo-si-block4-2', si_number: 'ACC-SINV-2026-00002', amount: '50000.00', erp_outstanding_amount: '50000.00', erp_docstatus: 0, erp_modified: '2026-07-12 10:00:00.000000' },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-si-block4-2', projectId: 'proj-1', customerId: 'cust-1', erp_doc_kind: 'sales-invoice' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'sales_invoices');
    const row = insertCall!.args[0] as Record<string, unknown>;
    assertEquals(row.author_user_id, null, 'an inbound-adopted SI (no PMO caller) keeps author_user_id null — SoD-exempt');
  },
});

// ============================================================================
// Luna re-audit BLOCK 3 — SI cancel auto-unlink (AC-SAR-022, OQ-SAR-1 #8). ERPNext cancels an SI that
// a Receive Payment Entry references with a 200 and AUTO-UNLINKS the PE's `references` child table.
// `transitionPolicy.reconcileSiCancelAutoUnlink` is the designated reconcile helper but was wired to
// NOTHING but its own test: the SI-cancel mirror updated only the SI, leaving every referencing
// `incoming_payments` row pointing at a cancelled invoice (a stale `sales_invoice_id` — PMO shows the
// receipt still allocated to an invoice ERPNext has since made on-account).
// ============================================================================

function receiptStateClient(rows: Array<{ org_id: string; sales_invoice_id: string | null; status: string }>) {
  const { client: other } = makeFakeClient();
  return {
    from(table: string) {
      if (table !== 'incoming_payments') return other.from(table);
      return { update: (patch: Record<string, unknown>) => {
        const filters: Array<[string, string]> = [];
        const chain = {
          eq: (column: string, value: string) => { filters.push([column, value]); return chain; },
          then: (resolve: (value: { error: null }) => void) => {
            for (const row of rows) {
              if (filters.every(([column, value]) => row[column as 'org_id' | 'sales_invoice_id'] === value)) Object.assign(row, patch);
            }
            resolve({ error: null });
          },
        };
        return chain;
      } };
    },
  };
}

Deno.test({
  name: "Luna B3 — READ_MODEL_WRITERS['revenue'].upsert (kind sales-invoice, verb cancel) unlinks every referencing incoming_payments row (sales_invoice_id -> null), matching ERPNext's auto-unlink",
  fn: async () => {
    const rows = [
      ...Array.from({ length: 1001 }, () => ({ org_id: 'org-1', sales_invoice_id: 'pmo-si-1' as string | null, status: 'Submitted' })),
      { org_id: 'org-1', sales_invoice_id: 'other', status: 'Submitted' },
      { org_id: 'org-2', sales_invoice_id: 'pmo-si-1', status: 'Submitted' },
    ];
    const client = receiptStateClient(rows);
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-si-1', si_number: 'ACC-SINV-2026-00001', amount: '50000.00', erp_outstanding_amount: '0.00', erp_docstatus: 2, erp_modified: '2026-07-16 09:00:00.000000', erp_amended_from: null },
      { domain: 'revenue', operation: 'transition', record: { id: 'pmo-si-1', erp_doc_kind: 'sales-invoice', externalRecordId: 'ACC-SINV-2026-00001', verb: 'cancel' } },
    );
    assert(rows.slice(0, 1001).every((row) => row.sales_invoice_id === null && row.status === 'Submitted'), 'all matching receipts become on-account and retain status');
    assertEquals(rows.slice(1001), [
      { org_id: 'org-1', sales_invoice_id: 'other', status: 'Submitted' },
      { org_id: 'org-2', sales_invoice_id: 'pmo-si-1', status: 'Submitted' },
    ], 'other organizations and invoices remain unchanged');
  },
});

Deno.test({
  name: 'Luna B3 — an SI cancel with no referencing incoming payments succeeds',
  fn: async () => {
    const rows: Array<{ org_id: string; sales_invoice_id: string | null; status: string }> = [];
    const client = receiptStateClient(rows);
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-si-2', si_number: 'ACC-SINV-2026-00002', amount: '50000.00', erp_docstatus: 2, erp_modified: '2026-07-16 09:00:00.000000' },
      { domain: 'revenue', operation: 'transition', record: { id: 'pmo-si-2', erp_doc_kind: 'sales-invoice', externalRecordId: 'ACC-SINV-2026-00002', verb: 'cancel' } },
    );
    assertEquals(rows, [], 'an empty set stays empty');
  },
});

Deno.test({
  name: 'Luna B3 — a NON-cancel SI mirror (a plain status sync, docstatus 1) never unlinks a PE-receive',
  fn: async () => {
    const { client, calls } = makeFakeClient({}, { incoming_payments: [{ id: 'pmo-ip-1' }] });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-si-3', si_number: 'ACC-SINV-2026-00003', amount: '50000.00', erp_outstanding_amount: '0.00', erp_docstatus: 1, erp_modified: '2026-07-16 10:00:00.000000' },
      { domain: 'revenue', operation: 'transition', record: { id: 'pmo-si-3', erp_doc_kind: 'sales-invoice', externalRecordId: 'ACC-SINV-2026-00003', verb: 'submit' } },
    );
    const unlinkUpdates = calls.filter((c) => c.method === 'update' && c.table === 'incoming_payments');
    assertEquals(unlinkUpdates.length, 0, 'a submitted (docstatus 1) SI must never unlink its receipts');
  },
});

// ============================================================================
// Luna money audit — SF6: incoming_payments.date is clobbered to null on CREATE because the base
// `patch` includes `date` (canonical.date, null from peReceiveFromDoc) and the create branch spreads
// `...patch` AFTER `date: record.date`, overwriting it. FIX: `date` is a create-only command field
// (like the SI customer_id/project_id links) — removed from the base patch; the create branch keeps
// `date: record.date`. An UPDATE must NOT touch date (a status-sync mirror must never null it).
// ============================================================================

Deno.test({
  name: "Luna SF6 — READ_MODEL_WRITERS['revenue'].upsert (kind incoming-payment, create) retains the command's date (NOT clobbered to null by the base patch)",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      {
        id: 'pmo-ip-sf6-1',
        ip_number: 'ACC-PAY-2026-00001',
        // NOTE: canonical carries NO date (peReceiveFromDoc does not populate it) — the bug
        // clobbered the command's record.date with this null via the base `...patch` spread.
        amount: '50000.00',
        erp_docstatus: 1,
        erp_modified: '2026-07-12 12:00:00.000000',
      },
      {
        domain: 'revenue',
        operation: 'create',
        record: { id: 'pmo-ip-sf6-1', date: '2026-07-12', erp_doc_kind: 'incoming-payment' },
      },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'incoming_payments');
    assert(insertCall !== undefined, 'expected an insert into incoming_payments');
    const row = insertCall!.args[0] as Record<string, unknown>;
    assertEquals(
      row.date,
      '2026-07-12',
      'a created incoming_payment must retain the command record.date (the base patch must not clobber it to null)',
    );
  },
});

Deno.test({
  name: "Luna SF6 — an UPDATE (transition) does NOT include date in the patch (a status-sync mirror must never null a stable date)",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-ip-sf6-2', ip_number: 'ACC-PAY-2026-00001', amount: '50000.00', erp_docstatus: 2, erp_modified: '2026-07-13 11:00:00.000000', erp_amended_from: null },
      { domain: 'revenue', operation: 'transition', record: { id: 'pmo-ip-sf6-2', erp_doc_kind: 'incoming-payment', externalRecordId: 'ACC-PAY-2026-00001', verb: 'cancel' } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'incoming_payments');
    assert(updateCall !== undefined, 'expected an update on incoming_payments');
    const patch = updateCall!.args[0] as Record<string, unknown>;
    assert(
      !('date' in patch),
      'the update patch must NOT include date (a later mirror must never null a create-time date)',
    );
  },
});

Deno.test({
  name: "AC-WHA-006 READ_MODEL_WRITERS['revenue'].upsert (kind incoming-payment, create) stamps withholding_article from the command record",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    const canonical = { id: 'pmo-ip-wha-1', ip_number: 'ACC-PAY-2026-00002', amount: '1000.00', erp_docstatus: 1, erp_modified: '2026-07-12 12:00:00.000000' };
    await writer.upsert({ serviceClient: client as never, orgId: 'org-1' }, canonical,
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-ip-wha-1', date: '2026-07-12', erp_doc_kind: 'incoming-payment', withholding_article: 'pph4_2' } });
    const row = calls.find((c) => c.method === 'insert' && c.table === 'incoming_payments')!.args[0] as Record<string, unknown>;
    assertEquals(row.withholding_article, 'pph4_2');
    // An article outside the domain is never written (the column CHECK would fail the whole mirror).
    const other = makeFakeClient();
    await writer.upsert({ serviceClient: other.client as never, orgId: 'org-1' }, { ...canonical, id: 'pmo-ip-wha-2' },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-ip-wha-2', date: '2026-07-12', erp_doc_kind: 'incoming-payment', withholding_article: 'pph21' } });
    const otherRow = other.calls.find((c) => c.method === 'insert' && c.table === 'incoming_payments')!.args[0] as Record<string, unknown>;
    assert(!('withholding_article' in otherRow), 'an unknown article must not be written');
  },
});

Deno.test({
  name: "AC-WHA-006 an incoming-payment update mirror never writes withholding_article",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-ip-wha-3', ip_number: 'ACC-PAY-2026-00002', amount: '1000.00', erp_docstatus: 2, erp_modified: '2026-07-13 11:00:00.000000', erp_amended_from: null },
      { domain: 'revenue', operation: 'transition', record: { id: 'pmo-ip-wha-3', erp_doc_kind: 'incoming-payment', externalRecordId: 'ACC-PAY-2026-00002', verb: 'cancel', withholding_article: 'pph23' } },
    );
    const patch = calls.find((c) => c.method === 'update' && c.table === 'incoming_payments')!.args[0] as Record<string, unknown>;
    assert(!('withholding_article' in patch), 'a later ERP amendment must not clear or rewrite a stated article');
  },
});

// ============================================================================
// Luna money audit — SF7: the service-role writer bypasses RLS, so before copying a PMO-side link
// (customer_id/project_id/sales_invoice_id) from the command into a created row, it must SELECT the
// referenced row and assert org_id === ctx.orgId. A cross-org link is rejected with a classified
// AppError 'cross-org-link-rejected' (never silently linked). Applies to the SI create
// (companies.customer_id + projects.project_id) and the incoming-payment create
// (companies.customer_id + sales_invoices.sales_invoice_id). Null links skip the lookup.
// ============================================================================

Deno.test({
  name: "Luna SF7 — READ_MODEL_WRITERS['revenue'].upsert (kind sales-invoice, create) rejects a cross-org customer_id with code 'cross-org-link-rejected'",
  fn: async () => {
    // companies lookup returns a DIFFERENT org's row → the service-role writer must reject the link.
    const { client } = makeFakeClient({ companies: { org_id: 'org-OTHER' }, projects: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    let err: unknown = null;
    let threw = false;
    try {
      await writer.upsert(
        { serviceClient: client as never, orgId: 'org-1' },
        { id: 'pmo-si-sf7-1', si_number: 'ACC-SINV-2026-00001', amount: '50000.00', erp_outstanding_amount: '50000.00', erp_docstatus: 0, erp_modified: '2026-07-12 10:00:00.000000' },
        { domain: 'revenue', operation: 'create', record: { id: 'pmo-si-sf7-1', projectId: 'proj-1', customerId: 'cust-OTHER-ORG', erp_doc_kind: 'sales-invoice' } },
      );
    } catch (e) {
      threw = true;
      err = e;
    }
    assert(threw, 'a cross-org customer_id must be rejected (never silently linked by the service-role writer)');
    assertEquals((err as { code?: string }).code, 'cross-org-link-rejected', 'classified cross-org-link-rejected error code');
  },
});

Deno.test({
  name: "Luna SF7 — READ_MODEL_WRITERS['revenue'].upsert (kind sales-invoice, create) rejects a cross-org project_id with code 'cross-org-link-rejected'",
  fn: async () => {
    // companies is same-org but projects belongs to a different org → still rejected.
    const { client } = makeFakeClient({ companies: { org_id: 'org-1' }, projects: { org_id: 'org-OTHER' } });
    const writer = getReadModelWriter('revenue');
    let err: unknown = null;
    let threw = false;
    try {
      await writer.upsert(
        { serviceClient: client as never, orgId: 'org-1' },
        { id: 'pmo-si-sf7-2', si_number: 'ACC-SINV-2026-00002', amount: '50000.00', erp_outstanding_amount: '50000.00', erp_docstatus: 0, erp_modified: '2026-07-12 10:00:00.000000' },
        { domain: 'revenue', operation: 'create', record: { id: 'pmo-si-sf7-2', projectId: 'proj-OTHER-ORG', customerId: 'cust-1', erp_doc_kind: 'sales-invoice' } },
      );
    } catch (e) {
      threw = true;
      err = e;
    }
    assert(threw, 'a cross-org project_id must be rejected');
    assertEquals((err as { code?: string }).code, 'cross-org-link-rejected', 'classified cross-org-link-rejected error code');
  },
});

Deno.test({
  name: "Luna SF7 — READ_MODEL_WRITERS['revenue'].upsert (kind sales-invoice, create) passes when customer_id and project_id both belong to ctx.orgId",
  fn: async () => {
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' }, projects: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-si-sf7-3', si_number: 'ACC-SINV-2026-00003', amount: '50000.00', erp_outstanding_amount: '50000.00', erp_docstatus: 0, erp_modified: '2026-07-12 10:00:00.000000' },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-si-sf7-3', projectId: 'proj-1', customerId: 'cust-1', erp_doc_kind: 'sales-invoice' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'sales_invoices');
    assert(insertCall !== undefined, 'a same-org SI create must proceed to insert');
  },
});

Deno.test({
  name: "Luna SF7 — READ_MODEL_WRITERS['revenue'].upsert (kind incoming-payment, create) rejects a cross-org sales_invoice_id with code 'cross-org-link-rejected'",
  fn: async () => {
    const { client } = makeFakeClient({ companies: { org_id: 'org-1' }, sales_invoices: { org_id: 'org-OTHER' } });
    const writer = getReadModelWriter('revenue');
    let err: unknown = null;
    let threw = false;
    try {
      await writer.upsert(
        { serviceClient: client as never, orgId: 'org-1' },
        { id: 'pmo-ip-sf7-1', ip_number: 'ACC-PAY-2026-00001', amount: '50000.00', erp_docstatus: 1, erp_modified: '2026-07-12 12:00:00.000000' },
        { domain: 'revenue', operation: 'create', record: { id: 'pmo-ip-sf7-1', customerId: 'cust-1', salesInvoiceId: 'si-OTHER-ORG', date: '2026-07-12', erp_doc_kind: 'incoming-payment' } },
      );
    } catch (e) {
      threw = true;
      err = e;
    }
    assert(threw, 'a cross-org sales_invoice_id must be rejected');
    assertEquals((err as { code?: string }).code, 'cross-org-link-rejected', 'classified cross-org-link-rejected error code');
  },
});

Deno.test({
  name: "Luna SF7 — READ_MODEL_WRITERS['revenue'].upsert (kind incoming-payment, create) rejects a cross-org customer_id with code 'cross-org-link-rejected'",
  fn: async () => {
    const { client } = makeFakeClient({ companies: { org_id: 'org-OTHER' }, sales_invoices: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    let err: unknown = null;
    let threw = false;
    try {
      await writer.upsert(
        { serviceClient: client as never, orgId: 'org-1' },
        { id: 'pmo-ip-sf7-2', ip_number: 'ACC-PAY-2026-00002', amount: '50000.00', erp_docstatus: 1, erp_modified: '2026-07-12 12:00:00.000000' },
        { domain: 'revenue', operation: 'create', record: { id: 'pmo-ip-sf7-2', customerId: 'cust-OTHER-ORG', salesInvoiceId: 'si-1', date: '2026-07-12', erp_doc_kind: 'incoming-payment' } },
      );
    } catch (e) {
      threw = true;
      err = e;
    }
    assert(threw, 'a cross-org customer_id must be rejected');
    assertEquals((err as { code?: string }).code, 'cross-org-link-rejected', 'classified cross-org-link-rejected error code');
  },
});

Deno.test({
  name: "Luna SF7 — READ_MODEL_WRITERS['revenue'].upsert (kind incoming-payment, create) passes when customer_id and sales_invoice_id both belong to ctx.orgId",
  fn: async () => {
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' }, sales_invoices: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-ip-sf7-3', ip_number: 'ACC-PAY-2026-00003', amount: '50000.00', erp_docstatus: 1, erp_modified: '2026-07-12 12:00:00.000000' },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-ip-sf7-3', customerId: 'cust-1', salesInvoiceId: 'si-1', date: '2026-07-12', erp_doc_kind: 'incoming-payment' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'incoming_payments');
    assert(insertCall !== undefined, 'a same-org incoming-payment create must proceed to insert');
  },
});

Deno.test({
  name: "Luna SF7 — null/omitted links skip the cross-org lookup entirely (an on-account PE with no customer/sales_invoice is allowed, no select fired)",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-ip-sf7-4', ip_number: 'ACC-PAY-2026-00004', amount: '50000.00', erp_docstatus: 1, erp_modified: '2026-07-12 12:00:00.000000' },
      // no customerId, no salesInvoiceId — an on-account / unlinked receive
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-ip-sf7-4', date: '2026-07-12', erp_doc_kind: 'incoming-payment' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'incoming_payments');
    assert(insertCall !== undefined, 'an unlinked incoming-payment create must proceed (no links to validate)');
    const selectCalls = calls.filter((c) => c.method === 'select');
    assertEquals(selectCalls.length, 0, 'no link lookups when all links are null');
  },
});

// ============================================================================
// Luna re-audit BLOCK #11 — cross-org preflight is TOCTOU-prone: tolerate-and-quarantine at the
// mirror rather than hard-fail.
//
// `dispatchFactory.assertRevenueLinksSameOrg` validates every link BEFORE any ERP work, and 0109's
// in-flight-command delete guard blocks a linked project/customer/invoice from being deleted while
// this command's outbox row is unresolved. A residual window remains between the pre-flight SELECT
// and the outbox INSERT. If a linked row is deleted inside THAT window, the ERP money document has
// already been created and hard-failing the mirror leaves it INVISIBLE to PMO forever (the outbox
// retries into the same missing FK on every attempt).
//
// So the writer now distinguishes the two cases:
//   - the referenced row EXISTS but belongs to another org  -> still a hard 'cross-org-link-rejected'
//     (a genuine tenancy violation, and the pre-flight already rejected it before any ERP write, so
//     reaching here means something is badly wrong).
//   - the referenced row is GONE                            -> tolerate: mirror the money with that
//     link NULLED, landing the invoice in the existing "Unassigned" / on-account bucket where an
//     operator can re-attribute it. Real money is never invisible.
// ============================================================================

Deno.test({
  name: 'Luna B11 — a sales-invoice create whose project was DELETED in the TOCTOU window still mirrors, with project_id nulled (money never invisible)',
  fn: async () => {
    // companies row present + same org; projects row absent (deleted between pre-flight and mirror).
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-1' },
      { id: 'pmo-si-1', si_number: 'ACC-SINV-2026-00001', amount: '1000.00', erp_outstanding_amount: '1000.00', erp_docstatus: 1 },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-si-1', erp_doc_kind: 'sales-invoice', customerId: 'cust-1', projectId: 'proj-deleted' } },
    );
    const insert = calls.find((c) => c.table === 'sales_invoices' && c.method === 'insert');
    assert(insert !== undefined, 'the mirror insert must still happen — the ERP invoice is real money');
    const row = insert!.args[0] as { project_id: unknown; customer_id: unknown; amount: unknown };
    assertEquals(row.project_id, null, 'the vanished project link is nulled, not fabricated');
    assertEquals(row.customer_id, 'cust-1', 'the still-valid customer link is preserved');
    assertEquals(row.amount, '1000.00', 'the money fields are mirrored intact');
  },
});

Deno.test({
  name: 'Luna B11 — a sales-invoice create whose customer belongs to ANOTHER org is STILL hard-rejected (tolerance never covers a tenancy violation)',
  fn: async () => {
    const { client } = makeFakeClient({ companies: { org_id: 'org-2' } });
    const writer = getReadModelWriter('revenue');
    let err: unknown;
    try {
      await writer.upsert(
        { serviceClient: client as never, orgId: 'org-1' },
        { id: 'pmo-si-1', si_number: 'ACC-SINV-2026-00001', amount: '1000.00' },
        { domain: 'revenue', operation: 'create', record: { id: 'pmo-si-1', erp_doc_kind: 'sales-invoice', customerId: 'cust-org2' } },
      );
    } catch (e) {
      err = e;
    }
    assert(err !== undefined, 'a cross-org customer must never be tolerated');
    assertEquals((err as { code?: string }).code, 'cross-org-link-rejected', 'classified cross-org-link-rejected');
  },
});

Deno.test({
  name: 'Luna B11 — an incoming-payment create whose sales invoice was DELETED in the window still mirrors, on-account (sales_invoice_id nulled)',
  fn: async () => {
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-ip-1', ip_number: 'ACC-PE-2026-00001', amount: '500.00', erp_docstatus: 1 },
      {
        domain: 'revenue',
        operation: 'create',
        record: { id: 'pmo-ip-1', erp_doc_kind: 'incoming-payment', customerId: 'cust-1', salesInvoiceId: 'si-deleted', date: '2026-07-15' },
      },
    );
    const insert = calls.find((c) => c.table === 'incoming_payments' && c.method === 'insert');
    assert(insert !== undefined, 'the receipt mirror must still happen — the ERP payment entry is real money');
    const row = insert!.args[0] as { sales_invoice_id: unknown; customer_id: unknown; amount: unknown };
    assertEquals(row.sales_invoice_id, null, 'the vanished invoice link is nulled — the receipt becomes on-account');
    assertEquals(row.customer_id, 'cust-1', 'the still-valid customer link is preserved');
    assertEquals(row.amount, '500.00', 'the money fields are mirrored intact');
  },
});

Deno.test({
  name: 'Luna B11 — an incoming-payment create whose sales invoice belongs to ANOTHER org is STILL hard-rejected',
  fn: async () => {
    const { client } = makeFakeClient({ companies: { org_id: 'org-1' }, sales_invoices: { org_id: 'org-2' } });
    const writer = getReadModelWriter('revenue');
    let err: unknown;
    try {
      await writer.upsert(
        { serviceClient: client as never, orgId: 'org-1' },
        { id: 'pmo-ip-1', ip_number: 'ACC-PE-2026-00001', amount: '500.00' },
        {
          domain: 'revenue',
          operation: 'create',
          record: { id: 'pmo-ip-1', erp_doc_kind: 'incoming-payment', customerId: 'cust-1', salesInvoiceId: 'si-org2' },
        },
      );
    } catch (e) {
      err = e;
    }
    assert(err !== undefined, 'a cross-org sales_invoice_id must never be tolerated');
    assertEquals((err as { code?: string }).code, 'cross-org-link-rejected', 'classified cross-org-link-rejected');
  },
});

// ============================================================================
// Luna re-audit (SoD) — the APPROVER half of the two-person rule (OD-SAR-DRAFT-SUBMIT).
//
// An earlier round closed the AUTHOR side (an author can no longer self-submit, incl. via amend).
// The approver side stayed open: `author_user_id` was stamped ONLY on `create`, and the update branch
// deliberately excludes it. But `buildsSalesInvoiceBody` (dispatchFactory) confirms that `update` AND
// `transition{verb:'amend'}` REBUILD the ERP Sales Invoice body from the caller-supplied `items` —
// i.e. they SET THE MONEY — while `isRevenueSiSubmitTransition` fires only on verb 'submit'. So the
// designated approver B could rewrite A's 1,000 draft to 1,000,000 (author still recorded as A) and
// then submit it: approver≠author passed against a person who never chose that number.
//
// Fix: whoever BUILDS the body is the author. A body-building update re-stamps author_user_id.
// The subtle half: on the inbound/sweep path there is NO caller (`ctx.callerUserId` undefined) and the
// key must be OMITTED, never written as null — nulling a real author would re-open the NULL-author
// hole 0108 §B fails closed on.
// ============================================================================

Deno.test({
  name: "Luna SoD — a BODY-BUILDING sales-invoice update re-stamps author_user_id = the updating caller (B), so B cannot then approve the money B just set",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-approver-b' },
      { id: 'pmo-si-sod-1', si_number: 'ACC-SINV-2026-00010', amount: '1000000.00', erp_outstanding_amount: '1000000.00', erp_docstatus: 0, erp_modified: '2026-07-19 10:00:00.000000' },
      { domain: 'revenue', operation: 'update', record: { id: 'pmo-si-sod-1', erp_doc_kind: 'sales-invoice', items: [{ rate: 1000000 }] } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'sales_invoices');
    assert(updateCall !== undefined, 'expected an update on sales_invoices');
    const patch = updateCall!.args[0] as Record<string, unknown>;
    assertEquals(patch.author_user_id, 'user-approver-b', 'the caller who rebuilt the SI body IS the author of that money');
  },
});

Deno.test({
  name: "Luna SoD — a transition{verb:'amend'} (which rebuilds the body) also re-stamps author_user_id = the amending caller",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-approver-b' },
      { id: 'pmo-si-sod-2', si_number: 'ACC-SINV-2026-00011', amount: '1000000.00', erp_outstanding_amount: '1000000.00', erp_docstatus: 0, erp_modified: '2026-07-19 11:00:00.000000', erp_amended_from: 'ACC-SINV-2026-00010' },
      { domain: 'revenue', operation: 'transition', record: { id: 'pmo-si-sod-2', erp_doc_kind: 'sales-invoice', verb: 'amend', items: [{ rate: 1000000 }] } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'sales_invoices');
    const patch = updateCall!.args[0] as Record<string, unknown>;
    assertEquals(patch.author_user_id, 'user-approver-b', "an amend rebuilds the body from the caller's items — the amender is the author");
  },
});

Deno.test({
  name: "Luna SoD — a NON-body-building transition (verb 'submit'/'cancel' — a lifecycle-only patch) does NOT change author_user_id",
  fn: async () => {
    for (const verb of ['submit', 'cancel']) {
      const { client, calls } = makeFakeClient();
      const writer = getReadModelWriter('revenue');
      await writer.upsert(
        { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-approver-b' },
        { id: 'pmo-si-sod-3', si_number: 'ACC-SINV-2026-00012', amount: '1000.00', erp_outstanding_amount: '1000.00', erp_docstatus: verb === 'cancel' ? 2 : 1, erp_modified: '2026-07-19 12:00:00.000000' },
        { domain: 'revenue', operation: 'transition', record: { id: 'pmo-si-sod-3', erp_doc_kind: 'sales-invoice', verb } },
      );
      const updateCall = calls.find((c) => c.method === 'update' && c.table === 'sales_invoices');
      const patch = updateCall!.args[0] as Record<string, unknown>;
      assert(
        !('author_user_id' in patch),
        `verb '${verb}' builds no body — it must leave authorship exactly as recorded (submitting is NOT authoring)`,
      );
    }
  },
});

Deno.test({
  name: 'Luna SoD — the inbound/sweep path (no callerUserId) OMITS author_user_id on a body-building update: a machine tick must never null a real author',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' }, // no callerUserId — inbound feed / sweep finalize of an unattributed row
      { id: 'pmo-si-sod-4', si_number: 'ACC-SINV-2026-00013', amount: '1000.00', erp_outstanding_amount: '1000.00', erp_docstatus: 0, erp_modified: '2026-07-19 13:00:00.000000' },
      { domain: 'revenue', operation: 'update', record: { id: 'pmo-si-sod-4', erp_doc_kind: 'sales-invoice', items: [{ rate: 1000 }] } },
    );
    const updateCall = calls.find((c) => c.method === 'update' && c.table === 'sales_invoices');
    const patch = updateCall!.args[0] as Record<string, unknown>;
    assert(
      !('author_user_id' in patch),
      'no caller ⇒ the key must be ABSENT (writing null would wipe a real author and re-open the NULL-author SoD hole 0108 §B fails closed on)',
    );
  },
});

// ============================================================================
// SoD DEFECT 1 — authorship must be a SET, not a last-writer-wins scalar.
//
// `author_user_id` records only the MOST RECENT body-writer, and the submit RPC compared against that
// single value. Exploit: A authors a 1,000,000 invoice; A asks the designated approver B to fix the
// due date; B's update REBUILDS the body, so `author_user_id` becomes B; B is now SoD-blocked, so A
// submits — and the RPC sees author B ≠ submitter A and PASSES. A both set the money and approved it.
//
// The invariant is "NOBODY WHO EVER WROTE THE BODY MAY APPROVE". The writer therefore APPENDS every
// body-writing caller to `sales_invoice_authors` (append-only; `ignoreDuplicates` so a repeat writer
// is a no-op), and the RPC refuses any submitter present in that set. `author_user_id` is kept (other
// code + 0106's mirror guard reference it) but is no longer the SoD oracle.
// ============================================================================

Deno.test({
  name: 'SoD author SET — an SI create APPENDS the creator to sales_invoice_authors (append-only, ignoreDuplicates)',
  fn: async () => {
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-a' },
      { id: 'pmo-si-set-1', si_number: 'ACC-SINV-2026-00020', amount: '1000000.00', erp_docstatus: 0 },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-si-set-1', erp_doc_kind: 'sales-invoice', customerId: 'cust-1', items: [{ rate: 1000000 }] } },
    );
    const authorCall = calls.find((c) => c.table === 'sales_invoice_authors' && c.method === 'upsert');
    assert(authorCall !== undefined, 'expected the creator to be appended to the author SET');
    const row = authorCall!.args[0] as Record<string, unknown>;
    assertEquals(row.org_id, 'org-1');
    assertEquals(row.sales_invoice_id, 'pmo-si-set-1');
    assertEquals(row.user_id, 'user-a');
    const opts = authorCall!.args[1] as Record<string, unknown>;
    assertEquals(opts.onConflict, 'sales_invoice_id,user_id');
    assertEquals(opts.ignoreDuplicates, true, 'append-only: a repeat body-writer must be a no-op, never an error');
  },
});

Deno.test({
  name: "SoD author SET — a body-building update APPENDS the updating caller (B) so A, the ORIGINAL author, can no longer approve it either",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-b' },
      { id: 'pmo-si-set-2', si_number: 'ACC-SINV-2026-00021', amount: '1000000.00', erp_docstatus: 0 },
      { domain: 'revenue', operation: 'update', record: { id: 'pmo-si-set-2', erp_doc_kind: 'sales-invoice', items: [{ rate: 1000000 }] } },
    );
    const authorCall = calls.find((c) => c.table === 'sales_invoice_authors' && c.method === 'upsert');
    assert(authorCall !== undefined, 'a body-building update must APPEND its caller — the set never loses A');
    assertEquals((authorCall!.args[0] as Record<string, unknown>).user_id, 'user-b');
  },
});

Deno.test({
  name: "SoD author SET — a transition{verb:'amend'} also APPENDS the amending caller",
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-b' },
      { id: 'pmo-si-set-3', si_number: 'ACC-SINV-2026-00022', amount: '1000000.00', erp_docstatus: 0 },
      { domain: 'revenue', operation: 'transition', record: { id: 'pmo-si-set-3', erp_doc_kind: 'sales-invoice', verb: 'amend', items: [{ rate: 1000000 }] } },
    );
    const authorCall = calls.find((c) => c.table === 'sales_invoice_authors' && c.method === 'upsert');
    assert(authorCall !== undefined, 'an amend rebuilds the body — the amender joins the author set');
    assertEquals((authorCall!.args[0] as Record<string, unknown>).user_id, 'user-b');
  },
});

Deno.test({
  name: "SoD author SET — a NON-body-building transition (submit/cancel) appends NOTHING (submitting is not authoring)",
  fn: async () => {
    for (const verb of ['submit', 'cancel']) {
      const { client, calls } = makeFakeClient();
      const writer = getReadModelWriter('revenue');
      await writer.upsert(
        { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-b' },
        { id: 'pmo-si-set-4', si_number: 'ACC-SINV-2026-00023', amount: '1000.00', erp_docstatus: verb === 'cancel' ? 2 : 1 },
        { domain: 'revenue', operation: 'transition', record: { id: 'pmo-si-set-4', erp_doc_kind: 'sales-invoice', verb } },
      );
      assert(
        calls.find((c) => c.table === 'sales_invoice_authors') === undefined,
        `verb '${verb}' builds no body — the approver must not be poisoned into the author set by approving`,
      );
    }
  },
});

Deno.test({
  name: 'SoD author SET — the inbound/sweep path (no callerUserId) appends NOTHING (a machine tick authors nothing)',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-si-set-5', si_number: 'ACC-SINV-2026-00024', amount: '1000.00', erp_docstatus: 0 },
      { domain: 'revenue', operation: 'update', record: { id: 'pmo-si-set-5', erp_doc_kind: 'sales-invoice', items: [{ rate: 1000 }] } },
    );
    assert(calls.find((c) => c.table === 'sales_invoice_authors') === undefined, 'no caller ⇒ nothing to append');
  },
});

Deno.test({
  name: 'AC-PB-013 a created claim invoice mirror carries the claim work order',
  fn: async () => {
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' }, projects: { org_id: 'org-1' }, work_orders: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-author-1' },
      { id: 'pmo-claim-1', si_number: 'ACC-SINV-2026-00766', amount: '160000.00', erp_outstanding_amount: '160000.00', erp_docstatus: 0, erp_modified: '2026-10-06 10:00:00.000000', currency: 'IDR', tax_amount: '0.00' },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-claim-1', projectId: 'proj-1', customerId: 'cust-1', workOrderId: 'wo-1', erp_doc_kind: 'sales-invoice' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'sales_invoices');
    assert(insertCall !== undefined, 'expected an insert into sales_invoices');
    assertEquals((insertCall!.args[0] as Record<string, unknown>).work_order_id, 'wo-1');
  },
});

Deno.test({
  name: 'AC-PB-013 a created invoice that names no work order writes no work_order_id key',
  fn: async () => {
    const { client, calls } = makeFakeClient({ companies: { org_id: 'org-1' }, projects: { org_id: 'org-1' } });
    const writer = getReadModelWriter('revenue');
    await writer.upsert(
      { serviceClient: client as never, orgId: 'org-1', callerUserId: 'user-author-1' },
      { id: 'pmo-si-766', si_number: 'ACC-SINV-2026-00767', amount: '1000.00', erp_outstanding_amount: '1000.00', erp_docstatus: 0, erp_modified: '2026-10-06 10:00:00.000000', currency: 'IDR', tax_amount: '0.00' },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-si-766', projectId: 'proj-1', customerId: 'cust-1', erp_doc_kind: 'sales-invoice' } },
    );
    const insertCall = calls.find((c) => c.method === 'insert' && c.table === 'sales_invoices');
    assert(insertCall !== undefined, 'expected an insert into sales_invoices');
    assertEquals('work_order_id' in (insertCall!.args[0] as Record<string, unknown>), false);
  },
});

Deno.test({
  name: 'AC-EFK-003 mirror creates and refreshes omit PMO-owned e-Faktur values for both invoice rows',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    const canonical = {
      id: 'invoice-efaktur-test', vi_number: 'VI-TEST', si_number: 'SI-TEST',
      invoice_date: '2026-10-01', reference_number: 'REF-TEST', amount: '100.00',
      erp_outstanding_amount: '100.00', erp_docstatus: 1, erp_modified: '2026-10-01T00:00:00Z',
      efaktur_number: '010.001-26.12345678', efaktur_date: '2026-10-01',
      tax_amount: '0.00', withheld_amount: '0.00',
    };
    const procurementWriter = getReadModelWriter('procurement');
    const revenueWriter = getReadModelWriter('revenue');

    await procurementWriter.upsert(
      { serviceClient: client as never, orgId: 'org-1' }, canonical,
      { domain: 'procurement', operation: 'create', record: { id: canonical.id, procurementId: 'proc-1', erp_doc_kind: 'purchase-invoice' } },
    );
    await revenueWriter.upsert(
      { serviceClient: client as never, orgId: 'org-1' }, canonical,
      { domain: 'revenue', operation: 'create', record: { id: canonical.id, erp_doc_kind: 'sales-invoice' } },
    );
    await procurementWriter.upsert(
      { serviceClient: client as never, orgId: 'org-1' }, canonical,
      { domain: 'procurement', operation: 'transition', record: { id: canonical.id, erp_doc_kind: 'purchase-invoice', verb: 'submit' } },
    );
    await revenueWriter.upsert(
      { serviceClient: client as never, orgId: 'org-1' }, canonical,
      { domain: 'revenue', operation: 'transition', record: { id: canonical.id, erp_doc_kind: 'sales-invoice', verb: 'submit' } },
    );

    const invoiceWrites = calls.filter((call) =>
      (call.method === 'insert' || call.method === 'update')
      && (call.table === 'sales_invoices' || call.table === 'procurement_invoices')
    );
    assertEquals(invoiceWrites.length, 4, 'two invoice types each have a create and update write');
    for (const call of invoiceWrites) {
      const patch = call.args[0] as Record<string, unknown>;
      assert(!('efaktur_number' in patch), `${call.table} ${call.method} omits efaktur_number`);
      assert(!('efaktur_date' in patch), `${call.table} ${call.method} omits efaktur_date`);
    }
  },
});

// ============================================================================
// #876 (0266, DD-VWH-1/7) — the PI mirror states withheld_amount on every create and never nulls it on an update.
// ============================================================================

Deno.test({
  name: 'AC-VWH-006 a created PI mirror with tax withheld stores the gross amount, the VAT and the withheld tax',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    await getReadModelWriter('procurement').upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      {
        id: 'pmo-pi-876-1', vi_number: 'ACC-PINV-2026-00876', invoice_date: '2026-10-07', amount: '1110000.00',
        erp_outstanding_amount: '1090000.00', erp_docstatus: 1, erp_modified: '2026-10-07 10:00:00.000000',
        tax_amount: '110000.00', withheld_amount: '20000.00', tax_template: 'PPN 11 + PPh 23 - RIS',
      },
      { domain: 'procurement', operation: 'create', record: { id: 'pmo-pi-876-1', procurementId: 'proc-1', erp_doc_kind: 'purchase-invoice' } },
    );
    const row = calls.find((c) => c.method === 'insert' && c.table === 'procurement_invoices')!.args[0] as Record<string, unknown>;
    assertEquals(row.amount, '1110000.00');
    assertEquals(row.tax_amount, '110000.00');
    assertEquals(row.withheld_amount, '20000.00');
    assertEquals(row.status, 'Received', 'the net 1,090,000 is still owed');
  },
});

Deno.test({
  name: 'AC-VWH-006 a PI create whose canonical carries no withholding is refused — never a guessed 0.00, never a write',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    let code: unknown;
    try {
      await getReadModelWriter('procurement').upsert(
        { serviceClient: client as never, orgId: 'org-1' },
        { id: 'pmo-pi-876-2', vi_number: 'ACC-PINV-2026-00879', amount: '5000.00', tax_amount: '0.00', erp_outstanding_amount: '5000.00', erp_docstatus: 0 },
        { domain: 'procurement', operation: 'create', record: { id: 'pmo-pi-876-2', procurementId: 'proc-1', erp_doc_kind: 'purchase-invoice' } },
      );
    } catch (err) {
      code = (err as { code?: string }).code;
    }
    assertEquals(code, 'BAD_REQUEST', 'an incomplete money header must refuse the create');
    assert(!calls.some((c) => c.method === 'insert' && c.table === 'procurement_invoices'), 'no mirror row may be written');
  },
});

Deno.test({
  name: 'AC-VWH-006 a PI update without the withholding writes none of the money header (amount, VAT, treatment, withheld all omitted)',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    await getReadModelWriter('procurement').upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-pi-876-3', vi_number: 'ACC-PINV-2026-00880', amount: '5000.00', tax_amount: '500.00', erp_outstanding_amount: '0.00', erp_docstatus: 1 },
      { domain: 'procurement', operation: 'transition', record: { id: 'pmo-pi-876-3', erp_doc_kind: 'purchase-invoice', externalRecordId: 'ACC-PINV-2026-00880', verb: 'submit' } },
    );
    const patch = calls.find((c) => c.method === 'update' && c.table === 'procurement_invoices')!.args[0] as Record<string, unknown>;
    for (const key of ['withheld_amount', 'amount', 'tax_amount', 'tax_treatment']) {
      assert(!(key in patch), `${key} must be omitted when the withholding is unknown (a net total must never land as the gross)`);
    }
    assertEquals(patch.status, 'Paid', 'the lifecycle still follows ERPNext');
  },
});

Deno.test({
  name: 'AC-VWH-006 a PI update with the whole header writes gross, VAT, treatment and withheld together',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    await getReadModelWriter('procurement').upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-pi-876-4', vi_number: 'ACC-PINV-2026-00881', amount: '1110000.00', tax_amount: '110000.00', withheld_amount: '20000.00', erp_outstanding_amount: '0.00', erp_docstatus: 1 },
      { domain: 'procurement', operation: 'transition', record: { id: 'pmo-pi-876-4', erp_doc_kind: 'purchase-invoice', externalRecordId: 'ACC-PINV-2026-00881', verb: 'submit' } },
    );
    const patch = calls.find((c) => c.method === 'update' && c.table === 'procurement_invoices')!.args[0] as Record<string, unknown>;
    assertEquals(patch.amount, '1110000.00');
    assertEquals(patch.tax_amount, '110000.00');
    assertEquals(patch.withheld_amount, '20000.00');
    assertEquals(patch.tax_treatment, 'inclusive');
  },
});

Deno.test({
  name: 'AC-VWH-005 a created PI mirror states the bill currency from the ERP doc — never the org default',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    await getReadModelWriter('procurement').upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      {
        id: 'pmo-pi-876-5', vi_number: 'ACC-PINV-2026-00882', amount: '1110000.00', tax_amount: '110000.00',
        withheld_amount: '20000.00', erp_outstanding_amount: '1090000.00', erp_docstatus: 1, currency: 'IDR',
      },
      { domain: 'procurement', operation: 'create', record: { id: 'pmo-pi-876-5', procurementId: 'proc-1', erp_doc_kind: 'purchase-invoice' } },
    );
    const row = calls.find((c) => c.method === 'insert' && c.table === 'procurement_invoices')!.args[0] as Record<string, unknown>;
    assertEquals(row.currency, 'IDR');
  },
});

// #876 slice 2 (OQ-VWH-6, recovery) — the PPh type rides the entered-amounts marker on EVERY mirror write the
// command drives, including an update replay of an entered-amounts create; a template-path bill keeps NULL.
// ============================================================================

Deno.test({
  name: 'AC-VWH-024 a PI update whose command carries the entered-amounts marker stamps withheld_pph_type (recovery replay)',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    await getReadModelWriter('procurement').upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-pi-876-6', vi_number: 'ACC-PINV-2026-00883', amount: '1110000.00', tax_amount: '110000.00',
        withheld_amount: '20000.00', erp_outstanding_amount: '1090000.00', erp_docstatus: 1 },
      { domain: 'procurement', operation: 'update', idempotencyKey: 'k', record: { id: 'pmo-pi-876-6', erp_doc_kind: 'purchase-invoice',
        taxesFromAmounts: true, pphType: 'pph23', vatAmount: 110000, withheldAmount: 20000 } },
    );
    const patch = calls.find((c) => c.method === 'update' && c.table === 'procurement_invoices')!.args[0] as Record<string, unknown>;
    assertEquals(patch.withheld_pph_type, 'pph23', 'a recovery replay re-states the type the create stored');
    assertEquals(patch.withheld_amount, '20000.00', 'the type rides with the money header, never alone');
  },
});

Deno.test({
  name: 'AC-VWH-024 the template path keeps withheld_pph_type null: no marker on the command, no type on the row',
  fn: async () => {
    const { client, calls } = makeFakeClient();
    await getReadModelWriter('procurement').upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-pi-876-7', vi_number: 'ACC-PINV-2026-00884', amount: '1110000.00', tax_amount: '110000.00',
        withheld_amount: '0.00', erp_outstanding_amount: '1110000.00', erp_docstatus: 1, tax_template: 'Input VAT 11' },
      { domain: 'procurement', operation: 'create', record: { id: 'pmo-pi-876-7', procurementId: 'proc-1', erp_doc_kind: 'purchase-invoice' } },
    );
    const row = calls.find((c) => c.method === 'insert' && c.table === 'procurement_invoices')!.args[0] as Record<string, unknown>;
    assert(!('withheld_pph_type' in row), 'a template-path bill must NOT state a type — the type is the ERPNext payable account');
    // And the same for an update replay of a template-path bill that withholds (ERP-side PPh): still no type.
    const { client: c2, calls: calls2 } = makeFakeClient();
    await getReadModelWriter('procurement').upsert(
      { serviceClient: c2 as never, orgId: 'org-1' },
      { id: 'pmo-pi-876-8', vi_number: 'ACC-PINV-2026-00885', amount: '1110000.00', tax_amount: '110000.00',
        withheld_amount: '20000.00', erp_outstanding_amount: '1090000.00', erp_docstatus: 1, tax_template: 'PPN 11 + PPh 23' },
      { domain: 'procurement', operation: 'update', idempotencyKey: 'k', record: { id: 'pmo-pi-876-8', erp_doc_kind: 'purchase-invoice' } },
    );
    const patch = calls2.find((c) => c.method === 'update' && c.table === 'procurement_invoices')!.args[0] as Record<string, unknown>;
    assert(!('withheld_pph_type' in patch), 'a template-path update never states a type, even with tax withheld');
  },
});

Deno.test('invoice cancellation updates all matching receipts with one scoped operation', async () => {
  const { client, calls } = makeFakeClient({}, { incoming_payments: Array.from({ length: 1001 }, (_, i) => ({ id: `p-${i}` })) });
  await getReadModelWriter('revenue').upsert(
    { serviceClient: client as never, orgId: 'org-1' },
    { id: 'si', si_number: 'SI', amount: '10', erp_docstatus: 2 },
    { domain: 'revenue', operation: 'transition', record: { id: 'si', erp_doc_kind: 'sales-invoice', externalRecordId: 'SI', verb: 'cancel' } },
  );
  const updates = calls.filter((c) => c.table === 'incoming_payments' && c.method === 'update');
  assertEquals(updates.length, 1);
  assertEquals(updates[0].args[0], { sales_invoice_id: null });
  const filters = calls.filter((c) => c.table === 'incoming_payments' && c.method === 'update.eq').map((c) => c.args);
  assertEquals(filters, [['org_id', 'org-1'], ['sales_invoice_id', 'si']]);
});

Deno.test('invoice cancellation reports a failed receipt reconciliation', async () => {
  const { client } = makeFakeClient();
  const originalFrom = client.from.bind(client);
  const failureClient = {
    from(table: string) {
      if (table !== 'incoming_payments') return originalFrom(table);
      return { update: () => {
        const chain = { eq: () => chain, then: (resolve: (value: unknown) => void) => resolve({ error: { message: 'update failed', code: 'XX000' } }) };
        return chain;
      } };
    },
  };
  let failed = false;
  try {
    await getReadModelWriter('revenue').upsert(
      { serviceClient: failureClient as never, orgId: 'org-1' },
      { id: 'si', si_number: 'SI', amount: '10', erp_docstatus: 2 },
      { domain: 'revenue', operation: 'transition', record: { id: 'si', erp_doc_kind: 'sales-invoice', externalRecordId: 'SI', verb: 'cancel' } },
    );
  } catch (error) { failed = error instanceof Error && error.message.includes('update failed'); }
  assert(failed, 'update failure must reach the caller');
});

// ============================================================================
// #1825 — a receipt finalize records its Odoo read-back on the invoice mirror. The settle read the
// invoice back from Odoo AFTER reconciling the receipt against it, so those facts (the receipt's own
// reference, merged into the invoice's matched references, and the money header Odoo then showed) are
// the single-system evidence the awaiting-Odoo flag clears on — no wall-clock comparison.
// ============================================================================

const RECEIPT_READ_BACK_CANONICAL = {
  id: 'pmo-ip-1825',
  ip_number: 'ACC-PAY-2026-00001',
  amount: 111000,
  erp_docstatus: 1,
  erp_modified: '2026-11-05 09:59:00',
  odoo_matched_payment_refs: ['account.payment:42'],
  odoo_invoice_read_back: { erp_modified: '2026-11-05 10:00:00', erp_outstanding_amount: '0.00', odoo_read_at: '2026-11-05T10:00:01.000Z' },
};

Deno.test({
  name: "#1825 — READ_MODEL_WRITERS['revenue'].upsert (kind incoming-payment) records the read-back on the invoice mirror through the atomic merge RPC: this receipt's references plus the money the read showed",
  fn: async () => {
    const { client, calls } = makeFakeClient({ sales_invoices: { org_id: 'org-1' } });
    await getReadModelWriter('revenue').upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      RECEIPT_READ_BACK_CANONICAL,
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-ip-1825', erp_doc_kind: 'incoming-payment', salesInvoiceId: 'si-1' } },
    );
    const rpcs = calls.filter((c) => c.table === 'rpc' && c.method === 'record_sales_invoice_receipt_read_back');
    assertEquals(rpcs.length, 1, 'the read-back merge is one server-side statement (0695)');
    assertEquals(rpcs[0].args[0], {
      p_org: 'org-1',
      p_invoice_id: 'si-1',
      p_refs: ['account.payment:42'],
      p_erp_modified: '2026-11-05 10:00:00',
      p_outstanding: '0.00',
      p_status: 'Paid',
      p_odoo_read_at: '2026-11-05T10:00:01.000Z',
    });
    // #1825 (review I2): the writer no longer updates the invoice to merge — the stale-read race that
    // lost a concurrent receipt's ref lived exactly there.
    assertEquals(calls.filter((c) => c.table === 'sales_invoices' && c.method === 'update').length, 0,
      'no read-merge-write on the invoice mirror: the merge is atomic server-side');
  },
});

Deno.test({
  name: "#1825 — a receipt finalize whose read-back money is unreadable records the reference and the read facts, leaving the money keys out (null never overwrites erp_modified/odoo_read_at either — review M1)",
  fn: async () => {
    const { client, calls } = makeFakeClient({ sales_invoices: { org_id: 'org-1' } });
    await getReadModelWriter('revenue').upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      {
        ...RECEIPT_READ_BACK_CANONICAL,
        odoo_invoice_read_back: { erp_modified: '2026-11-05 10:00:00', odoo_read_at: '2026-11-05T10:00:01.000Z' },
      },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-ip-1825', erp_doc_kind: 'incoming-payment', salesInvoiceId: 'si-1' } },
    );
    const rpcs = calls.filter((c) => c.table === 'rpc' && c.method === 'record_sales_invoice_receipt_read_back');
    assertEquals(rpcs.length, 1);
    assertEquals(rpcs[0].args[0], {
      p_org: 'org-1',
      p_invoice_id: 'si-1',
      p_refs: ['account.payment:42'],
      p_erp_modified: '2026-11-05 10:00:00',
      p_outstanding: null,
      p_status: null,
      p_odoo_read_at: '2026-11-05T10:00:01.000Z',
    }, 'an unreadable header passes null for the money keys (the RPC coalesces — the mirror never erases what the ledger said)');
  },
});

Deno.test({
  name: "#1825 — a canonical without the read-back block writes nothing to the invoice mirror (ERPNext receipts, rows finalized before the evidence existed)",
  fn: async () => {
    const { client, calls } = makeFakeClient({ sales_invoices: { org_id: 'org-1' } });
    await getReadModelWriter('revenue').upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { id: 'pmo-ip-plain', ip_number: 'ACC-PAY-2026-00002', amount: 111000, erp_docstatus: 1, erp_modified: '2026-07-12 12:00:00.000000' },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-ip-plain', erp_doc_kind: 'incoming-payment', salesInvoiceId: 'si-1' } },
    );
    assertEquals(calls.filter((c) => c.table === 'sales_invoices' && c.method === 'update').length, 0, 'no invoice-mirror write without the read-back block');
    assertEquals(calls.filter((c) => c.table === 'rpc').length, 0, 'no merge RPC without the read-back block');
  },
});

Deno.test({
  name: "#1825 (review I1) — a replay after a failed invoice write treats the duplicate payment row as already applied and still records the read-back, so the awaiting-Odoo flag's evidence lands",
  fn: async () => {
    const calls: { table: string; method: string; args: unknown[] }[] = [];
    let inserts = 0;
    let readBacks = 0;
    const client = {
      from(table: string) {
        return {
          insert: async () => {
            calls.push({ table, method: 'insert', args: [] });
            // Attempt 1 commits the payment row; the replay re-inserts the SAME id and hits its key.
            return { error: inserts++ === 0 ? null : { message: 'duplicate key value violates unique constraint "incoming_payments_pkey"', code: '23505' } };
          },
          select(columns: string) {
            calls.push({ table, method: 'select', args: [columns] });
            const chain = {
              eq(column: string, value: string) {
                calls.push({ table, method: 'select.eq', args: [column, value] });
                return chain;
              },
              async maybeSingle() {
                calls.push({ table, method: 'maybeSingle', args: [] });
                return { data: { id: 'pmo-ip-1825', org_id: 'org-1' }, error: null };
              },
            };
            return chain;
          },
        };
      },
      rpc(fn: string, args: Record<string, unknown>) {
        calls.push({ table: 'rpc', method: fn, args: [args] });
        // Attempt 1's invoice write fails (the partial failure a replay must recover from).
        return Promise.resolve(readBacks++ === 0 ? { error: { message: 'invoice write failed', code: 'XX000' } } : { error: null });
      },
    };
    const writer = getReadModelWriter('revenue');
    const command = { domain: 'revenue', operation: 'create', record: { id: 'pmo-ip-1825', erp_doc_kind: 'incoming-payment', salesInvoiceId: 'si-1' } } as const;
    // Attempt 1: the payment row commits, the invoice write fails — the caller sees the failure.
    let firstError = '';
    try {
      await writer.upsert({ serviceClient: client as never, orgId: 'org-1' }, RECEIPT_READ_BACK_CANONICAL, command);
    } catch (error) { firstError = error instanceof Error ? error.message : String(error); }
    assertEquals(firstError, 'invoice write failed', 'the first attempt still fails loudly');
    // The replay: the duplicate key is recognized as the already-applied receipt, and the read-back
    // write runs — the flag's single-system evidence reaches the invoice (the FE clears on the ref).
    await writer.upsert({ serviceClient: client as never, orgId: 'org-1' }, RECEIPT_READ_BACK_CANONICAL, command);
    const readBackCalls = calls.filter((c) => c.table === 'rpc' && c.method === 'record_sales_invoice_receipt_read_back');
    assertEquals(readBackCalls.length, 2, 'the read-back write ran on BOTH attempts');
    assertEquals((readBackCalls[1].args[0] as Record<string, unknown>).p_refs, ['account.payment:42'],
      'the replay still merges the receipt reference — the flag is not stuck');
    const identity = calls.filter((c) => c.table === 'incoming_payments' && c.method === 'select.eq').map((c) => c.args);
    assertEquals(identity, [['org_id', 'org-1'], ['id', 'pmo-ip-1825']],
      'the duplicate row is identified by (org, id) before it is treated as applied');
  },
});

Deno.test({
  name: "#1825 (review I1) — a duplicate-key insert whose conflicting row is NOT this payment still fails the replay",
  fn: async () => {
    const calls: { table: string; method: string; args: unknown[] }[] = [];
    const client = {
      from(table: string) {
        return {
          insert: async () => ({ error: { message: 'duplicate key violates a constraint', code: '23505' } }),
          select(columns: string) {
            const chain = {
              eq() { return chain; },
              async maybeSingle() { return { data: null, error: null }; }, // no row with THIS id in THIS org
            };
            calls.push({ table, method: 'select', args: [columns] });
            return chain;
          },
        };
      },
      rpc() { return Promise.resolve({ error: null }); },
    };
    let failed = false;
    try {
      await getReadModelWriter('revenue').upsert(
        { serviceClient: client as never, orgId: 'org-1' },
        RECEIPT_READ_BACK_CANONICAL,
        { domain: 'revenue', operation: 'create', record: { id: 'pmo-ip-other', erp_doc_kind: 'incoming-payment', salesInvoiceId: 'si-1' } },
      );
    } catch { failed = true; }
    assert(failed, 'an unresolved duplicate key is a fault, not an already-applied receipt');
  },
});

Deno.test({
  name: "#1825 — the receipt reference merge takes only string references (a malformed entry cannot abort the read-back), and the update (non-create) branch records none",
  fn: async () => {
    const { client, calls } = makeFakeClient({ sales_invoices: { org_id: 'org-1' } });
    await getReadModelWriter('revenue').upsert(
      { serviceClient: client as never, orgId: 'org-1' },
      { ...RECEIPT_READ_BACK_CANONICAL, odoo_matched_payment_refs: ['account.payment:42', 42, 'account.payment:42'] },
      { domain: 'revenue', operation: 'create', record: { id: 'pmo-ip-1825', erp_doc_kind: 'incoming-payment', salesInvoiceId: 'si-1' } },
    );
    const rpcs = calls.filter((c) => c.table === 'rpc' && c.method === 'record_sales_invoice_receipt_read_back');
    assertEquals((rpcs[0].args[0] as Record<string, unknown>).p_refs, ['account.payment:42', 'account.payment:42'],
      "non-strings are filtered; duplicates are the server-side distinct's job (pgTAP)");
    // The update (non-create) branch of the payment mirror records no read-back: the settle evidence is
    // produced at commit — a later status-sync update carries no read-back block to write.
    const { client: updateClient, calls: updateCalls } = makeFakeClient();
    await getReadModelWriter('revenue').upsert(
      { serviceClient: updateClient as never, orgId: 'org-1' },
      RECEIPT_READ_BACK_CANONICAL,
      { domain: 'revenue', operation: 'update', record: { id: 'pmo-ip-1825', erp_doc_kind: 'incoming-payment' } },
    );
    assertEquals(updateCalls.filter((c) => c.table === 'rpc').length, 0, 'a payment update records no read-back');
    assertEquals(updateCalls.filter((c) => c.table === 'sales_invoices').length, 0, 'a payment update never touches the invoice mirror');
  },
});

// ── The bill of a payment request is linked to its request on the server ──

const requestBill = (operation: 'create' | 'update' = 'create', over: Record<string, unknown> = {}) => ({
  domain: 'procurement', operation, record: { id: 'req-1', erp_doc_kind: 'purchase-invoice', paymentRequestId: 'req-1', procurementId: 'proc-1', ...over } }) as never;
const requestBillRow = { id: 'req-1', vi_number: 'ACC-PINV-2026-00900', amount: '100.00', erp_outstanding_amount: '100.00', erp_docstatus: 1, withheld_amount: '0.00' };
function linkRig(insertError: { code: string; message: string } | null, linkError: { code: string; message: string } | null = null) {
  const { client, calls } = makeFakeClient();
  const from = client.from;
  client.from = (table: string) => {
    const real = from(table);
    return { ...real, insert: async (row: unknown) => { await real.insert(row); return { error: insertError as never }; } };
  };
  const rpc = client.rpc;
  client.rpc = (fn: string, args: Record<string, unknown>) => rpc(fn, args).then(() => ({ error: (fn === 'payment_request_link_erp_bill' ? linkError : null) as never }));
  const write = (command: unknown, isReplay = false) =>
    getReadModelWriter('procurement').upsert({ serviceClient: client as never, orgId: 'org-1', isReplay } as never, requestBillRow, command as never);
  return { write, links: () => calls.filter((c) => c.method === 'payment_request_link_erp_bill').map((c) => c.args[0]), calls };
}
const codeOf = (write: Promise<void>) => write.then(() => 'no error', (e: { code?: string }) => e.code);
const LINK = [{ p_request_id: 'req-1', p_invoice_id: 'req-1' }];

Deno.test('the bill of a payment request is linked after its mirror row is written', async () => {
  const rig = linkRig(null);
  await rig.write(requestBill());
  assertEquals(rig.links(), LINK);
  const order = rig.calls.map((c) => c.method);
  assert(order.indexOf('insert') < order.indexOf('payment_request_link_erp_bill'), 'the row comes first');
});

Deno.test('a repeat that finds the bill already written links it again', async () => {
  const duplicate = { code: '23505', message: 'duplicate key' };
  const replay = linkRig(duplicate);
  assertEquals(await codeOf(replay.write(requestBill(), true)), '23505');
  assertEquals(replay.links(), LINK);
  const first = linkRig(duplicate);
  assertEquals(await codeOf(first.write(requestBill())), '23505');
  assertEquals(first.links(), [], 'a first write that collides is another bill');
  const broken = linkRig({ code: '23502', message: 'null value' });
  assertEquals(await codeOf(broken.write(requestBill(), true)), '23502');
  assertEquals(broken.links(), []);
});

Deno.test('a link that the database refuses is not hidden, also on a repeat', async () => {
  const refusal = { code: '23514', message: 'PR_BILL_MISMATCH: x' };
  assertEquals(await codeOf(linkRig(null, refusal).write(requestBill())), '23514');
  assertEquals(await codeOf(linkRig({ code: '23505', message: 'duplicate key' }, refusal).write(requestBill(), true)), '23514');
});

Deno.test('a direct bill is never linked', async () => {
  const rig = linkRig(null);
  await rig.write(requestBill('create', { paymentRequestId: undefined }));
  await rig.write(requestBill('update', { paymentRequestId: undefined }));
  assertEquals(rig.links(), []);
});
