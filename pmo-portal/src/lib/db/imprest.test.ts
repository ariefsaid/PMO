import { describe, it, expect, vi, beforeEach } from 'vitest';

/** AC-IMP-080 — the imprest DAL sends only granted columns, never org/status/amount/number, and never a silently trimmed list. */
const h = vi.hoisted(() => {
  const result = { value: {} as { data?: unknown; error: unknown; count?: number } };
  const byTable: Record<string, { data: unknown; error: unknown }> = {};
  let current = '';
  const calls = { or: [] as unknown[], ilike: [] as unknown[], from: [] as string[], rpc: [] as Array<[string, unknown]>, insert: [] as unknown[], upsert: [] as unknown[], update: [] as unknown[], in: [] as unknown[], limit: [] as unknown[], range: [] as unknown[], select: [] as unknown[], eq: [] as unknown[], order: [] as unknown[], deleted: 0 };
  const builder: Record<string, unknown> = {};
  const chain = (name?: 'insert' | 'upsert' | 'update' | 'in' | 'limit' | 'range' | 'select' | 'eq' | 'order') => (...a: unknown[]) => { if (name) calls[name].push(a.length === 1 ? a[0] : a); return builder; };
  builder.overrideTypes = chain();
  for (const k of ['select', 'eq', 'limit', 'range', 'insert'] as const) builder[k] = chain(k);
  builder.upsert = chain('upsert');
  builder.is = chain(); builder.order = chain('order' as never); builder.single = chain(); builder.maybeSingle = chain(); builder.in = chain('in' as never);
  builder.update = chain('update' as never);
  builder.delete = () => { calls.deleted++; return builder; };
  builder.or = chain('or' as never); builder.ilike = (...a: unknown[]) => { calls.ilike.push(a); return builder; }; builder.then = (resolve: (v: unknown) => unknown) => resolve(byTable[current] ?? result.value);
  const from = vi.fn((t: string) => { calls.from.push(t); current = t; return builder; });
  const rpc = vi.fn((n: string, a?: unknown) => {
    calls.rpc.push([n, a]);
    current = '';
    return n === 'imprest_float_choices' ? builder : Promise.resolve(result.value);
  });
  const invoke = vi.fn();
  return { from, rpc, calls, result, byTable, invoke };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc, functions: { invoke: h.invoke } } }));

import * as dal from './imprest';
const { LIST_LIMIT } = dal;

beforeEach(() => {
  h.from.mockClear(); h.rpc.mockClear();
  for (const k of Object.keys(h.calls) as (keyof typeof h.calls)[]) {
    if (typeof h.calls[k] === 'number') (h.calls[k] as unknown) = 0; else (h.calls[k] as unknown[]).length = 0;
  }
  h.result.value = { data: null, error: null };
  for (const k of Object.keys(h.byTable)) delete h.byTable[k];
});

describe('AC-IMP-080 one float by id', () => {
  it('AC-IMP-080 getFloat reads exactly that float, not the capped list', async () => {
    h.result.value = { data: { id: 'f1', custodian_id: 'c1' }, error: null };
    await expect(dal.getFloat('f1')).resolves.toMatchObject({ id: 'f1' });
    expect(h.calls.from).toEqual(['imprest_floats']);
    expect(h.calls.eq).toContainEqual(['id', 'f1']);
    expect(h.calls.limit).toEqual([]);
  });
});

describe('AC-IMP-080 table writes', () => {
  it('AC-IMP-080 createPlan sends only float_id and month', async () => {
    h.result.value = { data: { id: 'p1' }, error: null };
    await expect(dal.createPlan('f1', '2026-11-01')).resolves.toBe('p1');
    expect(h.calls.from).toEqual(['imprest_plans']);
    expect(Object.keys(h.calls.insert[0] as object).sort()).toEqual(['float_id', 'month']);
  });
  it('AC-IMP-080 savePlanLine sends only plan_id, budget_category, planned_amount', async () => {
    h.result.value = { data: [{ id: 'l1' }], error: null };
    await dal.savePlanLine('p1', 'Vehicle', 250000);
    expect(h.calls.upsert[0]).toEqual([{ plan_id: 'p1', budget_category: 'Vehicle', planned_amount: 250000 }, { onConflict: 'plan_id,budget_category' }]);
  });
  it('AC-IMP-080 a plan-line save or delete that lands no row is a 42501', async () => {
    h.result.value = { data: [], error: null };
    await expect(dal.savePlanLine('p1', 'Vehicle', 1)).rejects.toMatchObject({ code: '42501' });
    await expect(dal.deletePlanLine('l1')).rejects.toMatchObject({ code: '42501' });
    expect(h.calls.deleted).toBe(1);
  });
  it('AC-IMP-080 a database error surfaces as an AppError keeping its code', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(dal.createPlan('f1', '2026-11-01')).rejects.toMatchObject({ message: 'denied', code: '42501' });
  });
});

