import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setHidePricesActive } from '@/src/lib/priceReadPath';

const h = vi.hoisted(() => {
  const result = { value: {} as { data: unknown; error: unknown }, queue: [] as Array<{ data: unknown; error: unknown }> };
  const calls = {
    from: [] as string[],
    rpc: [] as Array<[string, unknown]>,
    select: [] as unknown[],
    eq: [] as unknown[],
    in: [] as unknown[],
    is: [] as unknown[],
    gt: [] as unknown[],
    or: [] as unknown[],
    ilike: [] as unknown[],
    order: [] as unknown[],
    limit: [] as unknown[],
    range: [] as unknown[],
  };
  const next = () => (result.queue.length ? result.queue.shift()! : result.value);
  const builder: Record<string, unknown> = {};
  const chain = (name: keyof typeof calls) => (...a: unknown[]) => {
    (calls[name] as unknown[]).push(a.length === 1 ? a[0] : a);
    return builder;
  };
  for (const k of ['select', 'eq', 'in', 'is', 'gt', 'or', 'ilike', 'order', 'limit', 'range'] as const) builder[k] = chain(k);
  builder.then = (resolve: (v: unknown) => unknown) => resolve(next());
  const from = vi.fn((t: string) => { calls.from.push(t); return builder; });
  const rpc = vi.fn((n: string, a?: unknown) => { calls.rpc.push([n, a]); return Promise.resolve(next()); });
  return { from, rpc, calls, result };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));

import {
  approveCertificate, billCertificate, cancelCertificate, getCertificateView, getSubcontractPoById, listCertificates,
  listOpenBackcharges, listRateLines, listSubcontractPos, prepareCertificate, prepareCertificateAcceptance, recordBackcharge,
  returnCertificate, searchSubcontractPos, setCertificateBackcharge, setDeselection, setRate, submitCertificate,
  SUBCONTRACT_PO_SEARCH_PAGE_SIZE,
} from './subcontractCertificates';
import { AppError } from '@/src/lib/appError';

beforeEach(() => {
  setHidePricesActive(false);
  h.from.mockClear();
  h.rpc.mockClear();
  for (const v of Object.values(h.calls)) (v as unknown[]).length = 0;
  h.result.value = { data: null, error: null };
  h.result.queue = [];
});
afterEach(() => setHidePricesActive(false));

