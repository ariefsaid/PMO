import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppError } from '@/src/lib/appError';

/**
 * Material requests DAL + repository (#2524, migrations 1000/1001). The database decides every rule (order, SoD,
 * stand-in window, over-plan reason, cut-off); this module carries requests, never sends org_id, keeps each refusal's
 * Postgres code, and owns the two pure helpers the screen needs: the per-line plan status (AC-MRQ-001 unit half)
 * and the "waiting for me" ordering (AC-MRQ-013 unit half).
 */
const h = vi.hoisted(() => {
  const result = { value: {} as { data?: unknown; error: unknown; count?: number } };
  const calls = {
    from: [] as string[], rpc: [] as Array<[string, unknown]>, select: [] as unknown[], eq: [] as unknown[], in: [] as unknown[],
    gte: [] as unknown[], lte: [] as unknown[], order: [] as unknown[], lt: [] as unknown[], gt: [] as unknown[], or: [] as unknown[], ilike: [] as unknown[], limit: [] as unknown[], range: [] as unknown[],
  };
  const builder: Record<string, unknown> = {};
  const chain = (name: keyof typeof calls) => (...a: unknown[]) => { (calls[name] as unknown[]).push(a.length === 1 ? a[0] : a); return builder; };
  for (const k of ['select', 'eq', 'in', 'gte', 'lte', 'order', 'lt', 'gt', 'or', 'ilike', 'limit', 'range'] as const) builder[k] = chain(k);
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result.value);
  const from = vi.fn((t: string) => { calls.from.push(t); return builder; });
  const rpc = vi.fn((n: string, a?: unknown) => { calls.rpc.push([n, a]); return Promise.resolve(result.value); });
  return { from, rpc, calls, result };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));

import * as dal from './materialRequests';
import { materialRequestRepository } from '@/src/lib/repositories/materialRequests';

beforeEach(() => {
  h.from.mockClear(); h.rpc.mockClear();
  for (const v of Object.values(h.calls)) (v as unknown[]).length = 0;
  h.result.value = { data: null, error: null };
});

describe('FR-WOS-015 the section\'s allocation is a second plan check (unit half)', () => {
  it('a line within the work order\'s plan but over its section\'s allocation is over plan', () => {
    expect(dal.linePlanStatus({ planQty: 100, priorQty: 70, quantity: 25, sectionPlanQty: 60, sectionPriorQty: 40 })).toEqual({ newTotal: 95, overPlan: true });
  });
  it('a section with no allocation (null) is checked against the work order only', () => {
    expect(dal.linePlanStatus({ planQty: 100, priorQty: 70, quantity: 25, sectionPlanQty: null, sectionPriorQty: 0 })).toEqual({ newTotal: 95, overPlan: false });
  });
  it('the work-order check applies on its own, whatever the section allows', () => {
    expect(dal.linePlanStatus({ planQty: 100, priorQty: 90, quantity: 20, sectionPlanQty: 60, sectionPriorQty: 10 })).toEqual({ newTotal: 110, overPlan: true });
  });
  it('the draft form asks for a reason on a section-only overrun', () => {
    expect(dal.draftLineErrors([{ itemId: 'i', quantity: 25, overPlanReason: null, planQty: 100, priorQty: 70, sectionPlanQty: 60, sectionPriorQty: 40 }])).toEqual({ 0: 'reasonRequired' });
  });
  it('the database refusals for a section have stable keys', () => {
    expect(dal.materialRequestRefusal({ message: 'MRQ_SECTION_LOCKED: x' })).toBe('sectionLocked');
    expect(dal.materialRequestRefusal({ message: 'MRQ_SECTION: x' })).toBe('section');
  });
});

