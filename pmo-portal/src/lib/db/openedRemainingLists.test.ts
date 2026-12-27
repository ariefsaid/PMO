import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * #3797: every form that replaces a saved list sends the copy it opened; a caller that sends none stays unchecked (OD-SAV-1).
 * The read each form starts from carries the version the database compares: ids, or the save time.
 */
const h = vi.hoisted(() => {
  const state: { rows: unknown } = { rows: [] };
  // A query chain that ends wherever the caller awaits it.
  const chain = (): unknown => new Proxy(() => undefined, {
    get: (_t, prop) => (prop === 'then' ? (resolve: (v: unknown) => void) => resolve({ data: state.rows, error: null }) : () => chain()),
  });
  return { rpc: vi.fn(), from: vi.fn(() => chain()), state };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, from: h.from } }));
import { saveBudgetDistribution, getBudgetDistribution } from './budgets';
import { setBillingStageTemplate, setProjectBillingTerms, getBillingStageTemplate } from './billingStages';
import { saveStepTemplate } from './billingSteps';
import { getCloseoutTemplate, setCloseoutTemplate } from './closeoutChecklist';
import { setCategoryAccess } from './documentCategories';
import { openedPlanLines, savePlan, type EquipmentPlan, type PlanLineInput } from './equipmentPlans';
import { saveMaterialRequestDraft, setApprovalChain } from './materialRequests';
import { updateDraft } from './quantityChanges';
import { getCheckpointList, setCheckpointList } from './siteCheckpoints';

const at = '2026-12-01T03:04:05.123456+00:00';
const header = { workOrderId: 'w', neededBy: '2026-12-05', toWarehouseId: null, note: null };
const plan = { method: 'by_days' as const, inputs: {}, categoryOverrides: {}, basis: { projectStart: '2027-01-01', projectEnd: '2027-12-31', years: [] }, rows: [] };
const line: PlanLineInput = { id: 'l1', workOrderId: null, categoryId: null, description: 'Excavator', quantity: 2, rate: 1000, vendorId: 'v1', dateFrom: '2026-03-05', dateTo: '2026-03-20' };
const CASES: Array<[string, string, unknown, (opened: boolean) => Promise<unknown>]> = [
  ['mrq_set_chain', 'p_expected_step_ids', ['s1'], (o) => setApprovalChain([], o ? ['s1'] : undefined)],
  ['mrq_save_draft', 'p_expected_line_ids', ['l1'], (o) => saveMaterialRequestDraft('r', header, [], undefined, o ? ['l1'] : undefined)],
  ['save_billing_step_template', 'p_expected_step_ids', ['s1'], (o) => saveStepTemplate('t', 'Template', [], o ? ['s1'] : undefined)],
  ['set_billing_stage_template', 'p_expected_stage_ids', ['s1'], (o) => setBillingStageTemplate('p', [], o ? ['s1'] : undefined)],
  ['set_project_billing_terms', 'p_expected_stage_ids', ['s1'], (o) => setProjectBillingTerms('p', [], 1, 2, 3, o ? ['s1'] : undefined)],
  ['set_closeout_checklist', 'p_expected_item_ids', ['i1'], (o) => setCloseoutTemplate([], o ? ['i1'] : undefined)],
  ['set_site_checkpoint_list', 'p_expected_item_ids', ['i1'], (o) => setCheckpointList([], o ? ['i1'] : undefined)],
  ['qcr_update_draft', 'p_expected_line_ids', ['l1'], (o) => updateDraft('r', [], null, o ? ['l1'] : undefined)],
  ['save_equipment_plan', 'p_expected_lines', [{ id: 'l1', work_order_id: null, category_id: null, description: 'Excavator', quantity: 2, rate: 1000, vendor_id: 'v1', date_from: '2026-03-05', date_to: '2026-03-20' }],
    (o) => savePlan({ id: 'p', projectId: 'j', month: '2026-03-01', lines: [], ...(o ? { openedLines: [line] } : {}) })],
  ['save_budget_distribution', 'p_expected_updated_at', at, (o) => saveBudgetDistribution('v', plan, o ? at : undefined)],
  ['set_document_category_access', 'p_expected_roles', ['Admin'], (o) => setCategoryAccess('c', ['Admin'], [], o ? ['Admin'] : undefined)],
];

