import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
import { labourRateImportRepository } from '@/src/lib/repositories/labourRateImport';
import type { LabourRateImportRow } from './labourRateImport';

const row = (n: number, start: string): LabourRateImportRow => ({ n, code: 'K-0001', basis: 'hourly', amount: '34000', start, class: null, overtime: null, day_hours: null, month_hours: null });
beforeEach(() => h.rpc.mockReset());

describe('import of labour rates: the data function', () => {
  it('the preview and the save send the same rows in the same order; only the switch differs', async () => {
    h.rpc.mockResolvedValue({ data: { rows: [] }, error: null });
    const rows = [row(9, '2026-11-01'), row(4, '2026-12-01')];
    await labourRateImportRepository.check(rows);
    await labourRateImportRepository.save(rows);
    expect(h.rpc.mock.calls).toEqual([
      ['labour_rate_import', { p_rows: rows, p_save: false }],
      ['labour_rate_import', { p_rows: rows, p_save: true }],
    ]);
  });

  it('a refused call keeps its Postgres code', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'not allowed', code: '42501' } });
    await expect(labourRateImportRepository.save([row(2, '2026-12-01')])).rejects.toMatchObject({ code: '42501' });
  });

  it('an answer without rows is a failed call', async () => {
    h.rpc.mockResolvedValue({ data: {}, error: null });
    await expect(labourRateImportRepository.check([row(2, '2026-12-01')])).rejects.toThrow();
  });
});