describe('AC-MRQ-001 line plan status (unit half)', () => {
  it('AC-MRQ-001 a line within plan needs no reason', () => {
    expect(dal.linePlanStatus({ planQty: 100, priorQty: 50, quantity: 50 })).toEqual({ newTotal: 100, overPlan: false });
  });
  it('AC-MRQ-001 a line whose new total exceeds plan is over plan', () => {
    expect(dal.linePlanStatus({ planQty: 100, priorQty: 50, quantity: 60 })).toEqual({ newTotal: 110, overPlan: true });
  });
  it('AC-MRQ-001 decimal quantities do not drift (exact to 3 places)', () => {
    expect(dal.linePlanStatus({ planQty: 0.3, priorQty: 0.1, quantity: 0.2 })).toEqual({ newTotal: 0.3, overPlan: false });
  });
  it('AC-MRQ-001 the form flags an over-plan line with a blank reason, and only that line', () => {
    const errors = dal.draftLineErrors([
      { itemId: 'i1', quantity: 60, overPlanReason: '  ', planQty: 100, priorQty: 50 },
      { itemId: 'i2', quantity: 10, overPlanReason: '', planQty: 100, priorQty: 0 },
      { itemId: 'i3', quantity: 0, overPlanReason: '', planQty: 100, priorQty: 0 },
      { itemId: 'i4', quantity: 5, overPlanReason: 'x'.repeat(501), planQty: 0, priorQty: 0 },
    ]);
    expect(errors).toEqual({ 0: 'reasonRequired', 2: 'quantityRequired', 3: 'reasonTooLong' });
  });
  it('AC-MRQ-001 with the reason filled the over-plan line is accepted', () => {
    expect(dal.draftLineErrors([{ itemId: 'i1', quantity: 60, overPlanReason: 'second pour', planQty: 100, priorQty: 50 }])).toEqual({});
  });
});

describe('AC-MRQ-013 waiting for me (unit half)', () => {
  it('AC-MRQ-013 maps the queue and orders it oldest first, keeping who a stand-in acts for', async () => {
    h.result.value = {
      data: [
        { request_id: 'r2', step_position: 2, role: 'Project Manager', job_role: 'construction_manager', label: 'Billable change', acting_for: 'pm1', submitted_at: '2026-11-19T03:00:00Z' },
        { request_id: 'r1', step_position: 1, role: 'Engineer', job_role: null, label: 'Plan check', acting_for: null, submitted_at: '2026-11-18T03:00:00Z' },
      ],
      error: null,
    };
    await expect(materialRequestRepository.waitingForMe()).resolves.toEqual([
      { requestId: 'r1', stepPosition: 1, role: 'Engineer', jobRole: null, label: 'Plan check', actingFor: null, submittedAt: '2026-11-18T03:00:00Z' },
      { requestId: 'r2', stepPosition: 2, role: 'Project Manager', jobRole: 'construction_manager', label: 'Billable change', actingFor: 'pm1', submittedAt: '2026-11-19T03:00:00Z' },
    ]);
    expect(h.calls.rpc).toEqual([['mrq_waiting_for_me', undefined]]);
  });
});

describe('PERF-3182 the approvals inbox headers', () => {
  const header = (id: string) => ({ id, number: `MR-${id}`, work_order_id: 'w1', project_id: 'p1', status: 'pending', needed_by: '2026-12-01', created_at: '2026-11-01T00:00:00Z', work_order: { wo_number: 'WO-1', title: 'Slab' } });
  it('starts every chunk of ids together instead of one read after another', () => {
    const ids = Array.from({ length: 250 }, (_, i) => `id-${i}`);
    void dal.listMaterialRequestHeaders(ids);
    // nothing has been awaited yet: a sequential loop would have asked for the first chunk only
    expect((h.calls.in as unknown[]).length).toBe(3);
  });
  it('returns the rows of every chunk, in the order of the ids asked for', async () => {
    h.result.value = { data: [header('a')], error: null };
    const rows = await dal.listMaterialRequestHeaders(Array.from({ length: 150 }, (_, i) => `id-${i}`));
    expect(rows.map((r) => r.id)).toEqual(['a', 'a']);
  });
  it('#3568 carries the approval steps in the same request, so the queue can name the next one', async () => {
    h.result.value = { data: [{ ...header('a'), steps: [{ round: 1, position: 2, role: 'Finance', job_role: 'finance_manager', label: 'Billable change', status: 'waiting' }] }], error: null };
    const [row] = await dal.listMaterialRequestHeaders(['a']);
    expect(row.steps).toEqual([{ round: 1, position: 2, role: 'Finance', jobRole: 'finance_manager', label: 'Billable change', status: 'waiting' }]);
    expect(String((h.calls.select as unknown[]).at(-1))).toContain('steps:material_request_steps!material_request_steps_request_id_fkey(round, position, role, job_role, label, status)');
  });
  it('fails when any chunk fails, never returning a partial list', async () => {
    h.result.value = { data: null, error: { message: 'boom', code: '500' } };
    await expect(dal.listMaterialRequestHeaders(Array.from({ length: 150 }, (_, i) => `id-${i}`))).rejects.toBeTruthy();
  });
});

