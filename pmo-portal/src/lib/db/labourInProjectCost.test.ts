import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
import { applyLabourCount, getLabourCountDoubleCheck, getLabourCountEffect, getLabourCountState } from './labourInProjectCost';

const answer = (data: unknown) => h.rpc.mockResolvedValueOnce({ data, error: null });
const project = {
  id: 'p1', name: 'North Works', closed: true, archived: false, currency: 'IDR', cost_now: '100.00', labour: '25.50', cost_after: '125.50',
  left_after: '-5.50', unpriced_hours: '12.00',
};
const effect = { mode: 'on', from: '2026-10-01', currency: 'IDR', fingerprint: 'f1', projects: [project] };

beforeEach(() => { h.rpc.mockReset(); });

describe('labour in project cost: data access (REQ-13, REQ-16, REQ-17)', () => {
  it('reads the state of the setting', async () => {
    answer({ state: 'counted', from: '2026-10-01', changed_at: '2026-12-02T03:00:00Z', changed_by: 'Dewi Lestari' });
    await expect(getLabourCountState()).resolves.toEqual({ state: 'counted', from: '2026-10-01', changedAt: '2026-12-02T03:00:00Z', changedBy: 'Dewi Lestari' });
    expect(h.rpc).toHaveBeenCalledWith('labour_count_state');
  });

  it('refuses a state it does not know, so the screen shows a failed read and not "not counted"', async () => {
    answer({ state: 'maybe', from: null, changed_at: null, changed_by: null });
    await expect(getLabourCountState()).rejects.toMatchObject({ code: 'invalid-labour-count' });
  });

  it('reads the effect with every amount as exact text', async () => {
    answer(effect);
    await expect(getLabourCountEffect({ mode: 'on', from: '2026-10-01', moneyOff: false })).resolves.toEqual({
      currency: 'IDR', fingerprint: 'f1',
      projects: [{ id: 'p1', name: 'North Works', closed: true, archived: false, currency: 'IDR', costNow: '100.00', labour: '25.50', costAfter: '125.50', leftAfter: '-5.50', unpricedHours: '12.00' }],
    });
    expect(h.rpc).toHaveBeenCalledWith('labour_count_effect', { p_mode: 'on', p_from: '2026-10-01', p_money_off: false });
  });

  it.each([
    ['a missing amount', { ...project, labour: undefined }],
    ['an amount that is a number', { ...project, cost_after: 125.5 }],
    ['hours that are not a number', { ...project, unpriced_hours: 'many' }],
  ])('refuses an effect with %s', async (_what, row) => {
    answer({ ...effect, projects: [row] });
    await expect(getLabourCountEffect({ mode: 'on', from: '2026-10-01', moneyOff: false })).rejects.toMatchObject({ code: 'invalid-labour-count' });
  });

  it('refuses omitted nullable fields instead of reading them as null', async () => {
    const { cost_now: _costNow, ...withoutCostNow } = project;
    answer({ ...effect, projects: [withoutCostNow] });
    await expect(getLabourCountEffect({ mode: 'on', from: '2026-10-01', moneyOff: false })).rejects.toMatchObject({ code: 'invalid-labour-count' });

    answer({ state: 'counted', changed_at: null, changed_by: null });
    await expect(getLabourCountState()).rejects.toMatchObject({ code: 'invalid-labour-count' });

    answer({ count: 1, total: '10.00', rows: [{ kind: 'purchase', id: 'b1', project_name: 'North Works', title: 'Formwork', paid_on: null, amount: '10.00' }] });
    await expect(getLabourCountDoubleCheck('2026-10-01')).rejects.toMatchObject({ code: 'invalid-labour-count' });
  });

  it('reads the records to check', async () => {
    answer({ count: 2, total: '38500000.00', rows: [{ kind: 'purchase', id: 'b1', project_id: 'p1', project_name: 'North Works', title: 'Formwork', party: null, paid_on: '2026-10-24', amount: '38500000.00', counted_with_purchase: false },
      { kind: 'claim', id: 'c1', project_id: 'p1', project_name: 'North Works', title: 'Formwork in cash', party: null, paid_on: null, amount: '0.00', counted_with_purchase: true }] });
    await expect(getLabourCountDoubleCheck('2026-10-01')).resolves.toEqual({
      count: 2, total: '38500000.00',
      rows: [{ kind: 'purchase', id: 'b1', projectName: 'North Works', title: 'Formwork', party: null, paidOn: '2026-10-24', amount: '38500000.00', countedWithPurchase: false },
        { kind: 'claim', id: 'c1', projectName: 'North Works', title: 'Formwork in cash', party: null, paidOn: null, amount: '0.00', countedWithPurchase: true }],
    });
    expect(h.rpc).toHaveBeenCalledWith('labour_count_double_check', { p_from: '2026-10-01' });
  });

  it('saves with the fingerprint of the figures that were shown, and keeps the code and detail of a refusal', async () => {
    answer(null);
    await applyLabourCount({ mode: 'off', from: '2026-10-01', moneyOff: true, fingerprint: 'f1' });
    expect(h.rpc).toHaveBeenCalledWith('labour_count_apply', { p_mode: 'off', p_from: '2026-10-01', p_fingerprint: 'f1', p_money_off: true });

    h.rpc.mockResolvedValueOnce({ data: null, error: { code: '23514', message: 'LCM_COUNT_BLOCKED: no', details: '{"reason":"ledger"}' } });
    await expect(applyLabourCount({ mode: 'on', from: '2026-10-01', moneyOff: false, fingerprint: 'f1' }))
      .rejects.toMatchObject({ code: '23514', details: '{"reason":"ledger"}' });
  });
});
