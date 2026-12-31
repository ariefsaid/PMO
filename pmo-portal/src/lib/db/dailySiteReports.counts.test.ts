import { expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, from: h.from } }));
import { countReportsByStatus } from './dailySiteReports';

it('asks for the four tab counts in one request', async () => {
  h.rpc.mockResolvedValue({ data: [{ draft: 4, submitted: 11, returned: 3, validated: 42 }], error: null });
  const counts = await countReportsByStatus({ crewId: 'crew-1' });
  expect(h.rpc).toHaveBeenCalledTimes(1);
  expect(h.rpc).toHaveBeenCalledWith('count_daily_reports_by_status', { p_crew_id: 'crew-1' });
  expect(h.from).not.toHaveBeenCalled();
  expect(counts).toEqual({ draft: 4, waiting_check: 0, submitted: 11, returned: 3, validated: 42 });
});

it('sends no crew when the list has no crew filter, and reads missing counts as zero', async () => {
  h.rpc.mockClear();
  h.rpc.mockResolvedValue({ data: [], error: null });
  expect(await countReportsByStatus()).toEqual({ draft: 0, waiting_check: 0, submitted: 0, returned: 0, validated: 0 });
  expect(h.rpc).toHaveBeenCalledWith('count_daily_reports_by_status', { p_crew_id: undefined });
});

it('throws the database error', async () => {
  h.rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
  await expect(countReportsByStatus()).rejects.toThrow();
});
