/**
 * db/revenue.ts — the money LIST reads (`listSalesInvoices` / `listIncomingPayments`).
 *
 * Read-model audit S6: both reads only applied a `.range()` when the caller opted into
 * `page`/`pageSize`, and the pages call them with NOTHING — so PostgREST silently capped the
 * response at `max_rows` (1000, `supabase/config.toml`). Past 1000 invoices the list AND its
 * client-side search see only the newest 1000: searching an invoice that EXISTS answers
 * "No invoices match your filters". These tests drive the exhaustive paged scan that closes it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

interface Call {
  table: string;
  columns: string;
  orders: Array<{ column: string; ascending?: boolean }>;
  range: [number, number] | null;
  eq: Array<[string, unknown]>;
  or: string[];
  neq: Array<[string, unknown]>;
  is: Array<[string, unknown]>;
  in: Array<[string, unknown[]]>;
  gt: Array<[string, unknown]>;
}

const h = vi.hoisted(() => {
  const state = {
    /** Successive responses per table, one per request the DAL issues. */
    pages: {} as Record<string, Array<Array<Record<string, unknown>>>>,
    calls: [] as Call[],
  };

  function builder(table: string) {
    const call: Call = { table, columns: '', orders: [], range: null, eq: [], or: [], neq: [], is: [], in: [], gt: [] };
    const b = {
      select(columns: string) { call.columns = columns; return b; },
      eq(column: string, value: unknown) { call.eq.push([column, value]); return b; },
      or(filters: string) { call.or.push(filters); return b; },
      neq(column: string, value: unknown) { call.neq.push([column, value]); return b; },
      is(column: string, value: unknown) { call.is.push([column, value]); return b; },
      gt(column: string, value: unknown) { call.gt.push([column, value]); return b; },
      in(column: string, values: unknown[]) { call.in.push([column, values]); return b; },
      order(column: string, opts?: { ascending?: boolean }) {
        call.orders.push({ column, ascending: opts?.ascending });
        return b;
      },
      range(from: number, to: number) { call.range = [from, to]; return b; },
      then(resolve: (v: { data: unknown; error: unknown }) => unknown) {
        state.calls.push(call);
        const queue = state.pages[table] ?? [];
        return resolve({ data: queue.shift() ?? [], error: null });
      },
    };
    return b;
  }

  return { from: vi.fn((table: string) => builder(table)), state };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));

import { listSalesInvoices, listIncomingPayments } from './revenue';

/** `n` invoice rows, numbered so the caller can identify the LAST one returned. */
function invoiceRows(n: number, offset = 0) {
  return Array.from({ length: n }, (_, i) => ({
    id: `si-${offset + i}`,
    si_number: `ACC-SINV-${offset + i}`,
    companies: { erp_payment_terms_days: 30, name: 'Acme Co' },
  }));
}

function paymentRows(n: number, offset = 0) {
  return Array.from({ length: n }, (_, i) => ({
    id: `ip-${offset + i}`,
    ip_number: `ACC-PAY-${offset + i}`,
    customer: { name: 'Acme Co' },
  }));
}

beforeEach(() => {
  h.state.pages = {};
  h.state.calls = [];
  h.from.mockClear();
});

