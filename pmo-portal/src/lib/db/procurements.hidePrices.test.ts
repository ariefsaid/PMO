/** AC-003 (#2699) — while the organisation hides prices the procurement reads go through the masked views; off, the table (unchanged). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setHidePricesActive, setPricesHidden } from '@/src/lib/priceReadPath';

const m = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: m.from, rpc: vi.fn().mockResolvedValue({ data: [], error: null }) } }));
import { listProcurementsByVendor } from './procurements';

function chain() {
  const c: Record<string, unknown> = {};
  for (const k of ['select', 'eq', 'order', 'limit', 'gt']) c[k] = (...a: unknown[]) => { if (k === 'select') m.select(...a); return c; };
  c.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
  return c;
}
beforeEach(() => setHidePricesActive(false));
afterEach(() => { setHidePricesActive(false); vi.clearAllMocks(); });

describe('AC-003 procurement read path', () => {
  it('reads the table when the setting is off', async () => {
    m.from.mockReturnValue(chain());
    await listProcurementsByVendor('v1');
    expect(m.from).toHaveBeenCalledWith('procurements');
  });
  it('reads the masked view when the setting is on', async () => {
    setHidePricesActive(true);
    m.from.mockReturnValue(chain());
    await listProcurementsByVendor('v1');
    expect(m.from).toHaveBeenCalledWith('procurements_masked');
  });
});

describe('#3635 E03-REQ-06 supplier history commitments', () => {
  it('reads the open commitment through the masked twin while the setting is on, the original while it is off', async () => {
    const rpc = (await import('@/src/lib/supabase/client')).supabase.rpc as unknown as ReturnType<typeof vi.fn>;
    const rows = () => { const c = chain(); c.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [{ id: 'p1' }], error: null }).then(res); return c; };
    m.from.mockReturnValue(rows());
    await listProcurementsByVendor('v1');
    expect(rpc).toHaveBeenCalledWith('procurement_open_commitments', { p_ids: ['p1'] });
    setHidePricesActive(true);
    m.from.mockReturnValue(rows());
    await listProcurementsByVendor('v1');
    expect(rpc).toHaveBeenCalledWith('procurement_open_commitments_masked', { p_ids: ['p1'] });
  });
});

describe('AC-004 derived-amount calls', () => {
  it('calls the originals while the setting is off and the masked twin while it is on', async () => {
    const { getProjectCommittedSpend } = await import('./procurements');
    const rpc = (await import('@/src/lib/supabase/client')).supabase.rpc as unknown as ReturnType<typeof vi.fn>;
    rpc.mockClear();
    await getProjectCommittedSpend('proj-1');
    expect(rpc).toHaveBeenCalledWith('project_committed_spend', { p_project_id: 'proj-1' });
    setHidePricesActive(true);
    await getProjectCommittedSpend('proj-1');
    expect(rpc).toHaveBeenCalledWith('project_committed_spend_masked', { p_project_id: 'proj-1' });
  });
});

describe('#3617 E02-REQ-05 headline time limit', () => {
  function countChain() {
    const c: Record<string, unknown> = {};
    for (const k of ['select', 'eq']) c[k] = () => c;
    c.then = (res: (v: unknown) => unknown) => Promise.resolve({ count: 4, error: null }).then(res);
    return c;
  }
  afterEach(() => { vi.useRealTimers(); setPricesHidden(true, true); });

  it('shows the counts at 3 s through the masked view while the visibility answer is held for 10 s', async () => {
    vi.useFakeTimers();
    setHidePricesActive(null);
    m.from.mockReturnValue(countChain());
    const { getProcurementHeadline } = await import('./procurements');
    let result: unknown;
    void getProcurementHeadline().then((r) => { result = r; });
    await vi.advanceTimersByTimeAsync(2_900);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(result).toEqual({ total: 4, approval: 4 });
    expect(m.from).toHaveBeenCalledWith('procurements_masked');
    expect(m.from).not.toHaveBeenCalledWith('procurements');
  });

  it('reads the table when the answer arrives in time and the setting is off', async () => {
    setHidePricesActive(false);
    setPricesHidden(false, true);
    m.from.mockReturnValue(countChain());
    const { getProcurementHeadline } = await import('./procurements');
    await expect(getProcurementHeadline()).resolves.toEqual({ total: 4, approval: 4 });
    expect(m.from).toHaveBeenCalledWith('procurements');
  });

  it('attaches cancellation to both count requests after visibility resolves', async () => {
    setPricesHidden(false, true);
    const { signal } = new AbortController();
    const abortSignal = vi.fn().mockReturnThis();
    m.from.mockImplementation(() => Object.assign(countChain(), { abortSignal }));
    const { getProcurementHeadline } = await import('./procurements');
    await getProcurementHeadline(undefined, signal);
    expect(abortSignal.mock.calls).toEqual([[signal], [signal]]);
  });

  it('passes the cancel signal to the visibility wait', async () => {
    setHidePricesActive(null);
    const { getProcurementHeadline } = await import('./procurements');
    const ac = new AbortController();
    const read = getProcurementHeadline(undefined, ac.signal);
    ac.abort(new Error('cancelled'));
    await expect(read).rejects.toThrow('cancelled');
    expect(m.from).not.toHaveBeenCalled();
  });
});
