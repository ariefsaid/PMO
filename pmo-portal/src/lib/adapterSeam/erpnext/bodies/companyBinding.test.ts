/**
 * Which COMPANY an outbound money body lands in.
 *
 * ERPNext files a created document under the company STATED ON THE BODY, else under the integration
 * user's default company. The org binding names exactly one company
 * (`external_org_bindings.config.company`), and every company-scoped mirror feed scopes its reads to
 * that same company. A body that omits it therefore lands in the wrong company on any ERP that holds
 * more than one (ERPNext refuses the create with "Project ... does not belong to the Company ..." when
 * a project is set, and silently files elsewhere when it is not) — and the document can never mirror
 * back, so the PMO record never reaches its pushed state.
 *
 * Fail closed like `paymentEntry`'s account defaults: a binding that names no company refuses BEFORE
 * any ERP call, with the dedicated non-retryable `erp-company-unset` code (so the push surfaces can
 * name the remedy instead of offering a Retry that can only fail).
 *
 * ⚑ Review r8 I-1: an AMEND builds this body BEFORE the predecessor is cancelled. The body is the point
 * of no return's gate — building it after the cancel refused a replacement onto an already-cancelled
 * ERP document ("a cancelled tombstone with no replacement").
 */
import { describe, expect, it, vi } from 'vitest';
import { AdapterError, type PmoRecord } from '../../contract.ts';
import { createErpAdapter } from '../adapter.ts';
import { isCompanyScopedKind } from '../companyScope.ts';
import { DOCTYPE_BODIES } from '../doctypeBodies.ts';
import { DOCTYPE_REGISTRY, type ErpCtx, type ErpDocKind } from '../doctypeRegistry.ts';
import { budgetToBody } from './budget.ts';
import { expenseJournalToBody } from './expenseJournal.ts';
import { expensePaymentToBody } from './expensePayment.ts';
import { grToBody } from './goodsReceipt.ts';
import { manualJournalToBody } from './manualJournal.ts';
import { peToBody } from './paymentEntry.ts';
import { siToBody } from './salesInvoice.ts';
import { journalKey } from '../../ledgerJournal.ts';
import { peReceiveToBody } from './incomingPayment.ts';
import { imprestTransferToBody } from './imprestTransfer.ts';
import { mrToBody } from './materialRequest.ts';
import { piToBody } from './purchaseInvoice.ts';
import { poToBody } from './purchaseOrder.ts';
import { rfqToBody } from './rfq.ts';
import { supplierQuotationToBody } from './supplierQuotation.ts';
import { tsToBody } from './timesheet.ts';

const COMPANY = 'PMO Smoke Co';

const ITEMS = [{ item_code: 'SPIKE-ITEM-1', qty: 1, rate: 100000, schedule_date: '2026-11-20', po_item_child_name: 'i7d62dicpp' }];

const RECORD: PmoRecord = { id: 'pmo-1', items: ITEMS };

const CTX: ErpCtx = {
  refs: { supplier: 'Spike Supplier', po: 'PUR-ORD-2026-00001' },
  config: { company: COMPANY },
};

const TS_RECORD: PmoRecord = {
  id: 'ts-1',
  entries: [{ project_id: 'p-a', entry_date: '2026-11-20', hours: '2.5' }],
};
const TS_CTX: ErpCtx = {
  refs: { employee: 'HR-EMP-00001', 'project:p-a': 'PROJ-0001' },
  config: { company: COMPANY, default_activity_type: 'Execution', timesheet_day_start: '09:00:00' },
};

const RECEIPT_RECORD: PmoRecord = { id: 'ip-1', paid_amount: '1000.00', received_amount: '1000.00' };
const RECEIPT_CTX: ErpCtx = {
  refs: { customer: 'Demo Customer' },
  config: { company: COMPANY, default_receivable_account: 'Debtors - DEMO', default_cash_account: 'Cash - DEMO' },
};