describe('material request writes', () => {
  it('FR-MRQ-001 saveDraft sends the header and lines and a client request id — never org_id', async () => {
    h.result.value = { data: 'mr1', error: null };
    await expect(dal.saveMaterialRequestDraft(null, {
      workOrderId: 'wo1', neededBy: '2026-11-25', toWarehouseId: null, note: 'gate 2',
    }, [{ itemId: 'i1', quantity: 12, overPlanReason: null }], 'c1')).resolves.toBe('mr1');
    expect(h.calls.rpc).toEqual([['mrq_save_draft', {
      p_request_id: null,
      p_header: { work_order_id: 'wo1', needed_by: '2026-11-25', to_warehouse_id: null, note: 'gate 2' },
      p_lines: [{ item_id: 'i1', quantity: 12, over_plan_reason: null }],
      p_client_request_id: 'c1',
    }]]);
  });
  it('FR-MRQ-004 submit carries its own client request id', async () => {
    await dal.submitMaterialRequest('mr1', 'c2');
    expect(h.calls.rpc).toEqual([['mrq_submit', { p_request_id: 'mr1', p_client_request_id: 'c2' }]]);
  });
  it('FR-MRQ-008 decideStep names the step it acts on, the decision, reason and source warehouse', async () => {
    await dal.decideMaterialRequestStep('mr1', 3, 'approve', { sourceWarehouseId: 'wh1' });
    await dal.decideMaterialRequestStep('mr1', 2, 'return', { reason: 'split it' });
    expect(h.calls.rpc).toEqual([
      ['mrq_decide_step', { p_request_id: 'mr1', p_step_position: 3, p_decision: 'approve', p_reason: null, p_source_warehouse_id: 'wh1' }],
      ['mrq_decide_step', { p_request_id: 'mr1', p_step_position: 2, p_decision: 'return', p_reason: 'split it', p_source_warehouse_id: null }],
    ]);
  });
  it('AC-MRQ-003 a database refusal keeps its code so the screen can explain it', async () => {
    h.result.value = { data: null, error: { message: 'MRQ_SOD_AUTHOR: you cannot decide a request you raised', code: '42501' } };
    const err = await materialRequestRepository.decideStep('mr1', 1, 'approve').catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('42501');
    expect(dal.materialRequestRefusal(err)).toBe('sodAuthor');
  });
  it('FR-MRQ-005/009/014 configuration calls map their arguments', async () => {
    await dal.setApprovalChain([{ role: 'Engineer', jobRole: null, label: 'Plan check', onlyOverPlan: true }]);
    await dal.setMaterialRequestCutoff('12:00');
    h.result.value = { data: 's1', error: null };
    await dal.setStandIn({ delegatorId: 'u1', standInId: 'u2', startsOn: '2026-11-20', endsOn: '2026-11-27' });
    expect(h.calls.rpc).toEqual([
      ['mrq_set_chain', { p_steps: [{ role: 'Engineer', label: 'Plan check', only_over_plan: true }] }],
      ['mrq_set_cutoff', { p_cutoff: '12:00' }],
      ['mrq_set_stand_in', { p_delegator_id: 'u1', p_stand_in_id: 'u2', p_starts_on: '2026-11-20', p_ends_on: '2026-11-27' }],
    ]);
  });
});

describe('roles-that-decide FR-RTD-004 a step naming a built-in role', () => {
  it('AC-RTD-014 sends the built-in role key for a job-role step and the access level for a plain step', async () => {
    await dal.setApprovalChain([
      { role: 'Engineer', jobRole: 'material_coordinator', label: 'Stock check', onlyOverPlan: false },
      { role: 'Finance', jobRole: null, label: 'Cost check', onlyOverPlan: true },
    ]);
    expect(h.calls.rpc).toEqual([['mrq_set_chain', { p_steps: [
      { job_role: 'material_coordinator', label: 'Stock check', only_over_plan: false },
      { role: 'Finance', label: 'Cost check', only_over_plan: true },
    ] }]]);
  });
  it('AC-RTD-016 the job-role refusals map to their own keys', () => {
    expect(dal.materialRequestRefusal({ message: 'MRQ_NOT_JOB_ROLE: this step is for a job role you do not hold' })).toBe('notJobRole');
    expect(dal.materialRequestRefusal({ message: 'MRQ_JOB_ROLE_OFF: turn on built-in roles' })).toBe('jobRoleOff');
    expect(dal.materialRequestRefusal({ message: 'MRQ_JOB_ROLE_UNKNOWN: step 1' })).toBe('jobRoleUnknown');
  });
});

