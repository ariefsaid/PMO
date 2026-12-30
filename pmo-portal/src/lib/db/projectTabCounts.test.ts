import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
import { getProjectTabCounts } from './projectTabCounts';

const PID = '31680000-0000-0000-0000-0000000000d1';
beforeEach(() => { h.rpc.mockReset(); });

describe('getProjectTabCounts (#2133)', () => {
  it('reads one count per tab; a tab that is not counted has none', async () => {
    h.rpc.mockResolvedValue({ data: [{ project_id: PID, procurement: null, tasks: 3, issues: 0, documents: 2 }], error: null });
    await expect(getProjectTabCounts(PID, false)).resolves.toEqual({ tasks: 3, issues: 0, documents: 2 });
    expect(h.rpc).toHaveBeenCalledWith('get_project_tab_counts', { p_project_id: PID, p_include_procurement: false });
  });

  it('gives no counts for a project the caller cannot read', async () => {
    h.rpc.mockResolvedValue({ data: [], error: null });
    await expect(getProjectTabCounts(PID, true)).resolves.toEqual({});
  });

  it('fails on a refused read, so the tabs show no number', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'no', code: '42501' } });
    await expect(getProjectTabCounts(PID, true)).rejects.toMatchObject({ code: '42501' });
  });
});