const IMPREST_RECORD: PmoRecord = {
  id: '15150000-0000-0000-0000-0000000000e3', erp_doc_kind: 'imprest-transfer', company: COMPANY,
  idempotency_key: 'impt:15150000-0000-0000-0000-0000000000e3:1791367200123', from_account: 'Bank - PSC',
  to_account: 'Site Cash F - PSC', amount: '800000.00', posting_date: '2026-11-01', reference: 'REP-2611010003',
};

const SI_RECORD: PmoRecord = { id: 'si-1', items: [{ item_code: 'SPIKE-ITEM-1', qty: 1, rate: 100000 }] };
const SI_CTX: ErpCtx = { refs: { customer: 'Demo Customer' }, config: { company: COMPANY } };

const PAY_RECORD: PmoRecord = { id: 'pay-1', paid_amount: '1000.00', date: '2026-11-01' };
const PAY_CTX: ErpCtx = {
  refs: { supplier: 'Spike Supplier' },
  config: { company: COMPANY, default_cash_account: 'Cash - DEMO', default_payable_account: 'Creditors - DEMO' },
};

const BUDGET_RECORD = { id: 'ver-1', fiscal_year: '2026', line_items: [{ category: 'Labor', budgeted_amount: '50000.00' }] } as unknown as PmoRecord;
const BUDGET_CTX: ErpCtx = {
  refs: { project: 'PROJ-0001' },
  config: { company: COMPANY, category_account_map: [{ category: 'Labor', erp_account: 'Salary - PSC' }] },
};

const JOURNAL_ID = '123e4567-e89b-12d3-a456-426614174000';
const MANUAL_RECORD: PmoRecord = {
  id: JOURNAL_ID, erp_doc_kind: 'manual-journal', company: 'Some Other Co', // a record copy: the binding's company wins
  journal: {
    key: journalKey(JOURNAL_ID), date: '2026-11-10', memo: 'Accrual',
    lines: [
      { account: 'Rent - TC', debit: '100.00', credit: '0.00', label: 'rent' },
      { account: 'Accrued - TC', debit: '0.00', credit: '100.00', label: 'accrual' },
    ],
  },
};
const MANUAL_CTX: ErpCtx = { refs: {}, config: { company: COMPANY } };

// The expense postings carry a company of their OWN on the record: the body must state the BINDING's instead.
const EXPENSE_JOURNAL_RECORD: PmoRecord = {
  id: 'ej-1', erp_doc_kind: 'expense-journal', posting: 'approval', company: 'Some Other Co', posting_date: '2026-10-08',
  journal_rows: [
    { account: 'Travel - PSC', debit: '10.00', project: null, cost_center: null },
    { account: 'Payable - PSC', credit: '10.00', party: 'HR-EMP-00002' },
  ],
};
const expensePaymentRecord = (kind: 'expense-payment' | 'expense-receipt'): PmoRecord => ({
  id: 'ep-1', erp_doc_kind: kind, company: 'Some Other Co', posting_date: '2026-10-08', party: 'HR-EMP-00002',
  payment_type: kind === 'expense-payment' ? 'Pay' : 'Receive',
  paid_from: 'Cash - PSC', paid_to: 'Payable - PSC', paid_amount: '20.00', approval_journal: null,
});
const EXPENSE_CTX: ErpCtx = { refs: {}, config: { company: COMPANY } };