describe('subcontractCertificates DAL', () => {
  it('listSubcontractPos qualifies procurements embed with purchase_orders_procurement_id_fkey', async () => {
    h.result.value = {
      data: [
        {
          id: 'po-1',
          po_number: 'PO-001',
          work_order_id: 'wo-1',
          currency: 'USD',
          procurements: { title: 'Subcontract PO', project_id: 'prj-1', vendor_id: 'v-1' },
        },
      ],
      error: null,
    };

    const res = await listSubcontractPos();
    expect(h.calls.from).toContain('purchase_orders');
    expect(h.calls.select[0]).toBe(
      'id, po_number, work_order_id, currency, procurements!purchase_orders_procurement_id_fkey!inner(title, project_id, vendor_id, is_subcontract)'
    );
    expect(res).toEqual([
      {
        po_id: 'po-1',
        po_number: 'PO-001',
        title: 'Subcontract PO',
        project_id: 'prj-1',
        vendor_id: 'v-1',
        work_order_id: 'wo-1',
        currency: 'USD',
      },
    ]);
  });

  it('reads subcontract POs and their procurement through masked views when price hiding is active', async () => {
    setHidePricesActive(true);
    h.result.value = { data: [], error: null };

    await listSubcontractPos();

    expect(h.calls.from).toContain('purchase_orders_masked');
    expect(h.calls.select[0]).toContain('procurements:procurements_masked!purchase_orders_procurement_id_fkey!inner');
  });

  it('searchSubcontractPos sends typed text and offset to the server, keeps the same read and reports hasMore', async () => {
    const data = Array.from({ length: SUBCONTRACT_PO_SEARCH_PAGE_SIZE + 1 }, (_, i) => ({
      id: `po-${i}`, po_number: `PO-${i}`, work_order_id: null, currency: 'IDR',
      procurements: { title: `Title ${i}`, project_id: 'p1', vendor_id: 'v1', is_subcontract: true },
    }));
    h.result.queue.push({ data: [{ id: 'proc-9' }], error: null });
    h.result.queue.push({ data, error: null });

    const page = await searchSubcontractPos({ query: ' 50%_"x ', offset: 25 });

    // the title match is read first (PostgREST cannot OR an embedded column), then joined to the number match by id
    expect(h.calls.from).toEqual(['procurements', 'purchase_orders']);
    expect(h.calls.ilike).toEqual([['title', '%50\\%\\_"x%']]);
    expect(h.calls.select[1]).toBe(
      'created_at, id, po_number, work_order_id, currency, procurements!purchase_orders_procurement_id_fkey!inner(title, project_id, vendor_id, is_subcontract)'
    );
    expect(h.calls.eq).toContainEqual(['procurements.is_subcontract', true]);
    expect(h.calls.or).toEqual(['po_number.ilike."%50\\\\%\\\\_\\"x%",procurement_id.in.(proc-9)']);
    expect(h.calls.order).toEqual([['id', { ascending: true }], ['created_at', { ascending: false }], ['id', { ascending: true }]]);
    expect(h.calls.range).toEqual([[25, 25 + SUBCONTRACT_PO_SEARCH_PAGE_SIZE]]);
    expect(page.rows).toHaveLength(SUBCONTRACT_PO_SEARCH_PAGE_SIZE);
    expect(page.hasMore).toBe(true);
    expect(page.rows[0]).toEqual({
      po_id: 'po-0', po_number: 'PO-0', title: 'Title 0', project_id: 'p1', vendor_id: 'v1', work_order_id: null, currency: 'IDR',
    });
  });

  it('searchSubcontractPos adds no text filter when empty, narrows projectIds, and never reads for an empty project list', async () => {
    h.result.queue.push({ data: [], error: null });
    await searchSubcontractPos({ query: '  ', offset: 0, projectIds: ['p1', 'p2'] });
    expect(h.calls.or).toEqual([]);
    expect(h.calls.in).toEqual([['procurements.project_id', ['p1', 'p2']]]);

    const readsBefore = h.calls.from.length;
    h.result.queue.push({ data: [{ id: 'must-not-be-read' }], error: null });
    await expect(searchSubcontractPos({ query: '', offset: 0, projectIds: [] })).resolves.toEqual({ rows: [], hasMore: false });
    expect(h.calls.from.length).toBe(readsBefore);
  });

  it('searchSubcontractPos reads the masked views when prices are hidden and throws on a read error', async () => {
    setHidePricesActive(true);
    h.result.queue.push({ data: [], error: null });
    h.result.queue.push({ data: [], error: null });
    await searchSubcontractPos({ query: 'PO', offset: 0 });
    expect(h.calls.from).toEqual(['procurements_masked', 'purchase_orders_masked']);
    expect(h.calls.select[1]).toContain('procurements:procurements_masked!purchase_orders_procurement_id_fkey!inner');

    h.result.queue.push({ data: null, error: { message: 'read failed', code: '42501' } });
    await expect(searchSubcontractPos({ query: 'PO', offset: 0 })).rejects.toMatchObject({ code: '42501' });
  });

  it('getSubcontractPoById reads one bounded subcontract PO with the same select and throws on error', async () => {
    h.result.queue.push({
      data: [{
        id: 'po-9', po_number: 'PO-009', work_order_id: 'wo-1', currency: 'USD',
        procurements: { title: 'Deep page PO', project_id: 'p9', vendor_id: 'v9', is_subcontract: true },
      }],
      error: null,
    });
    await expect(getSubcontractPoById('po-9')).resolves.toEqual({
      po_id: 'po-9', po_number: 'PO-009', title: 'Deep page PO', project_id: 'p9', vendor_id: 'v9', work_order_id: 'wo-1', currency: 'USD',
    });
    expect(h.calls.select[0]).toBe(
      'id, po_number, work_order_id, currency, procurements!purchase_orders_procurement_id_fkey!inner(title, project_id, vendor_id, is_subcontract)'
    );
    expect(h.calls.eq).toContainEqual(['id', 'po-9']);
    expect(h.calls.eq).toContainEqual(['procurements.is_subcontract', true]);
    expect(h.calls.limit).toContainEqual(1);

    h.result.queue.push({ data: [], error: null });
    await expect(getSubcontractPoById('missing')).resolves.toBeNull();

    h.result.queue.push({ data: null, error: { message: 'boom', code: 'XX000' } });
    await expect(getSubcontractPoById('po-9')).rejects.toBeTruthy();
  });
});