describe('FR-MRQ-019 list', () => {
  it('FR-MRQ-019 filters by work order, status and needed-by range in a stable, bounded order', async () => {
    h.result.value = { data: [], error: null };
    await dal.listMaterialRequests({ workOrderId: 'wo1', statuses: ['pending', 'approved'], neededFrom: '2026-11-20', neededTo: '2026-11-30' });
    expect(h.calls.from).toEqual(['material_requests']);
    expect(h.calls.eq).toEqual([['work_order_id', 'wo1']]);
    expect(h.calls.in).toEqual([['status', ['pending', 'approved']]]);
    expect(h.calls.gte).toEqual([['needed_by', '2026-11-20']]);
    expect(h.calls.lte).toEqual([['needed_by', '2026-11-30']]);
    expect(h.calls.order).toEqual([['created_at', { ascending: false }], ['id', { ascending: false }]]);
    expect(h.calls.limit).toEqual([51]);
  });
  it('AC-1128-002 the list read carries each request\'s work order number and title, so a row needs no read of its own', async () => {
    h.result.value = { data: [{ id: 'r1', created_at: '2026-11-01T00:00:00Z', work_order: { wo_number: 'WO-7', title: 'Slab' } }, { id: 'r2', created_at: '2026-11-01T00:00:00Z', work_order: null }], error: null };
    const page = await dal.listMaterialRequests({});
    expect(h.calls.from).toEqual(['material_requests']);
    expect(String(h.calls.select[0])).toContain('work_order:work_orders(wo_number, title)');
    expect(page.rows.map((r) => r.workOrder)).toEqual([{ wo_number: 'WO-7', title: 'Slab' }, null]);
  });
  it('FR-MRQ-019 a full page reports a cursor for the next one', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ id: `r${i}`, created_at: `2026-11-${String(30 - (i % 28)).padStart(2, '0')}T00:00:00Z` }));
    h.result.value = { data: rows, error: null };
    const page = await dal.listMaterialRequests({});
    expect(page.rows).toHaveLength(50);
    expect(page.nextCursor).toEqual({ createdAt: rows[49].created_at, id: 'r49' });
  });
  it('AC-3287 searches request number and joined work-order text before numbered page and count', async () => {
    h.result.value = { data: [], error: null };
    await dal.listMaterialRequestPage({ search: 'pump 50%_off' }, 3);
    const select = String(h.calls.select[0]);
    expect(select).toContain('wo_number_match:work_orders(wo_number)');
    expect(select).toContain('wo_title_match:work_orders(title)');
    expect(h.calls.ilike).toEqual([
      ['wo_number_match.wo_number', '%pump 50\\%\\_off%'],
      ['wo_title_match.title', '%pump 50\\%\\_off%'],
    ]);
    expect(h.calls.or).toEqual(['number.ilike."%pump 50\\\\%\\\\_off%",wo_number_match.not.is.null,wo_title_match.not.is.null']);
    expect(h.calls.range).toEqual([[100, 150]]);

    h.calls.from.length = 0;
    h.calls.select.length = 0;
    h.calls.ilike.length = 0;
    h.calls.or.length = 0;
    h.result.value = { count: 9, error: null };
    await expect(dal.countMaterialRequests({ search: 'pump 50%_off' })).resolves.toBe(9);
    const countSelect = h.calls.select.at(-1) as [string, { count: string; head: boolean }];
    expect(countSelect[0]).toContain('wo_number_match:work_orders(wo_number)');
    expect(countSelect[0]).toContain('wo_title_match:work_orders(title)');
    expect(countSelect[1]).toEqual({ count: 'exact', head: true });
    expect(h.calls.ilike).toEqual([
      ['wo_number_match.wo_number', '%pump 50\\%\\_off%'],
      ['wo_title_match.title', '%pump 50\\%\\_off%'],
    ]);
    expect(h.calls.or).toEqual(['number.ilike."%pump 50\\\\%\\\\_off%",wo_number_match.not.is.null,wo_title_match.not.is.null']);
  });
  it('AC-3287 reads every filtered request for export with a stable id keyset', async () => {
    h.result.value = { data: [
      { id: 'r1', number: 'MR-1', work_order_id: 'wo1', project_id: 'p1', needed_by: '2026-11-25', status: 'draft', created_at: '2026-11-01T00:00:00Z', work_order: { wo_number: 'WO-1', title: 'Old' } },
      { id: 'r2', number: 'MR-2', work_order_id: 'wo2', project_id: 'p2', needed_by: '2026-11-26', status: 'draft', created_at: '2026-11-03T00:00:00Z', work_order: { wo_number: 'WO-2', title: 'New' } },
    ], error: null };
    const rows = await dal.listAllMaterialRequests({ search: 'pump' });
    expect(rows.map((r) => r.id)).toEqual(['r2', 'r1']);
    expect(rows[0]).toMatchObject({ createdAt: '2026-11-03T00:00:00Z', workOrder: { wo_number: 'WO-2', title: 'New' } });
    expect(h.calls.order).toEqual([['id', { ascending: true }]]);
    expect(h.calls.limit).toEqual([1000]);
    expect(h.calls.ilike).toHaveLength(2);
  });
});