describe('AC-IMP-080 RPC writes', () => {
  it('AC-IMP-080 RPC writes send no org_id, status, amount or number', async () => {
    h.result.value = { data: 'r1', error: null };
    await dal.requestReplenishment('f1');
    await dal.requestReplenishment('f1', 'funding');
    await dal.establishFloat('p1', 'u1', 1000000);
    await dal.proposeFloatAmount('f1', 2000000);
    await dal.decideFloatChange('c1', true);
    await dal.transitionPlan('pl1', 'Submitted');
    await dal.recordCount('f1', 5000, 'ok');
    await dal.setProcurementLimit(750000);
    expect(h.calls.rpc).toEqual([
      ['request_imprest_replenishment', { p_float: 'f1', p_kind: 'replenishment' }],
      ['request_imprest_replenishment', { p_float: 'f1', p_kind: 'funding' }],
      ['establish_imprest_float', { p_project: 'p1', p_custodian: 'u1', p_amount: 1000000 }],
      ['propose_imprest_float_amount', { p_float: 'f1', p_amount: 2000000 }],
      ['decide_imprest_float_change', { p_change: 'c1', p_approve: true, p_notes: null }],
      ['transition_imprest_plan', { p_id: 'pl1', p_to: 'Submitted', p_notes: null }],
      ['record_imprest_count', { p_float: 'f1', p_counted: 5000, p_note: 'ok' }],
      ['set_imprest_procurement_limit', { p_amount: 750000 }],
    ]);
  });
  it('AC-IMP-080 a payment reference travels only with Paid', async () => {
    await dal.transitionReplenishment('r1', 'Approved', { paymentReference: 'X' });
    await dal.transitionReplenishment('r1', 'Paid', { paymentReference: 'X', notes: 'n' });
    expect(h.calls.rpc[0][1]).toEqual({ p_id: 'r1', p_to: 'Approved', p_notes: null, p_payment_reference: null });
    expect(h.calls.rpc[1][1]).toEqual({ p_id: 'r1', p_to: 'Paid', p_notes: 'n', p_payment_reference: 'X' });
  });
  it('AC-IMP-080 an RPC error throws', async () => {
    h.result.value = { data: null, error: { message: 'separation of duties', code: '42501' } };
    await expect(dal.requestReplenishment('f1')).rejects.toMatchObject({ code: '42501' });
  });
});