/** #2584: the server derives every figure — the client only carries keys, statuses and reasons, and never sends org_id. */
describe('certificate lifecycle calls (#2584)', () => {
  it('listCertificates reads one bounded page newest first, filters by status when asked, and reports hasMore', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ id: `c${i}` }));
    h.result.queue.push({ data: rows, error: null });
    const page = await listCertificates({ status: 'submitted', offset: 50 });
    expect(page.rows).toHaveLength(50);
    expect(page.hasMore).toBe(true);
    expect(h.calls.eq).toContainEqual(['status', 'submitted']);
    expect(h.calls.order).toContainEqual(['period_start', { ascending: false }]);
    expect(h.calls.range).toContainEqual([50, 100]);

    h.result.queue.push({ data: [{ id: 'c1' }], error: null });
    const one = await listCertificates();
    expect(one.hasMore).toBe(false);
    expect(one.rows).toEqual([{ id: 'c1' }]);
    expect(h.calls.eq.filter((entry) => (entry as unknown[])[0] === 'status')).toHaveLength(1); // no status filter when unfiltered
  });

  it('listCertificates reads the chosen rows-per-page and its sentinel row', async () => {
    h.result.queue.push({ data: Array.from({ length: 26 }, (_, i) => ({ id: `c${i}` })), error: null });
    const page = await listCertificates({ offset: 25, pageSize: 25 });
    expect(h.calls.range).toContainEqual([25, 50]);
    expect(page.rows).toHaveLength(25);
    expect(page.hasMore).toBe(true);
  });

  it('getCertificateView asks the view RPC for the certificate', async () => {
    const view = { certificate: { id: 'c1' }, derived: { lines: [], excluded: [], unrated: [], backcharges: [], gross: 0, backcharge_total: 0, net: 0 } };
    h.result.queue.push({ data: view, error: null });
    await expect(getCertificateView('c1')).resolves.toBe(view);
    expect(h.calls.rpc).toEqual([['subcontract_certificate_view', { p_certificate: 'c1' }]]);
  });

  it('the four state changes and the preparation go through their own RPC with the id (and the reason where one exists)', async () => {
    h.result.queue.push({ data: 'c-new', error: null });
    await expect(prepareCertificate('po1', '2026-03-01')).resolves.toBe('c-new');
    expect(h.calls.rpc.at(-1)).toEqual(['prepare_subcontract_certificate', { p_po_id: 'po1', p_period_start: '2026-03-01' }]);
    for (const [fn, args] of [
      ['submit_subcontract_certificate', { p_certificate: 'c1' }],
      ['return_subcontract_certificate', { p_certificate: 'c1', p_reason: 'measured twice' }],
      ['approve_subcontract_certificate', { p_certificate: 'c1' }],
      ['cancel_subcontract_certificate', { p_certificate: 'c1', p_reason: 'duplicate' }],
    ] as const) {
      h.result.queue.push({ data: null, error: null });
      if (fn.startsWith('submit')) await submitCertificate('c1');
      else if (fn.startsWith('return')) await returnCertificate('c1', 'measured twice');
      else if (fn.startsWith('approve')) await approveCertificate('c1');
      else await cancelCertificate('c1', 'duplicate');
      expect(h.calls.rpc.at(-1)).toEqual([fn, args]);
    }
  });

  it('a SoD or rule refusal keeps its Postgres code so the screen can name it', async () => {
    h.result.queue.push({ data: null, error: { message: 'not yours', code: '42501' } });
    await expect(submitCertificate('c1')).rejects.toMatchObject({ code: '42501' });
    h.result.queue.push({ data: null, error: { message: 'cap', code: 'SC001', details: 'cap reached' } });
    await expect(submitCertificate('c1')).rejects.toSatisfy((e: AppError) => e instanceof AppError && e.details === 'cap reached');
  });

  it('bill sends the date and only then the reference when one exists; the result carries status verbatim', async () => {
    const billed = { status: 'billed', invoice_id: 'inv1', payable: 100 };
    h.result.queue.push({ data: billed, error: null });
    await expect(billCertificate({ certificateId: 'c1', invoiceDate: '2026-03-10' })).resolves.toBe(billed);
    expect(h.calls.rpc.at(-1)).toEqual(['bill_subcontract_certificate', { p_certificate: 'c1', p_invoice_date: '2026-03-10' }]);
    h.result.queue.push({ data: { status: 'refused', code: '23505', message: 'billed' }, error: null });
    await expect(billCertificate({ certificateId: 'c1', invoiceDate: '2026-03-10', referenceNumber: 'REF-1' }))
      .resolves.toMatchObject({ status: 'refused' });
    expect(h.calls.rpc.at(-1)).toEqual(['bill_subcontract_certificate', { p_certificate: 'c1', p_invoice_date: '2026-03-10', p_reference_number: 'REF-1' }]);
  });

  it('setDeselection carries the measured-day tuple and the reason only when deselecting with one', async () => {
    h.result.queue.push({ data: null, error: null });
    await setDeselection({ certificateId: 'c1', workDate: '2026-03-02', workOrderLineId: 'l1', crewId: 'cr1', deselect: true, reason: 'rain' });
    expect(h.calls.rpc.at(-1)).toEqual(['set_certificate_deselection', {
      p_certificate: 'c1', p_work_date: '2026-03-02', p_work_order_line: 'l1', p_crew: 'cr1', p_deselect: true, p_reason: 'rain',
    }]);
    h.result.queue.push({ data: null, error: null });
    await setDeselection({ certificateId: 'c1', workDate: '2026-03-02', workOrderLineId: 'l1', crewId: 'cr1', deselect: false });
    expect(h.calls.rpc.at(-1)).toEqual(['set_certificate_deselection', {
      p_certificate: 'c1', p_work_date: '2026-03-02', p_work_order_line: 'l1', p_crew: 'cr1', p_deselect: false,
    }]);
  });

  it('acceptance preparation returns its id', async () => {
    h.result.queue.push({ data: 'acc1', error: null });
    await expect(prepareCertificateAcceptance('c1')).resolves.toBe('acc1');
    expect(h.calls.rpc.at(-1)).toEqual(['prepare_certificate_acceptance', { p_certificate: 'c1' }]);
  });

  it('backcharges: record always sends the work order (null when untied) and the text only when present; include/exclude goes through its RPC', async () => {
    h.result.queue.push({ data: 'bc1', error: null });
    await expect(recordBackcharge({ vendorId: 'v1', projectId: 'p1', amount: 500, currency: 'IDR', reasonCode: 'DAM', workOrderId: 'wo1', reasonText: ' broken ' })).resolves.toBe('bc1');
    expect(h.calls.rpc.at(-1)).toEqual(['record_subcontract_backcharge', {
      p_vendor: 'v1', p_project: 'p1', p_amount: 500, p_currency: 'IDR', p_reason_code: 'DAM', p_work_order: 'wo1', p_reason_text: ' broken ',
    }]);
    h.result.queue.push({ data: 'bc2', error: null });
    await recordBackcharge({ vendorId: 'v1', projectId: 'p1', amount: 1, currency: 'IDR', reasonCode: 'OTH' });
    expect(h.calls.rpc.at(-1)).toEqual(['record_subcontract_backcharge', {
      p_vendor: 'v1', p_project: 'p1', p_amount: 1, p_currency: 'IDR', p_reason_code: 'OTH', p_work_order: null,
    }]);
    h.result.queue.push({ data: null, error: null });
    await setCertificateBackcharge('c1', 'bc1', true);
    expect(h.calls.rpc.at(-1)).toEqual(['set_certificate_backcharge', { p_certificate: 'c1', p_backcharge: 'bc1', p_include: true }]);
  });

  const scope = { vendorId: 'v1', projectId: 'p1', currency: 'IDR', workOrderId: '11111111-1111-4111-8111-111111111111' };
  const row = (id: string, created_at = '2026-01-01T00:00:00Z') => ({ id, amount: 500, created_at });

  it('listOpenBackcharges asks only for unclaimed, unarchived rows of the certificate vendor, project, currency and work order', async () => {
    h.result.queue.push({ data: [row('bc1')], error: null });
    await expect(listOpenBackcharges(scope)).resolves.toEqual([{ id: 'bc1', amount: 500 }]);
    expect(h.calls.from).toEqual(['subcontract_backcharges']);
    expect(h.calls.eq).toContainEqual(['vendor_company_id', 'v1']);
    expect(h.calls.eq).toContainEqual(['project_id', 'p1']);
    expect(h.calls.eq).toContainEqual(['currency', 'IDR']);
    expect(h.calls.is).toContainEqual(['archived_at', null]);
    expect(h.calls.is).toContainEqual(['claimed_by_certificate_id', null]);
    expect(h.calls.or).toContainEqual(`work_order_id.is.null,work_order_id.eq.${scope.workOrderId}`);
  });

  it('reaches an eligible backcharge past the old 200-row boundary, newest first', async () => {
    const full = Array.from({ length: 1000 }, (_, i) => row(String(i).padStart(4, '0')));
    const newest = row('1000', '2026-02-01T00:00:00Z');
    h.result.queue.push({ data: full, error: null }, { data: [newest], error: null });
    const rows = await listOpenBackcharges(scope);
    expect(rows).toHaveLength(1001);
    expect(rows[0]).toMatchObject({ id: '1000' });
    expect(h.calls.gt).toContainEqual(['id', '0999']);
  });

  it('refuses a work order that is not a UUID so it cannot reach the filter expression', async () => {
    await expect(listOpenBackcharges({ ...scope, workOrderId: 'x,id.neq.0' })).rejects.toThrow('Invalid work order ID');
    expect(h.from).not.toHaveBeenCalled();
  });
});