/** Every company-scoped body that states the BINDING's company, with the record + context it needs. */
const BODIES: ReadonlyArray<{ kind: ErpDocKind; toBody: (rec: PmoRecord, ctx: ErpCtx) => unknown; record: PmoRecord; ctx: ErpCtx }> = [
  { kind: 'purchase-request', toBody: mrToBody, record: RECORD, ctx: CTX },
  { kind: 'rfq', toBody: rfqToBody, record: RECORD, ctx: CTX },
  { kind: 'quotation', toBody: supplierQuotationToBody, record: RECORD, ctx: CTX },
  { kind: 'purchase-order', toBody: poToBody, record: RECORD, ctx: CTX },
  { kind: 'goods-receipt', toBody: grToBody, record: RECORD, ctx: CTX },
  { kind: 'purchase-invoice', toBody: piToBody, record: RECORD, ctx: CTX },
  { kind: 'timesheet', toBody: tsToBody, record: TS_RECORD, ctx: TS_CTX },
  { kind: 'incoming-payment', toBody: peReceiveToBody, record: RECEIPT_RECORD, ctx: RECEIPT_CTX },
  { kind: 'imprest-transfer', toBody: imprestTransferToBody, record: IMPREST_RECORD, ctx: { refs: {}, config: { company: COMPANY } } },
  { kind: 'sales-invoice', toBody: siToBody, record: SI_RECORD, ctx: SI_CTX },
  { kind: 'payment', toBody: peToBody, record: PAY_RECORD, ctx: PAY_CTX },
  { kind: 'budget', toBody: budgetToBody, record: BUDGET_RECORD, ctx: BUDGET_CTX },
  { kind: 'manual-journal', toBody: manualJournalToBody, record: MANUAL_RECORD, ctx: MANUAL_CTX },
  { kind: 'expense-journal', toBody: expenseJournalToBody, record: EXPENSE_JOURNAL_RECORD, ctx: EXPENSE_CTX },
  { kind: 'expense-payment', toBody: expensePaymentToBody, record: expensePaymentRecord('expense-payment'), ctx: EXPENSE_CTX },
  { kind: 'expense-receipt', toBody: expensePaymentToBody, record: expensePaymentRecord('expense-receipt'), ctx: EXPENSE_CTX },
];

const AMENDABLE = ['purchase-request', 'rfq', 'quotation', 'purchase-order', 'goods-receipt', 'purchase-invoice'] as const;

const labelOf = (b: (typeof BODIES)[number]): string => b.kind;