describe('db/revenue listSalesInvoices — the list must not silently stop at PostgREST max_rows', () => {
  it('returns EVERY invoice past the 1000-row cap, so search can still find an older invoice', async () => {
    h.state.pages.sales_invoices = [invoiceRows(1000), invoiceRows(500, 1000)];

    const rows = await listSalesInvoices();

    expect(rows).toHaveLength(1500);
    // The oldest invoice — the one an unpaged read would silently drop — is present.
    expect(rows.some((r) => r.si_number === 'ACC-SINV-1499')).toBe(true);
    // #2480: a page starts after the last id of the page before it, never at a row number that a new invoice can move.
    expect(h.state.calls.map((c) => [c.gt, c.range])).toEqual([[[], [0, 999]], [[['id', 'si-999']], [0, 999]]]);
  });

  it('pages on a STABLE order (an id tiebreaker) so a concurrent write cannot duplicate or skip a row', async () => {
    h.state.pages.sales_invoices = [invoiceRows(1000), invoiceRows(1, 1000)];

    await listSalesInvoices();

    for (const call of h.state.calls) {
      expect(call.orders[call.orders.length - 1]).toEqual({ column: 'id', ascending: true });
    }
  });

  it('stops after one request when the first page is short (no needless round-trips)', async () => {
    h.state.pages.sales_invoices = [invoiceRows(3)];

    const rows = await listSalesInvoices();

    expect(rows).toHaveLength(3);
    expect(h.state.calls).toHaveLength(1);
  });


  it('still filters to one project and flattens the customer payment terms + name', async () => {
    h.state.pages.sales_invoices = [invoiceRows(1)];

    const rows = await listSalesInvoices({ projectId: 'proj-1' });

    expect(h.state.calls[0].eq).toContainEqual(['project_id', 'proj-1']);
    expect(rows[0].erp_payment_terms_days).toBe(30);
    expect(rows[0].customer_name).toBe('Acme Co');
  });

  // #781 (AC-FIN-001): the list resolves the customer's company NAME in the SAME query (it must
  // never render the opaque `customer_id`), so the projection embeds `companies.name` in the
  // existing explicit-FK join and flattens it to `customer_name`.
  it('AC-FIN-001: resolves the shared company display name in the one SI read', async () => {
    h.state.pages.sales_invoices = [[
      { id: 'si-1', si_number: 'ACC-SINV-1', companies: { erp_payment_terms_days: 30, name: 'Acme Legal Co', short_name: 'Acme' } },
    ]];

    const rows = await listSalesInvoices();

    expect(h.state.calls[0].columns).toBe(
      '*, retention_held, companies!sales_invoices_customer_id_fkey(erp_payment_terms_days,name,short_name), sales_invoice_authors(user_id), project:projects!sales_invoices_project_id_fkey(subject_to_vat,receipt_withholding_article)',
    );
    expect(rows[0].customer_name).toBe('Acme');
  });

  it('AC-FIN-001: a sales invoice with no resolved company yields customer_name null (never the id)', async () => {
    h.state.pages.sales_invoices = [[{ id: 'si-2', si_number: 'ACC-SINV-2', companies: null }]];
    const rows = await listSalesInvoices();
    expect(rows[0].customer_name).toBeNull();
  });

  // ── Round-6 re-audit, NIT 1: the row must carry the SoD oracle the DB actually uses.
  // 0113 moved that oracle from the last-writer-wins `author_user_id` scalar to the append-only
  // `sales_invoice_authors` SET. Without the set on the row, the page can only compare the scalar —
  // so an earlier body writer whom a co-worker's edit displaced sees an ENABLED "Submit" that 403s.
  it('NIT 1: reads the append-only author SET so the Submit affordance matches the DB oracle', async () => {
    h.state.pages.sales_invoices = [[
      {
        id: 'si-1',
        si_number: 'ACC-SINV-1',
        author_user_id: 'u-2',
        companies: { erp_payment_terms_days: 30 },
        sales_invoice_authors: [{ user_id: 'u-1' }, { user_id: 'u-2' }],
      },
    ]];

    const rows = await listSalesInvoices();

    expect(h.state.calls[0].columns).toContain('sales_invoice_authors');
    expect(rows[0].author_user_ids).toEqual(['u-1', 'u-2']);
  });

  it('NIT 1: an invoice with no recorded body writers yields an EMPTY author set (never undefined)', async () => {
    h.state.pages.sales_invoices = [[{ id: 'si-2', si_number: 'ACC-SINV-2', author_user_id: null, companies: null }]];

    const rows = await listSalesInvoices();

    expect(rows[0].author_user_ids).toEqual([]);
  });
});