describe('the rate card (#2584 FR-SPC-001/003)', () => {
  it('listRateLines scopes by vendor only when one is asked; ordered vendor, item, newest version', async () => {
    const line = (id: string, boq_item_id: string, version: number) => ({ id, vendor_company_id: 'v1', boq_item_id, version, rate: 10 });
    h.result.queue.push({ data: [line('r1', 'b2', 1), line('r2', 'b1', 1), line('r3', 'b1', 2)], error: null });
    expect((await listRateLines('v1')).map((r) => r.id)).toEqual(['r3', 'r2', 'r1']);
    expect(h.calls.eq).toContainEqual(['vendor_company_id', 'v1']);
    expect(h.calls.limit).not.toContainEqual(500);   // every page is read, so no line is hidden past a fixed limit (#3803)
    const eqCount = h.calls.eq.length;
    h.result.queue.push({ data: [], error: null });
    await listRateLines();
    expect(h.calls.eq.length).toBe(eqCount); // no vendor filter for the all-vendors read
  });

  it('setRate sends the period; the end date only when present', async () => {
    h.result.queue.push({ data: 'r1', error: null });
    await expect(setRate({ vendorId: 'v1', boqItemId: 'b1', unit: 'm3', rate: 12.5, currency: 'IDR', effectiveFrom: '2026-03-01', effectiveTo: '2026-06-30' })).resolves.toBe('r1');
    expect(h.calls.rpc.at(-1)).toEqual(['set_subcontractor_rate', {
      p_vendor: 'v1', p_boq_item: 'b1', p_unit: 'm3', p_rate: 12.5, p_currency: 'IDR', p_effective_from: '2026-03-01', p_effective_to: '2026-06-30',
    }]);
    h.result.queue.push({ data: 'r2', error: null });
    await setRate({ vendorId: 'v1', boqItemId: 'b1', unit: 'm3', rate: 12.5, currency: 'IDR', effectiveFrom: '2026-03-01' });
    expect(h.calls.rpc.at(-1)).toEqual(['set_subcontractor_rate', {
      p_vendor: 'v1', p_boq_item: 'b1', p_unit: 'm3', p_rate: 12.5, p_currency: 'IDR', p_effective_from: '2026-03-01',
    }]);
  });
});

