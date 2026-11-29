import { describe, expect, it, vi } from 'vitest';

const { money, delivery } = vi.hoisted(() => ({ money: vi.fn(), delivery: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { projectMoney: { collection: money }, milestone: { deliverySummaryForProjects: delivery } } }));
import { readProjectExportData } from './projectExportData';

describe('project export data', () => {
  it('reads every filtered row when exporting, including rows beyond the displayed page', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `p${i}`);
    money.mockImplementation(async (chunk: string[]) => Object.fromEntries(chunk.map((id) => [id, { value: id }])));
    delivery.mockResolvedValue({ p500: { deliveryPct: 32 } });
    const result = await readProjectExportData(ids, true);
    expect(money.mock.calls.map(([chunk]) => chunk.length)).toEqual([500, 1]);
    expect(delivery).toHaveBeenCalledWith(ids);
    expect(result.money.p500).toEqual({ value: 'p500' });
    expect(result.delivery.p500).toEqual({ deliveryPct: 32 });
  });
  it('does not request money for a role without the money read', async () => {
    money.mockClear();
    delivery.mockResolvedValue({});
    const result = await readProjectExportData(['p1'], false);
    expect(money).not.toHaveBeenCalled();
    expect(result.money).toEqual({});
  });
});