describe('material request detail read', () => {
  it('FR-MRQ-008 one request returns its lines, every step of every round and its history, newest numbers as numbers', async () => {
    const head = { id: 'mr1', number: 'MR-1', work_order_id: 'wo1', project_id: 'p1', to_warehouse_id: null, needed_by: '2026-11-25', note: null, status: 'pending', round: 2, created_by: 'u1', created_at: '2026-11-18T00:00:00Z', submitted_at: null, transfer_document_id: null, transfer_cancelled: false };
    h.result.value = { data: [{ ...head,
      lines: [{ id: 'l1', line_no: '1', item_id: 'i1', quantity: '12.5', plan_qty: null, plan_source: null, prior_qty: '3', over_plan_reason: null }],
      steps: [{ id: 's1', round: 2, position: 1, role: 'Engineer', job_role: 'storekeeper', label: 'Plan check', status: 'open', decided_by: null, acted_for: null, decided_at: null, reason: null }],
      events: [{ id: 'e1', action: 'returned', from_status: 'pending', to_status: 'draft', step_position: 1, actor_id: 'u2', acted_for: 'u3', reason: 'split it', created_at: '2026-11-19T00:00:00Z' }],
    }], error: null };
    const d = await dal.getMaterialRequest('mr1');
    // one read: the lines, steps and history are embedded in the request row
    expect(h.calls.from).toEqual(['material_requests']);
    expect(d?.round).toBe(2);
    expect(d?.lines).toEqual([{ id: 'l1', lineNo: 1, itemId: 'i1', quantity: 12.5, planQty: null, planSource: null, priorQty: 3, overPlanReason: null, itemCode: null, itemName: null, unitCode: null }]);
    expect(d?.steps[0]).toMatchObject({ position: 1, role: 'Engineer', jobRole: 'storekeeper', status: 'open', decidedBy: null });
    expect(h.calls.select[0]).toContain('steps:material_request_steps!');
    expect(h.calls.select[0]).toContain('job_role');
    expect(d?.events[0]).toMatchObject({ action: 'returned', actorId: 'u2', actedFor: 'u3', reason: 'split it', stepPosition: 1 });
  });
  it('FR-MRQ-008 the names the record shows come with it: work order, project, destination, item and unit', async () => {
    h.result.value = { data: [{ id: 'mr1', status: 'approved', work_order: { wo_number: 'WO-1', title: 'Slab' }, project: { name: 'Tower', short_name: null },
      to_warehouse: { code: 'S1', name: 'Site 1' }, steps: [], events: [],
      lines: [{ id: 'l1', line_no: 1, item_id: 'i1', quantity: 2, item: { code: 'C1', name: 'Cement', unit: { code: 'bag' } } }, { id: 'l2', line_no: 2, item_id: 'i2', quantity: 1, item: null }] }], error: null };
    const d = await dal.getMaterialRequest('mr1');
    expect(d).toMatchObject({ workOrder: { wo_number: 'WO-1', title: 'Slab' }, project: { name: 'Tower' }, toWarehouse: { code: 'S1', name: 'Site 1' } });
    expect(d?.lines.map((l) => [l.itemCode, l.itemName, l.unitCode])).toEqual([['C1', 'Cement', 'bag'], [null, null, null]]);
  });
  it('AC-RSV-009 a request that was never checked reads no borrowing; a checked one maps its borrowed quantities, from the same read', async () => {
    h.result.value = { data: [{ id: 'q', borrowing: false, reservation_checked: false, steps: [], events: [], lines: [] }], error: null };
    expect((await dal.getMaterialRequest('q'))?.borrowing).toBeNull();
    h.result.value = { data: [{ id: 'q', borrowing: true, reservation_checked: true, steps: [], events: [], lines: [{ id: 'l', line_no: 1, item_id: 'i', quantity: 5, reserved_use_qty: '2.000', borrowed_qty: '3.000' }] }], error: null };
    expect((await dal.getMaterialRequest('q'))?.borrowing).toEqual({ borrowing: true, lines: [{ itemId: 'i', reservedUseQty: '2.000', borrowedQty: '3.000' }] });
    expect(h.calls.select.at(-1)).toContain('reservation_checked');
  });
  it('FR-MRQ-008 an unknown request is null, a failed read throws with its code', async () => {
    h.result.value = { data: [], error: null };
    await expect(dal.getMaterialRequest('nope')).resolves.toBeNull();
    h.result.value = { data: null, error: { message: 'boom', code: '57014' } };
    await expect(dal.getMaterialRequest('mr1')).rejects.toMatchObject({ code: '57014' });
  });
});