describe('AC-IMP-080 reads', () => {
  it('AC-IMP-080 listFloats reads a 50-row page + 1 sentinel (NFR-PAGE-002) and reports truncated', async () => {
    h.result.value = { data: Array.from({ length: 51 }, (_, i) => ({ id: String(i) })), error: null };
    const r = await dal.listFloats();
    expect(dal.FLOAT_PAGE_SIZE).toBe(50);
    expect(r.rows).toHaveLength(50);
    expect(r.truncated).toBe(true);
    expect(h.calls.range).toEqual([[0, 50]]);
    expect(String(h.calls.select[0])).toContain('profiles!imprest_floats_custodian_id_fkey');
  });
  it('FR-PAGE-004 listFloats selects named columns only, never *', async () => {
    h.result.value = { data: [], error: null };
    await dal.listFloats();
    const select = String(h.calls.select[0]);
    expect(select).not.toContain('*');
    expect(select).not.toContain('org_id');
    expect(select).toMatch(/^id, currency, float_amount, created_at, project:projects\(name\), custodian:/);
  });
  it('AC-PAGE-003 listFloats orders by (created_at, id) and page N reads the 50 rows from its offset', async () => {
    h.result.value = { data: [{ id: 'f0' }], error: null };
    await dal.listFloats();
    expect(h.calls.order).toEqual([['created_at', { ascending: false }], ['id', { ascending: false }]]);
    const r = await dal.listFloats(3);
    expect(h.calls.range).toEqual([[0, 50], [100, 150]]);
    expect(r).toEqual({ rows: [{ id: 'f0' }], truncated: false });
  });
  it('AC-PAGE-012 countFloats is a head count of active floats', async () => {
    h.result.value = { count: 201, error: null };
    await expect(dal.countFloats()).resolves.toBe(201);
    expect(h.calls.from).toEqual(['imprest_floats']);
    expect(h.calls.select).toEqual([['id', { count: 'exact', head: true }]]);
  });
  it('AC-3287 applies joined project/custodian search and selection before page and count', async () => {
    const filters = { search: 'North 50%_off', projectId: 'p1', custodianId: 'u1' };
    h.result.value = { data: [], error: null };
    await dal.listFloats(2, filters);
    expect(h.calls.or).toEqual(['project_match.not.is.null,custodian_match.not.is.null']);
    expect(h.calls.ilike).toEqual([
      ['project_match.name', '%North 50\\%\\_off%'],
      ['custodian_match.full_name', '%North 50\\%\\_off%'],
    ]);
    expect(h.calls.eq).toContainEqual(['project_id', 'p1']);
    expect(h.calls.eq).toContainEqual(['custodian_id', 'u1']);
    expect(h.calls.range).toEqual([[50, 100]]);

    h.calls.or.length = 0;
    h.result.value = { count: 3, error: null };
    await expect(dal.countFloats(filters)).resolves.toBe(3);
    expect(h.calls.or).toEqual(['project_match.not.is.null,custodian_match.not.is.null']);
    expect(h.calls.ilike.slice(-2)).toEqual([
      ['project_match.name', '%North 50\\%\\_off%'],
      ['custodian_match.full_name', '%North 50\\%\\_off%'],
    ]);
    expect(h.calls.eq).toContainEqual(['project_id', 'p1']);
    expect(h.calls.eq).toContainEqual(['custodian_id', 'u1']);
  });
  it('AC-3287 selects the related text fields used by project and custodian search', async () => {
    h.result.value = { data: [], error: null };
    await dal.listFloats(1, { search: 'Harbour' });
    expect(String(h.calls.select[0])).toContain('project_match:projects(name)');
    expect(String(h.calls.select[0])).toContain('custodian_match:profiles!imprest_floats_custodian_id_fkey(full_name)');

    h.calls.select.length = 0;
    h.result.value = { count: 0, error: null };
    await dal.countFloats({ search: 'Harbour' });
    const countColumns = (h.calls.select[0] as unknown[])[0];
    expect(String(countColumns)).toContain('project_match:projects(name)');
    expect(String(countColumns)).toContain('custodian_match:profiles!imprest_floats_custodian_id_fkey(full_name)');
  });
  it('AC-3287 reads the full filtered export by a stable id keyset and returns newest rows first', async () => {
    h.result.value = { data: [
      { id: 'f1', created_at: '2026-11-01T00:00:00Z' },
      { id: 'f2', created_at: '2026-11-03T00:00:00Z' },
    ], error: null };
    const rows = await dal.listAllFloats({ search: 'Harbour' });
    expect(rows.map((r) => r.id)).toEqual(['f2', 'f1']);
    expect(h.calls.order).toEqual([['id', { ascending: true }]]);
    expect(h.calls.limit).toEqual([1000]);
    expect(h.calls.ilike).toEqual([
      ['project_match.name', '%Harbour%'],
      ['custodian_match.full_name', '%Harbour%'],
    ]);
  });
  it('AC-IMP-080 a list at the limit is not truncated; a null result is empty', async () => {
    h.result.value = { data: Array.from({ length: 200 }, (_, i) => ({ id: String(i) })), error: null };
    expect((await dal.listReplenishments('f1')).truncated).toBe(false);
    h.result.value = { data: null, error: null };
    expect(await dal.listCounts('f1')).toEqual({ rows: [], truncated: false });
    expect(await dal.listPlanLines('p1')).toEqual([]);
  });
  it('AC-PERF-2106-1 getPositions asks for every float id in ONE RPC, in the order given', async () => {
    h.calls.rpc.length = 0;
    h.result.value = { data: [{ float_id: 'f1' }, { float_id: 'f2' }], error: null };
    await expect(dal.getPositions(['f1', 'f2'])).resolves.toHaveLength(2);
    expect(h.calls.rpc).toEqual([['get_imprest_positions', { p_float_ids: ['f1', 'f2'] }]]);
  });
  it('AC-PERF-2106-1 getPositions sends no request at all for an empty list', async () => {
    h.calls.rpc.length = 0;
    await expect(dal.getPositions([])).resolves.toEqual([]);
    expect(h.calls.rpc).toEqual([]);
  });
  it('AC-PERF-2106-1 getPositions surfaces a read error instead of an empty position set', async () => {
    h.result.value = { data: null, error: { message: 'nope', code: '42501' } };
    await expect(dal.getPositions(['f1'])).rejects.toMatchObject({ code: '42501' });
  });
  it('AC-IMP-080 position, usage and choices call their read RPCs', async () => {
    h.result.value = { data: [{ float_id: 'f1' }], error: null };
    expect(await dal.getPosition('f1')).toEqual({ float_id: 'f1' });
    await dal.getPlanUsage('f1', '2026-11-01');
    await dal.floatChoices('p1', 'Vehicle');
    await dal.floatChoices('p1', null);
    expect(h.calls.rpc).toEqual([
      ['get_imprest_position', { p_float: 'f1' }],
      ['get_imprest_plan_usage', { p_float: 'f1', p_month: '2026-11-01' }],
      ['imprest_float_choices', { p_project: 'p1', p_category: 'Vehicle' }],
      ['imprest_float_choices', { p_project: 'p1', p_category: undefined }],
    ]);
    h.result.value = { data: [], error: null };
    expect(await dal.getPosition('f1')).toBeNull();
  });
  it('searches a stable 25-row window plus one on the existing claimant choice RPC', async () => {
    h.result.value = { data: Array.from({ length: 26 }, (_, i) => ({ float_id: `f${i}` })), error: null };
    expect(await dal.floatChoices('p1', 'Vehicle', { query: ' 50%_ ', offset: 25 })).toHaveLength(26);
    expect(h.calls.rpc).toEqual([['imprest_float_choices', { p_project: 'p1', p_category: 'Vehicle' }]]);
    expect(h.calls.or).toEqual(['project_name.ilike."%50\\\\%\\\\_%",custodian_name.ilike."%50\\\\%\\\\_%"']);
    expect(h.calls.order).toEqual(['custodian_name', 'float_id']);
    expect(h.calls.range).toEqual([[25, 50]]);
    expect(h.calls.from).toEqual([]);
  });

  it('resolves the saved id in the same project and category through a one-row read', async () => {
    h.result.value = { data: [{ float_id: 'f1', currency: 'USD' }], error: null };
    expect(await dal.floatChoices('p1', null, { floatId: 'f1' })).toEqual([{ float_id: 'f1', currency: 'USD' }]);
    expect(h.calls.eq).toEqual([['float_id', 'f1']]);
    expect(h.calls.limit).toEqual([1]);
    expect(h.calls.or).toEqual([]);
    expect(h.calls.from).toEqual([]);
  });

  it('#1635 floatChoices returns the RPC row with the float currency and project name, no second read', async () => {
    h.calls.from.length = 0;
    const rows = [{ float_id: 'f1', custodian_name: 'Cass', remaining: 5, currency: 'USD', project_name: 'Harbour' }];
    h.result.value = { data: rows, error: null };
    expect(await dal.floatChoices('p1', null)).toEqual(rows);
    expect(h.calls.from).not.toContain('imprest_floats');
  });
});