describe('outbound company-scoped money docs carry the binding company', () => {
  it.each(BODIES)('$kind body states the binding company verbatim', (b) => {
    expect(b.toBody(b.record, b.ctx)).toMatchObject({ company: COMPANY });
  });

  // The binding company is ERPNext's primary key for the Company record: sent EXACTLY as configured.
  it.each(BODIES)('$kind body never trims or rewrites the configured company', (b) => {
    const body = b.toBody(b.record, { ...b.ctx, config: { ...b.ctx.config, company: 'PT Contoh  Dua' } }) as Record<string, unknown>;
    expect(body.company).toBe('PT Contoh  Dua');
  });

  it.each(BODIES)('$kind refuses a binding with NO company (erp-company-unset, naming the setting)', (b) => {
    for (const config of [{}, { company: undefined }, { company: null }, { company: '' }, { company: '   ' }, { company: '\t\n' }, { company: 42 }]) {
      const { company: _dropped, ...withoutCompany } = b.ctx.config;
      try {
        b.toBody(b.record, { ...b.ctx, config: { ...withoutCompany, ...config } } as ErpCtx);
        expect.unreachable(`${labelOf(b)} must refuse a binding that names no company`);
      } catch (err) {
        expect(err).toBeInstanceOf(AdapterError);
        expect((err as AdapterError).code).toBe('erp-company-unset');
        expect((err as AdapterError).message).toMatch(/company/i);
        expect((err as AdapterError).message).toMatch(/Administration/i);
      }
    }
  });

  it.each(['purchase-request', 'rfq', 'quotation', 'purchase-order', 'goods-receipt', 'purchase-invoice'] as const)(
    'a %s create with no configured company never reaches ERPNext',
    async (kind) => {
      const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
      const adapter = createErpAdapter({
        client: { fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: 'k', apiSecret: 's', baseUrl: 'https://erp.example.test' },
        doctypeBodies: DOCTYPE_BODIES,
        ctx: { refs: { supplier: 'Spike Supplier', po: 'PUR-ORD-2026-00001' }, config: {} },
      });
      await expect(adapter.commit({
        domain: 'procurement', operation: 'create',
        record: { ...RECORD, erp_doc_kind: kind },
      })).rejects.toMatchObject({ code: 'erp-company-unset', message: expect.stringMatching(/company/i) });
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  // ⚑ I-1 (review r8): the amend's replacement body is built BEFORE the cancel, so a refusal leaves the
  // live ERP document untouched. Before this, the cancel landed first and the refusal stranded a
  // cancelled tombstone with no replacement — the HIGH-1 window `commitAmend` exists to keep closed.
  it.each(AMENDABLE)(
    'I-1 an edit of a submitted %s with no configured company refuses BEFORE the cancel — no PUT, no POST',
    async (kind) => {
      const calls: Array<{ method: string; url: string }> = [];
      const fetchImpl = async (url: string, init?: RequestInit) => {
        calls.push({ method: init?.method ?? 'GET', url });
        // the routeEdit probe: the document is submitted, so the edit routes to amend
        return new Response(JSON.stringify({ name: 'ACC-DOC-2026-00001', docstatus: 1 }), { status: 200 });
      };
      const adapter = createErpAdapter({
        client: { fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: 'k', apiSecret: 's', baseUrl: 'https://erp.example.test' },
        doctypeBodies: DOCTYPE_BODIES,
        ctx: { refs: { supplier: 'Spike Supplier', po: 'PUR-ORD-2026-00001' }, config: {} },
      });
      await expect(adapter.commit({
        domain: 'procurement', operation: 'update',
        record: { ...RECORD, erp_doc_kind: kind, externalRecordId: 'ACC-DOC-2026-00001' },
        idempotencyKey: 'idem-amend-nocompany',
      })).rejects.toMatchObject({ code: 'erp-company-unset' });
      // ONLY the docstatus read: the live ERP document was never cancelled and no replacement was POSTed.
      expect(calls.map((c) => c.method)).toEqual(['GET']);
    },
  );

  it.each(AMENDABLE)(
    'I-1 a transition amend of a %s with no configured company refuses BEFORE the cancel',
    async (kind) => {
      const calls: Array<{ method: string; url: string }> = [];
      const fetchImpl = async (url: string, init?: RequestInit) => {
        calls.push({ method: init?.method ?? 'GET', url });
        return new Response(JSON.stringify({ name: 'ACC-DOC-2026-00001', docstatus: 1 }), { status: 200 });
      };
      const adapter = createErpAdapter({
        client: { fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: 'k', apiSecret: 's', baseUrl: 'https://erp.example.test' },
        doctypeBodies: DOCTYPE_BODIES,
        ctx: { refs: { supplier: 'Spike Supplier', po: 'PUR-ORD-2026-00001' }, config: {} },
      });
      await expect(adapter.commit({
        domain: 'procurement', operation: 'transition',
        record: { ...RECORD, erp_doc_kind: kind, externalRecordId: 'ACC-DOC-2026-00001', verb: 'amend' },
        idempotencyKey: 'idem-amend-nocompany',
      })).rejects.toMatchObject({ code: 'erp-company-unset' });
      expect(calls).toEqual([]);
    },
  );

  // Review r8 M-2: the body the amend POSTs IS the body it validated before the cancel — one build, never a second
  // (a second `toBody` call could differ from the one that passed the gate).
  it.each(AMENDABLE)('a %s amend builds the replacement once and POSTs exactly that body (plus amended_from)', async (kind) => {
    const real = DOCTYPE_BODIES[kind]!;
    const toBody = vi.fn((rec: PmoRecord, ctx: ErpCtx) => ({ ...(real.toBody(rec, ctx) as Record<string, unknown>), built: 'once' }));
    const posts: Array<Record<string, unknown>> = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if ((init?.method ?? 'GET') === 'GET' && url.includes('?')) return new Response(JSON.stringify({ data: [] })); // a list read (the PI default-tax lookup): none
      if (init?.method === 'PUT' && body?.docstatus === 2) return new Response(JSON.stringify({ name: 'ACC-DOC-2026-00001', docstatus: 2 }));
      if (init?.method === 'POST') { posts.push(body); return new Response(JSON.stringify({ name: 'ACC-DOC-2026-00001-1' })); }
      if (init?.method === 'PUT') return new Response(JSON.stringify({ name: 'ACC-DOC-2026-00001-1', docstatus: 1 }));
      return new Response(JSON.stringify({ name: 'ACC-DOC-2026-00001-1', docstatus: 1, amended_from: 'ACC-DOC-2026-00001' }));
    };
    const adapter = createErpAdapter({
      client: { fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: 'k', apiSecret: 's', baseUrl: 'https://erp.example.test' },
      doctypeBodies: { ...DOCTYPE_BODIES, [kind]: { ...real, toBody } },
      ctx: { refs: { supplier: 'Spike Supplier', po: 'PUR-ORD-2026-00001' }, config: { company: COMPANY } },
    });
    await adapter.commit({
      domain: 'procurement', operation: 'transition',
      record: { ...RECORD, erp_doc_kind: kind, externalRecordId: 'ACC-DOC-2026-00001', verb: 'amend' },
      idempotencyKey: 'idem-amend-once',
    });
    expect(toBody).toHaveBeenCalledTimes(1);
    const validated = toBody.mock.results[0]!.value as Record<string, unknown>;
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ ...validated, amended_from: 'ACC-DOC-2026-00001' });
  });

  // Not only the company guard: ANY refusal the replacement body owns (here: no items) lands before the cancel.
  it.each(AMENDABLE)('I-1 a transition amend of a %s whose replacement body is invalid refuses BEFORE the cancel', async (kind) => {
    const calls: string[] = [];
    const fetchImpl = async (_url: string, init?: RequestInit) => {
      calls.push(init?.method ?? 'GET');
      return new Response(JSON.stringify({ name: 'ACC-DOC-2026-00001', docstatus: 1 }), { status: 200 });
    };
    const adapter = createErpAdapter({
      client: { fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: 'k', apiSecret: 's', baseUrl: 'https://erp.example.test' },
      doctypeBodies: DOCTYPE_BODIES,
      ctx: { refs: { supplier: 'Spike Supplier', po: 'PUR-ORD-2026-00001' }, config: { company: COMPANY } },
    });
    await expect(adapter.commit({
      domain: 'procurement', operation: 'transition',
      record: { id: 'pmo-1', items: [], erp_doc_kind: kind, externalRecordId: 'ACC-DOC-2026-00001', verb: 'amend' },
      idempotencyKey: 'idem-amend-noitems',
    })).rejects.toBeInstanceOf(AdapterError);
    expect(calls.filter((m) => m !== 'GET')).toEqual([]);
  });
});