describe('AC-MRQ-003 refusal keys', () => {
  it.each([
    ['MRQ_SOD_TWICE: x', 'sodTwice'], ['MRQ_OUT_OF_ORDER: x', 'outOfOrder'], ['MRQ_NOT_APPROVER: x', 'notApprover'],
    ['MRQ_REASON_REQUIRED: x', 'reasonRequired'], ['MRQ_OVER_PLAN_REASON: x', 'overPlanReason'], ['MRQ_CUTOFF: x', 'cutoff'],
    ['MRQ_NEEDED_BY: x', 'neededBy'], ['MRQ_NO_CHAIN: x', 'noChain'], ['MRQ_SOURCE_REQUIRED: x', 'sourceRequired'],
    ['MRQ_NO_DESTINATION: x', 'noDestination'], ['MRQ_MANY_DESTINATIONS: x', 'manyDestinations'], ['STK_NOT_KEEPER: x', 'notKeeper'], ['MRQ_NOT_PENDING: x', 'notPending'],
    ['MRQ_NOT_DRAFT: x', 'notDraft'], ['MRQ_NOT_AUTHOR: x', 'notAuthor'], ['MRQ_WORK_ORDER: x', 'workOrder'],
    ['MRQ_STAND_IN: x', 'standIn'], ['MRQ_ADMIN_ONLY: x', 'adminOnly'], ['MRQ_INVALID: x', 'invalid'],
    ['MRQ_NOT_FOUND: x', 'notFound'], ['MRQ_DESTINATION: x', 'destination'], ['something else', 'unknown'],
  ])('%s maps to %s', (message, key) => {
    expect(dal.materialRequestRefusal(new Error(message))).toBe(key);
  });
  it('FR-CUS-012 an unknown or missing plan source reads as null, never as a made-up label', async () => {
    h.result.value = { data: [{ item_id: 'i1', plan_qty: '1', prior_qty: '0', plan_source: 'banana' }, { item_id: 'i2', plan_qty: '1', prior_qty: '0' }], error: null };
    await expect(dal.getLinePlans('wo1', ['i1', 'i2'])).resolves.toEqual([
      { itemId: 'i1', planQty: 1, priorQty: 0, planSource: null }, { itemId: 'i2', planQty: 1, priorQty: 0, planSource: null },
    ]);
  });
  it('#2984 the whole code decides: a longer code is not read as the shorter one, and the wording does not matter', () => {
    expect(dal.materialRequestRefusal(new Error('MRQ_INVALID_LATER: x'))).toBe('unknown');
    expect(dal.materialRequestRefusal(new Error('MRQ_CUTOFF: any other wording'))).toBe('cutoff');
  });
  it('a non-error value is unknown, not a crash', () => {
    expect(dal.materialRequestRefusal(null)).toBe('unknown');
  });
});