describe('AC-IMP-084 form reads and the claim-to-float link', () => {
  it('AC-IMP-084 listFloatClaims reads every claim of the float', async () => {
    h.result.value = { data: Array.from({ length: 201 }, (_, i) => ({ id: String(i) })), error: null };
    const r = await dal.listFloatClaims('f1');
    expect(r.rows).toHaveLength(201);
    expect(r.truncated).toBe(false);
    expect(h.calls.from).toEqual(['expense_claims']);
    expect(h.calls.eq).toContainEqual(['imprest_float_id', 'f1']);
    expect(h.calls.range).toEqual([[0, 999]]);
  });
  it('AC-IMP-084 setClaimFloat writes only imprest_float_id and a no-row result is a 42501', async () => {
    h.result.value = { data: [{ id: 'c1' }], error: null };
    await dal.setClaimFloat('c1', 'f1');
    expect(h.calls.from).toEqual(['expense_claims']);
    expect(h.calls.update[0]).toEqual({ imprest_float_id: 'f1' });
    h.result.value = { data: [], error: null };
    await expect(dal.setClaimFloat('c1', 'f1')).rejects.toMatchObject({ code: '42501' });
  });
  it('AC-IMP-084 getProcurementLimit reads the org row as a number and is null when none is set', async () => {
    h.result.value = { data: { procurement_limit: '750000.00' }, error: null };
    expect(await dal.getProcurementLimit()).toBe(750000);
    expect(h.calls.from).toEqual(['org_imprest_settings']);
    h.result.value = { data: null, error: null };
    expect(await dal.getProcurementLimit()).toBeNull();
  });
});