describe('saved lists send the copy the person opened', () => {
  beforeEach(() => { h.state.rows = []; h.rpc.mockReset().mockImplementation((name: string) => Promise.resolve({ data: name === 'set_site_checkpoint_list' ? 0 : 'id-1', error: null })); });
  it.each(CASES)('%s sends %s', async (name, key, value, call) => {
    await call(true);
    expect(h.rpc).toHaveBeenCalledWith(name, expect.objectContaining({ [key]: value }));
    await call(false);
    expect(h.rpc.mock.lastCall?.[1]).not.toHaveProperty(key);
  });

  it('an opened list that was empty is still sent, so a colleague\'s first save is seen', async () => {
    await setApprovalChain([], []);
    expect(h.rpc.mock.lastCall?.[1]).toMatchObject({ p_expected_step_ids: [] });
    await setBillingStageTemplate('p', [], []);
    expect(h.rpc.mock.lastCall?.[1]).toMatchObject({ p_expected_stage_ids: [] });
    await setCloseoutTemplate([], []);
    expect(h.rpc.mock.lastCall?.[1]).toMatchObject({ p_expected_item_ids: [] });
    await setCheckpointList([], []);
    expect(h.rpc.mock.lastCall?.[1]).toMatchObject({ p_expected_item_ids: [] });
    await savePlan({ id: 'p', projectId: 'j', month: '2026-03-01', lines: [line], openedLines: [] });
    expect(h.rpc.mock.lastCall?.[1]).toMatchObject({ p_expected_lines: [] });
  });

  it('the distribution opened with none yet is sent as the epoch', async () => {
    await saveBudgetDistribution('v', plan, '1970-01-01T00:00:00Z');
    expect(h.rpc.mock.lastCall?.[1]).toMatchObject({ p_expected_updated_at: '1970-01-01T00:00:00Z' });
  });

  it('a plan opened by a person who is not shown prices sends no rate or vendor, so the database compares none', () => {
    const saved = { lines: [{ id: 'l1', workOrderId: null, categoryId: null, description: null, quantity: 2, rate: null, vendorId: null, dateFrom: '2026-03-05', dateTo: '2026-03-20', procurementId: null }] } as unknown as EquipmentPlan;
    const [opened] = openedPlanLines(saved);
    expect(opened).not.toHaveProperty('rate');
    expect(opened).not.toHaveProperty('vendorId');
    expect(opened.description).toBe('');
  });
});

describe('the read each form starts from carries the version', () => {
  beforeEach(() => { h.rpc.mockReset(); });
  it('the saved close-out items carry their ids', async () => {
    h.state.rows = [{ id: 'i1', position: 1, name: 'A', required: true, target_days: null, owner_job_role: null, depends_on_position: null }];
    expect((await getCloseoutTemplate())[0]).toMatchObject({ id: 'i1', name: 'A' });
  });
  it('the saved checkpoints carry their ids', async () => {
    h.state.rows = [{ id: 'c1', position: 1, name: 'Gate', marks_work_start: false, due_time: '06:30:00', grace_minutes: 10, photo_required: true }];
    expect((await getCheckpointList())[0]).toMatchObject({ id: 'c1', due_time: '06:30' });
  });
  it('the saved billing stages carry their ids', async () => {
    h.state.rows = [{ id: 's1', position: 1, name: 'Claim', client_side: false, target_days: null, optional: false, invoice_step: false, owner_role: null, documents: [] }];
    expect((await getBillingStageTemplate('p'))[0]).toMatchObject({ id: 's1', name: 'Claim' });
  });
  it('the saved distribution carries the time it was saved', async () => {
    h.rpc.mockResolvedValue({ data: { method: 'by_days', inputs: {}, category_overrides: {}, basis: { projectStart: '2027-01-01', projectEnd: '2027-12-31', years: [] }, rows: [], updated_at: at }, error: null });
    expect((await getBudgetDistribution('v'))?.updatedAt).toBe(at);
    h.rpc.mockResolvedValue({ data: { method: 'by_days', inputs: {}, category_overrides: {}, basis: { projectStart: '2027-01-01', projectEnd: '2027-12-31', years: [] }, rows: [] }, error: null });
    expect(await getBudgetDistribution('v')).not.toHaveProperty('updatedAt');
  });
});