describe('db/revenue listIncomingPayments — same cap, same fix', () => {
  it('filters invoice detail receipts server-side and excludes scheduled or cancelled receipts', async () => {
    h.state.pages.incoming_payments = [paymentRows(1)];

    await listIncomingPayments({ salesInvoiceId: 'inv-123' });

    // #1415: the live allocations on the invoice are read first (own request), then the receipts.
    const receiptRead = h.state.calls.find((c) => c.table === 'incoming_payments')!;
    expect(h.state.calls.map((c) => c.table)).toEqual(['incoming_payment_allocations', 'incoming_payments']);
    expect(receiptRead.or).toEqual(['and(sales_invoice_id.eq.inv-123,pmo_native.eq.false),allocation_details.cs.[{"invoice_id":"inv-123"}]']);
    expect(receiptRead.neq).toContainEqual(['status', 'Scheduled']);
    expect(receiptRead.is).toEqual([['erp_cancelled_at', null], ['cancelled_at', null]]);
  });

  it('AC-NPA-008 (#1415) a PMO receipt reaches an invoice through its live allocations, not its own invoice pointer', async () => {
    h.state.pages.incoming_payment_allocations = [[{ incoming_payment_id: 'rc-1' }, { incoming_payment_id: 'rc-2' }, { incoming_payment_id: 'rc-1' }]];
    h.state.pages.incoming_payments = [paymentRows(1)];

    await listIncomingPayments({ salesInvoiceId: 'inv-123' });

    const allocationRead = h.state.calls.find((c) => c.table === 'incoming_payment_allocations')!;
    expect(allocationRead.eq).toEqual([['sales_invoice_id', 'inv-123']]);
    expect(allocationRead.is).toEqual([['reversed_at', null]]);
    const receiptRead = h.state.calls.find((c) => c.table === 'incoming_payments')!;
    expect(receiptRead.or).toEqual([
      'and(sales_invoice_id.eq.inv-123,pmo_native.eq.false),allocation_details.cs.[{"invoice_id":"inv-123"}],id.in.(rc-1,rc-2)',
    ]);
  });

  it('W13 the invoice-filtered read leaves out a PMO receipt that only points at the invoice, which the whole list keeps', async () => {
    h.state.pages.incoming_payments = [paymentRows(1)];

    await listIncomingPayments({ salesInvoiceId: 'inv-123' });

    const receiptRead = h.state.calls.find((c) => c.table === 'incoming_payments')!;
    expect(receiptRead.or?.[0]).toContain('and(sales_invoice_id.eq.inv-123,pmo_native.eq.false)');
    // The pointer clause is bound to ERP receipts: no clause names a PMO receipt by its pointer alone.
    expect(receiptRead.or?.[0]?.replace('and(sales_invoice_id.eq.inv-123,pmo_native.eq.false)', '')).not.toMatch(/sales_invoice_id\.eq/);
    h.state.calls.length = 0;
    await listIncomingPayments();
    expect(h.state.calls.find((c) => c.table === 'incoming_payments')!.or).toEqual([]);
  });

  it('AC-NPA-008 (#1415) the embed carries only LIVE allocations into the row; a reversed one never settles anything', async () => {
    h.state.pages.incoming_payments = [[{
      id: 'ip-1', customer: null,
      allocations: [
        { id: 'a1', sales_invoice_id: 'si-1', amount: 60, cash_amount: 60, withheld_amount: 0, currency: 'IDR', reversed_at: null },
        { id: 'a2', sales_invoice_id: 'si-2', amount: 40, cash_amount: 40, withheld_amount: 0, currency: 'IDR', reversed_at: '2026-11-07T00:00:00Z' },
      ],
    }]];

    const rows = await listIncomingPayments();

    expect(rows[0].allocations).toEqual([{ id: 'a1', sales_invoice_id: 'si-1', amount: 60, cash_amount: 60, withheld_amount: 0, currency: 'IDR' }]);
  });

  it('returns EVERY payment past the 1000-row cap', async () => {
    h.state.pages.incoming_payments = [paymentRows(1000), paymentRows(20, 1000)];

    const rows = await listIncomingPayments();

    expect(rows).toHaveLength(1020);
    expect(rows.some((r) => r.ip_number === 'ACC-PAY-1019')).toBe(true);
    expect(h.state.calls.map((c) => c.range)).toEqual([[0, 999], [1000, 1999]]);
  });

  it('preserves distinct raw customer IDs even when their names are the same on different pages', async () => {
    h.state.pages.incoming_payments = [
      [{ ...paymentRows(1)[0], customer_id: 'cust-1' }, ...paymentRows(999, 1)],
      [{ ...paymentRows(1, 1000)[0], customer_id: 'cust-2' }],
    ];

    const rows = await listIncomingPayments();

    expect(rows[0]).toMatchObject({ customer_id: 'cust-1', customer_name: 'Acme Co' });
    expect(rows[1000]).toMatchObject({ customer_id: 'cust-2', customer_name: 'Acme Co' });
    expect(h.state.calls.map((call) => [call.table, call.range])).toEqual([
      ['incoming_payments', [0, 999]], ['incoming_payments', [1000, 1999]],
    ]);
    expect(h.state.calls.every((call) => call.eq.length === 0)).toBe(true);
  });

  it('pages on a STABLE order (an id tiebreaker)', async () => {
    h.state.pages.incoming_payments = [paymentRows(1000), []];

    await listIncomingPayments();

    for (const call of h.state.calls) {
      expect(call.orders[call.orders.length - 1]).toEqual({ column: 'id', ascending: true });
    }
  });


  // #781 (AC-FIN-001): incoming payments must ALSO resolve the customer company name in the SAME
  // read. PostgREST embeds break when the target gains a second FK, so the customer embed is
  // explicit-FK qualified exactly like projects.ts; the result flattens `customer: { name }`.
  it('AC-FIN-001: embeds the customer name (explicit FK) and flattens it to customer_name', async () => {
    h.state.pages.incoming_payments = [[
      { id: 'ip-1', ip_number: 'ACC-PAY-1', customer: { name: 'Acme Co' } },
    ]];

    const rows = await listIncomingPayments();

    expect(h.state.calls[0].columns).toBe('*, customer:companies!incoming_payments_customer_id_fkey(name), allocations:incoming_payment_allocations(id,sales_invoice_id,amount,cash_amount,withheld_amount,currency,reversed_at)');
    expect(rows[0].customer_name).toBe('Acme Co');
  });

  it('AC-FIN-001: a payment with no resolved company yields customer_name null (never the id)', async () => {
    h.state.pages.incoming_payments = [[{ id: 'ip-2', ip_number: 'ACC-PAY-2', customer: null }]];
    const rows = await listIncomingPayments();
    expect(rows[0].customer_name).toBeNull();
  });

  it('AC-OCI-054 selects the Odoo receipt command timestamp needed to show an invoice awaiting its next ERP read', async () => {
    h.state.pages.incoming_payments = [[{
      id: 'ip-1', status: 'Paid', sales_invoice_id: 'si-1', customer: { name: 'Acme Co' },
    }]];
    h.state.pages.external_command_outbox = [[{
      pmo_record_id: 'ip-1', state: 'confirmed', created_at: '2026-11-02T09:00:00.000Z', updated_at: '2026-11-02T09:01:00.000Z',
      external_record_id: 'account.payment:42', canonical: { id: 'ip-1', odoo_matched_payment_refs: ['account.payment:42'] },
    }]];

    const rows = await listIncomingPayments();

    expect(rows[0].push_command_state).toBe('confirmed');
    expect(rows[0].push_command_created_at).toBe('2026-11-02T09:00:00.000Z');
    expect(rows[0].push_command_updated_at).toBe('2026-11-02T09:01:00.000Z');
    // #1825: the receipt's own Odoo reference and the read-back evidence its committed command recorded.
    expect(rows[0].push_command_external_record_id).toBe('account.payment:42');
    expect(rows[0].push_command_matched_payment_refs).toEqual(['account.payment:42']);
    const commandRead = h.state.calls.find((call) => call.table === 'external_command_outbox');
    expect(commandRead?.columns).toBe('pmo_record_id, state, created_at, updated_at, external_record_id, canonical');
    expect(commandRead?.eq).toEqual([['domain', 'revenue'], ['external_tier', 'odoo']]);
    expect(commandRead?.in).toContainEqual(['pmo_record_id', ['ip-1']]);
    expect(commandRead?.in[1][0]).toBe('state');
  });

  it('#1825 a command row without a reference or canonical maps the evidence fields to null, never to a guessed value', async () => {
    h.state.pages.incoming_payments = [[{ id: 'ip-2', status: 'Paid', sales_invoice_id: 'si-1', customer: { name: 'Acme Co' } }]];
    h.state.pages.external_command_outbox = [[{
      pmo_record_id: 'ip-2', state: 'held', created_at: '2026-11-02T09:00:00.000Z', updated_at: '2026-11-02T09:01:00.000Z',
      external_record_id: null, canonical: null,
    }]];

    const rows = await listIncomingPayments();

    expect(rows[0].push_command_external_record_id).toBeNull();
    expect(rows[0].push_command_matched_payment_refs).toBeNull();
  });

  it('#1825 a malformed canonical never masquerades as read-back evidence', async () => {
    h.state.pages.incoming_payments = [[{ id: 'ip-3', status: 'Paid', sales_invoice_id: 'si-1', customer: { name: 'Acme Co' } }]];
    h.state.pages.external_command_outbox = [[{
      pmo_record_id: 'ip-3', state: 'confirmed', created_at: '2026-11-02T09:00:00.000Z', updated_at: '2026-11-02T09:01:00.000Z',
      external_record_id: 'account.payment:43', canonical: { odoo_matched_payment_refs: 'account.payment:43' },
    }]];

    const rows = await listIncomingPayments();

    expect(rows[0].push_command_matched_payment_refs).toBeNull();
  });

  it('AC-ECA-030 the invoice list leaves out a PMO copy paired to an ERP invoice, unless a caller asks for paired rows', async () => {
    h.state.pages.sales_invoices = [invoiceRows(1), invoiceRows(1)];

    await listSalesInvoices();
    await listSalesInvoices({ includePaired: true });

    expect(h.state.calls[0].is).toContainEqual(['paired_erp_invoice_id', null]);
    expect(h.state.calls[1].is).not.toContainEqual(['paired_erp_invoice_id', null]);
  });
});