describe('FR-IMP-073 awaiting reads', () => {
  it('FR-IMP-073 listAwaitingImprest reads Submitted plans and Requested/Approved replenishments, each page by page', async () => {
    h.result.value = { data: [{ id: 'x' }], error: null };
    const out = await dal.listAwaitingImprest();
    expect(h.calls.from).toEqual(['imprest_plans', 'imprest_replenishments']);
    expect(h.calls.eq).toContainEqual(['status', 'Submitted']);
    expect(h.calls.in).toContainEqual(['status', ['Requested', 'Approved']]);
    expect(out.plans).toEqual([{ id: 'x' }]);
    expect(out.replenishments).toEqual([{ id: 'x' }]);
    expect(h.calls.range).toEqual([[0, 999], [0, 999]]);
  });
  it('FR-IMP-073 a failed awaiting read throws rather than returning an empty inbox', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(dal.listAwaitingImprest()).rejects.toMatchObject({ code: '42501' });
  });
});

describe('FR-IMP-002 float amount changes', () => {
  it('FR-IMP-002 listFloatChanges reads every change of the float', async () => {
    h.result.value = { data: Array.from({ length: 201 }, (_, i) => ({ id: String(i) })), error: null };
    const r = await dal.listFloatChanges('f1');
    expect(r.rows).toHaveLength(201);
    expect(r.truncated).toBe(false);
    expect(h.calls.from).toEqual(['imprest_float_changes']);
    expect(h.calls.eq).toContainEqual(['float_id', 'f1']);
  });
});

describe('NFR-IMP-008 posting states', () => {
  it('AC-IMP-072 listPostingStates reads both mirrors for the float and keeps only movements not yet posted', async () => {
    h.byTable.imprest_posting_erp_mirror = { data: [
      { replenishment_id: 'r1', push_state: 'failed', erp_cancelled_at: null },
      { replenishment_id: 'r2', push_state: 'held', erp_cancelled_at: null },
      { replenishment_id: 'r3', push_state: 'pushed', erp_cancelled_at: '2026-11-02T00:00:00Z' },
      { replenishment_id: 'r4', push_state: 'pushed', erp_cancelled_at: null }], error: null };
    h.byTable.expense_posting_erp_mirror = { data: [
      { claim_id: 'c1', return_id: null, push_state: 'pending', erp_cancelled_at: null }], error: null };
    const out = await dal.listPostingStates('f1');
    expect(h.calls.from).toEqual(['imprest_posting_erp_mirror', 'expense_posting_erp_mirror']);
    expect(h.calls.eq).toContainEqual(['imprest_replenishments.float_id', 'f1']);
    expect(h.calls.eq).toContainEqual(['expense_claims.imprest_float_id', 'f1']);
    expect(h.calls.limit).toEqual([LIST_LIMIT + 1, LIST_LIMIT + 1]);
    expect(out.rows).toEqual([
      { movementId: 'r1', kind: 'replenishment', state: 'failed' },
      { movementId: 'r2', kind: 'replenishment', state: 'uncertain' },
      { movementId: 'r3', kind: 'replenishment', state: 'uncertain' },
      { movementId: 'c1', kind: 'record', state: 'pending' }]);
    expect(out.truncated).toBe(false);
  });
  it('AC-IMP-072 a failed posting read throws rather than showing nothing', async () => {
    h.byTable.imprest_posting_erp_mirror = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(dal.listPostingStates('f1')).rejects.toMatchObject({ code: '42501' });
  });
  it('AC-IMP-072 two not-done mirror rows for one claim fold to the WORST state — a failed journal is never masked', async () => {
    // failed row FIRST: a naive last-row-wins would show the later pending row and hide the failure.
    h.byTable.imprest_posting_erp_mirror = { data: [], error: null };
    h.byTable.expense_posting_erp_mirror = { data: [
      { claim_id: 'c1', push_state: 'failed', erp_cancelled_at: null },
      { claim_id: 'c1', push_state: 'pending', erp_cancelled_at: null }], error: null };
    const out = await dal.listPostingStates('f1');
    expect(out.rows).toEqual([{ movementId: 'c1', kind: 'record', state: 'failed' }]);
    // both reads are deterministically ordered (created_at, then the row id as tiebreaker)
    expect(h.calls.order).toEqual(['created_at', 'id', 'created_at', 'id']);
    // uncertain beats pending too (held reads as uncertain)
    h.byTable.expense_posting_erp_mirror = { data: [
      { claim_id: 'c2', push_state: 'held', erp_cancelled_at: null },
      { claim_id: 'c2', push_state: 'pending', erp_cancelled_at: null }], error: null };
    expect((await dal.listPostingStates('f1')).rows).toEqual([{ movementId: 'c2', kind: 'record', state: 'uncertain' }]);
  });
  it('NFR-IMP-008 truncated covers the combined list: a bound hit or a combined fold past the cap; folding below the cap is not truncated', async () => {
    h.byTable.imprest_posting_erp_mirror = { data: Array.from({ length: LIST_LIMIT }, (_, i) => ({ replenishment_id: `r${i}`, push_state: 'pending', erp_cancelled_at: null })), error: null };
    h.byTable.expense_posting_erp_mirror = { data: Array.from({ length: 50 }, (_, i) => ({ claim_id: `c${i}`, push_state: 'pending', erp_cancelled_at: null })), error: null };
    let out = await dal.listPostingStates('f1');
    expect(out.rows).toHaveLength(LIST_LIMIT); // neither query hit its bound, but the combined slice dropped 50 movements
    expect(out.truncated).toBe(true);
    h.byTable.imprest_posting_erp_mirror = { data: Array.from({ length: 150 }, (_, i) => ({ replenishment_id: `r${i % 100}`, push_state: 'pending', erp_cancelled_at: null })), error: null };
    h.byTable.expense_posting_erp_mirror = { data: [], error: null };
    out = await dal.listPostingStates('f1');
    expect(out.rows).toHaveLength(100); // duplicates folded: 150 rows, 100 movements
    expect(out.truncated).toBe(false);
    h.byTable.imprest_posting_erp_mirror = { data: Array.from({ length: LIST_LIMIT + 1 }, (_, i) => ({ replenishment_id: `r${i}`, push_state: 'pending', erp_cancelled_at: null })), error: null };
    out = await dal.listPostingStates('f1');
    expect(out.truncated).toBe(true);
    expect(out.rows).toHaveLength(LIST_LIMIT);
  });
});