describe('material request reads and the rest of the writes', () => {
  it('FR-MRQ-002 plans are asked per item, excluding the request being edited, and skipped when no items', async () => {
    await expect(dal.getLinePlans('wo1', [])).resolves.toEqual([]);
    expect(h.calls.rpc).toEqual([]);
    h.result.value = { data: [{ item_id: 'i1', plan_qty: '100', prior_qty: '40', plan_source: 'standard' }], error: null };
    await expect(dal.getLinePlans('wo1', ['i1'], 'mr9')).resolves.toEqual([{ itemId: 'i1', planQty: 100, priorQty: 40, planSource: 'standard' }]);
    await dal.getLinePlans('wo1', ['i1']);
    expect(h.calls.rpc).toEqual([
      ['mrq_plan_for', { p_work_order_id: 'wo1', p_item_ids: ['i1'], p_exclude_request: 'mr9' }],
      ['mrq_plan_for', { p_work_order_id: 'wo1', p_item_ids: ['i1'] }],
    ]);
  });
  it('FR-MRQ-005 the approval chain reads in position order', async () => {
    h.result.value = { data: [{ id: 'c1', position: 1, role: 'Engineer', job_role: null, label: 'Plan check', only_over_plan: true },
      { id: 'c2', position: 2, role: 'Project Manager', job_role: 'construction_manager', label: 'Site check', only_over_plan: false }], error: null };
    await expect(materialRequestRepository.chain()).resolves.toEqual([
      { id: 'c1', position: 1, role: 'Engineer', jobRole: null, label: 'Plan check', onlyOverPlan: true },
      { id: 'c2', position: 2, role: 'Project Manager', jobRole: 'construction_manager', label: 'Site check', onlyOverPlan: false }]);
    expect(h.calls.from).toEqual(['approval_chain_steps']);
    expect(h.calls.order).toEqual([['position', { ascending: true }]]);
  });
  it('FR-MRQ-009 the cut-off is the stored time, or null when none is set', async () => {
    h.result.value = { data: [{ cutoff_time: '12:00:00' }], error: null };
    await expect(materialRequestRepository.cutoff()).resolves.toBe('12:00:00');
    h.result.value = { data: [], error: null };
    await expect(materialRequestRepository.cutoff()).resolves.toBeNull();
  });
  it('FR-MRQ-014 stand-ins list newest first with revoked ones marked', async () => {
    h.result.value = { data: [
      { id: 's1', delegator_id: 'u1', stand_in_id: 'u2', starts_on: '2026-11-20', ends_on: '2026-11-27', revoked_at: null },
      { id: 's2', delegator_id: 'u1', stand_in_id: 'u3', starts_on: '2026-11-01', ends_on: '2026-11-05', revoked_at: '2026-11-02T00:00:00Z' },
    ], error: null };
    const rows = await materialRequestRepository.standIns();
    expect(rows.map((r) => [r.id, r.revokedAt])).toEqual([['s1', null], ['s2', '2026-11-02T00:00:00Z']]);
    expect(h.calls.order[0]).toEqual(['starts_on', { ascending: false }]);
  });
  it('FR-MRQ-012 cancel, retry-transfer and revoke call their RPCs; a refusal surfaces', async () => {
    await materialRequestRepository.cancel('mr1', 'not needed');
    h.result.value = { data: 'tr1', error: null };
    await expect(materialRequestRepository.retryTransfer('mr1', 'wh1')).resolves.toBe('tr1');
    await materialRequestRepository.revokeStandIn('s1');
    expect(h.calls.rpc).toEqual([
      ['mrq_cancel', { p_request_id: 'mr1', p_reason: 'not needed' }],
      ['mrq_retry_transfer', { p_request_id: 'mr1', p_source_warehouse_id: 'wh1' }],
      ['mrq_revoke_stand_in', { p_id: 's1' }],
    ]);
    h.result.value = { data: null, error: { message: 'MRQ_ADMIN_ONLY: admins only', code: '42501' } };
    await expect(materialRequestRepository.revokeStandIn('s1')).rejects.toMatchObject({ code: '42501' });
    await expect(materialRequestRepository.setCutoff(null)).rejects.toBeInstanceOf(AppError);
  });
  it('AC-3103-07 the manifest number goes through its RPC, trimmed, and a refusal surfaces', async () => {
    h.calls.rpc.length = 0;
    h.result.value = { data: null, error: null };
    await materialRequestRepository.setManifestNumber('mr1', '  MAN-77 ');
    expect(h.calls.rpc).toEqual([['mrq_set_manifest_number', { p_request: 'mr1', p_manifest: 'MAN-77' }]]);
    h.result.value = { data: null, error: { message: 'STK_NOT_KEEPER: you do not keep this warehouse', code: 'P0001' } };
    await expect(materialRequestRepository.setManifestNumber('mr1', 'X')).rejects.toBeInstanceOf(AppError);
  });
  it('reads that fail throw instead of returning an empty screen', async () => {
    h.result.value = { data: null, error: { message: 'down', code: '08006' } };
    await expect(materialRequestRepository.waitingForMe()).rejects.toMatchObject({ code: '08006' });
    await expect(materialRequestRepository.linePlans('wo1', ['i1'])).rejects.toMatchObject({ code: '08006' });
    await expect(materialRequestRepository.chain()).rejects.toMatchObject({ code: '08006' });
    await expect(materialRequestRepository.standIns()).rejects.toMatchObject({ code: '08006' });
    await expect(materialRequestRepository.list({})).rejects.toMatchObject({ code: '08006' });
  });
  it('FR-MRQ-019 the next page asks only for rows older than the cursor', async () => {
    h.result.value = { data: [], error: null };
    await dal.listMaterialRequests({ cursor: { createdAt: '2026-11-10T00:00:00Z', id: 'r9' } });
    expect(h.calls.or).toEqual(['created_at.lt.2026-11-10T00:00:00Z,and(created_at.eq.2026-11-10T00:00:00Z,id.lt.r9)']);
  });
});