/**
 * The ONE rule: every WRITABLE company-scoped kind is in `BODIES` above and so is proven behaviourally (states the
 * binding's company, refuses with `erp-company-unset`). The only company-scoped kind outside it is read-only. A
 * `Set`/registry test fails silently by OMISSION, so adding a company-scoped kind must force a decision here.
 */
describe('every writable company-scoped kind states the binding company', () => {
  it('no company-scoped kind is silently unclassified', () => {
    const covered = new Set<ErpDocKind>(BODIES.map((b) => b.kind));
    const unclassified = (Object.keys(DOCTYPE_REGISTRY) as ErpDocKind[])
      .filter((kind) => isCompanyScopedKind(kind) && !DOCTYPE_REGISTRY[kind].readOnly && !covered.has(kind));
    expect(unclassified).toEqual([]);
  });

  it('the only company-scoped kind outside BODIES is a read-only one, and it never builds a body', () => {
    const covered = new Set<ErpDocKind>(BODIES.map((b) => b.kind));
    const outside = (Object.keys(DOCTYPE_REGISTRY) as ErpDocKind[]).filter((kind) => isCompanyScopedKind(kind) && !covered.has(kind));
    expect(outside).toEqual(['employee']);
    expect(() => DOCTYPE_BODIES.employee!.toBody({ id: 'e' }, CTX)).toThrow();
  });

  // The record's own company never wins over the binding's (a replay or a repointed binding must not file elsewhere).
  it.each(['expense-journal', 'expense-payment', 'expense-receipt', 'imprest-transfer', 'manual-journal'] as const)(
    '%s states the binding company, not the record copy',
    (kind) => {
      const b = BODIES.find((x) => x.kind === kind)!;
      expect(b.toBody(b.record, b.ctx)).toMatchObject({ company: COMPANY });
    },
  );
});