describe('S6 cash account bind', () => {
  it('imprest-cash-account setCashAccount calls the edge function with the float and account', async () => {
    h.invoke.mockResolvedValue({ data: { ok: true }, error: null });
    await dal.setCashAccount('f1', 'Site Cash - X');
    expect(h.invoke).toHaveBeenCalledWith('imprest-cash-account', { body: { floatId: 'f1', account: 'Site Cash - X' } });
  });
  it('imprest-cash-account a refusal keeps the server code and message', async () => {
    const body = JSON.stringify({ error: 'imprest-cash-account-taken', message: 'That account is already used by another float of this organization' });
    h.invoke.mockResolvedValue({ data: null, error: { context: new Response(body, { status: 409 }) } });
    await expect(dal.setCashAccount('f1', 'A')).rejects.toMatchObject({ code: 'imprest-cash-account-taken', message: expect.stringContaining('already used') });
  });
});

it('AC-RSN-004 replenishment reads include the visible rejecting profile', async () => {
  h.result.value = { data: [{ id: 'r1', rejected_by: 'u1', rejected_at: '2026-01-01', decided_notes: 'reason', rejecter: { full_name: 'Approver' } }], error: null };
  const result = await dal.listReplenishments('f1');
  expect(result.rows[0]).toMatchObject({ rejected_by: 'u1', rejected_at: '2026-01-01', decided_notes: 'reason', rejecter: { full_name: 'Approver' } });
  expect(h.calls.select[0]).toContain('imprest_replenishments_rejected_by_fkey');
});

it('AC-RSN-004 maps missing legacy replenishment decision fields to null', async () => {
  h.result.value = { data: [{ id: 'legacy' }], error: null };
  expect((await dal.listReplenishments('f1')).rows[0]).toMatchObject({ decided_notes: null, rejected_by: null, rejected_at: null });
});

it('AC-RSN-004 replenishment rejection forwards its reason', async () => {
  await dal.transitionReplenishment('r1', 'Rejected', { notes: 'correct the total' });
  expect(h.calls.rpc).toContainEqual(['transition_imprest_replenishment', { p_id: 'r1', p_to: 'Rejected', p_notes: 'correct the total', p_payment_reference: null }]);
});