describe('large subcontract certificate picker scopes', () => {
  const projects = Array.from({ length: 309 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  const order = (n: number) => ({
    id: String(n).padStart(4, '0'), created_at: '2026-12-01T12:00:00.000Z',
    procurements: { project_id: projects[n % 5 * 64], is_subcontract: true },
  });
  it('keeps every project scoped and merges interleaved orders before applying the global offset', async () => {
    for (let i = 0; i < 5; i++) {
      h.result.queue.push({ data: Array.from({ length: 11 }, (_, j) => order(5 * j + i)), error: null });
    }
    const page = await searchSubcontractPos({ query: '', projectIds: projects, offset: 25 });
    const filters = h.calls.in as [string, string[]][];
    expect(filters.flatMap(([, ids]) => ids)).toEqual(projects);
    expect(filters.every(([field, ids]) => field === 'procurements.project_id' && ids.length <= 64)).toBe(true);
    expect(page.rows.map((r) => r.po_id)).toEqual(Array.from({ length: 25 }, (_, i) => order(25 + i).id));
    expect(page.hasMore).toBe(true);
  });
  it('bounds title and project filters together and removes duplicate number matches', async () => {
    setHidePricesActive(true);
    h.result.queue.push({ data: projects.slice(0, 100).map((id) => ({ id })), error: null });
    h.result.queue.push({ data: [order(0), order(2)], error: null }, { data: [order(0), order(1)], error: null });
    const page = await searchSubcontractPos({ query: 'PO', projectIds: projects.slice(0, 64), offset: 0 });
    expect(h.calls.or.every((filter) => String(filter).length < 3000)).toBe(true);
    expect(h.calls.from.every((table) => table.endsWith('_masked'))).toBe(true);
    expect(page.rows.map((row) => row.po_id)).toEqual(['0000', '0001', '0002']);
    expect(page.hasMore).toBe(false);
  });
  it('uses database instant order across pages, including microseconds and UTC offsets', async () => {
    const rows = Array.from({ length: 26 }, (_, i) => ({ ...order(i * 5), created_at: '2026-12-01T12:00:00.1+00:00' }));
    rows.push({ ...order(130), created_at: '2026-12-01T12:00:00+00:00' });
    const other = [
      { ...order(11), created_at: '2026-12-01T12:00:00.000999Z' },
      { ...order(1), created_at: '2026-12-01T19:00:00.000001+07:00' },
      { ...order(6), created_at: '2026-12-01T12:00:00.000001Z' },
    ];
    const ids: string[] = [];
    for (const offset of [0, 25]) {
      h.result.queue.push({ data: rows.slice(0, offset + 26), error: null }, { data: other, error: null });
      const page = await searchSubcontractPos({ query: '', projectIds: projects.slice(0, 65), offset });
      ids.push(...page.rows.map((r) => r.po_id));
    }
    expect(ids).toEqual([...rows.slice(0, 26), ...other, rows[26]].map((r) => r.id));
  });
  it('keeps later title-only matches in scope after 200 earlier matches with prices hidden', async () => {
    setHidePricesActive(true);
    const scope = projects.slice(0, 65);
    h.result.queue.push({ data: projects.slice(0, 200).map((id) => ({ id })), error: null },
      { data: [{ id: projects[201] }], error: null });
    for (let i = 0; i < 4; i++) h.result.queue.push({ data: [], error: null });
    h.result.queue.push({ data: [order(1)], error: null });
    const page = await searchSubcontractPos({ query: 'steel', projectIds: scope, offset: 0 });
    expect(page.rows.map((r) => r.po_id)).toEqual(['0001']);
    expect(h.calls.from.every((table) => table.endsWith('_masked'))).toBe(true);
    expect((h.calls.in as [string, string[]][]).filter(([field]) => field === 'project_id')).toEqual([
      ['project_id', scope.slice(0, 64)], ['project_id', scope.slice(64)],
    ]);
    expect(h.calls.in).toContainEqual(['procurements.project_id', scope.slice(64)]);
    expect(h.calls.or.at(-1)).toContain(projects[201]);
  });
  it('surfaces a later project read failure instead of showing incomplete options', async () => {
    h.result.queue.push({ data: [order(0)], error: null }, { data: null, error: { code: '42501', message: 'read failed' } });
    await expect(searchSubcontractPos({ query: '', projectIds: projects, offset: 0 })).rejects.toMatchObject({ code: '42501' });
  });
});