describe('#2598 step pins', () => {
  it('AC-MRQ-016 reads one project\'s pins and sets or clears one through the RPC', async () => {
    h.result.value = { data: [{ position: 3, role: 'Finance', job_role: 'finance_officer', approver_id: 'u6' }], error: null };
    expect(await dal.listStepPins('p1')).toEqual([{ position: 3, role: 'Finance', jobRole: 'finance_officer', approverId: 'u6' }]);
    expect(h.calls.from).toEqual(['approval_step_pins']);
    expect(h.calls.eq).toEqual([['project_id', 'p1']]);
    h.result.value = { data: null, error: null };
    await dal.setStepPin('p1', 3, 'u6');
    await dal.setStepPin('p1', 3, null);
    expect(h.calls.rpc).toEqual([
      ['mrq_set_step_pin', { p_project_id: 'p1', p_position: 3, p_approver_id: 'u6' }],
      ['mrq_set_step_pin', { p_project_id: 'p1', p_position: 3, p_approver_id: null }],
    ]);
  });
  it('AC-MRQ-018 the three new refusals map to stable keys', () => {
    expect(dal.materialRequestRefusal({ message: 'MRQ_NOT_PINNED: this step is pinned' })).toBe('notPinned');
    expect(dal.materialRequestRefusal({ message: 'MRQ_PIN_FORBIDDEN: only' })).toBe('pinForbidden');
    expect(dal.materialRequestRefusal({ message: 'MRQ_PIN_INVALID: the approver' })).toBe('pinInvalid');
  });
});

describe('#2687 delivery note settings', () => {
  it('reads delivery note settings with defaults when table is empty', async () => {
    h.result.value = { data: [], error: null };
    const settings = await dal.getDeliveryNoteSettings();
    expect(settings).toEqual({
      enabled: false,
      signatureBlocks: ['Dispatched by', 'Delivered by', 'Received by'],
    });
    expect(h.calls.from).toEqual(['material_request_settings']);
  });

  it('reads saved delivery note settings', async () => {
    h.result.value = {
      data: [{ delivery_note_enabled: true, delivery_note_signature_blocks: ['Prepared by', 'Received by'] }],
      error: null,
    };
    const settings = await materialRequestRepository.deliveryNoteSettings();
    expect(settings).toEqual({
      enabled: true,
      signatureBlocks: ['Prepared by', 'Received by'],
    });
  });

  it('saves delivery note settings through mrq_set_delivery_note_settings RPC', async () => {
    h.result.value = { data: null, error: null };
    await materialRequestRepository.setDeliveryNoteSettings(true, ['Sign 1', 'Sign 2']);
    expect(h.calls.rpc).toEqual([
      ['mrq_set_delivery_note_settings', { p_enabled: true, p_signature_blocks: ['Sign 1', 'Sign 2'] }],
    ]);
  });
});

describe('#3589 purchases for a request read through the price-masked views only', () => {
  it('reads masked purchase lines for the work order and items, then masked purchase heads, and asks for no price', async () => {
    // One canned answer serves both reads: the row doubles as a purchase line and as its purchase head.
    h.result.value = { data: [{ id: 'pc1', procurement_id: 'pc1', stock_item_id: 'i1', quantity: '20', pr_number: 'PR-1', po_number: 'PO-7', title: 'Cement', status: 'Ordered', needed_by: null }], error: null };
    const rows = await materialRequestRepository.purchaseLines('p1', 'wo1', ['i1']);
    expect(h.calls.from).toEqual(['procurement_items_masked', 'procurements_masked']);
    expect(h.calls.or).toContainEqual('work_order_id.eq.wo1,work_order_id.is.null');
    expect(h.calls.eq).toContainEqual(['project_id', 'p1']);
    expect(h.calls.in).toContainEqual(['stock_item_id', ['i1']]);
    for (const columns of h.calls.select) expect(String(columns)).not.toMatch(/amount|rate|price|total/);
    expect(rows).toEqual([{ procurementId: 'pc1', number: 'PO-7', status: 'Ordered', neededBy: null, stockItemId: 'i1', quantity: 20, sameWorkOrder: false }]);
  });

  it('reads nothing for a request with no items', async () => {
    expect(await dal.listRequestPurchaseLines('p1', 'wo1', [])).toEqual([]);
    expect(h.calls.from).toEqual([]);
  });
});
