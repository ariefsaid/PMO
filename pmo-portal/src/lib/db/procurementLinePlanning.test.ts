/** AC-PLP-008 — the line planning data seam validates its input and maps errors; it never defaults a missing value. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, from: h.from } }));
import {
  getPurchaseLinePlanning, setPurchaseLinePlanning, savePurchaseLineCategory, archivePurchaseLineCategory,
  setProcurementLinePlanning, listPurchaseLineCategories, saveProcurementLinePlanning,
} from './procurementLinePlanning';

const ITEM = '26960000-0000-4000-8000-000000000020';
const CAT = '26960000-0000-4000-8000-000000000030';
beforeEach(() => { h.rpc.mockReset(); h.from.mockReset(); });

describe('AC-PLP-008 line planning data seam', () => {
  it('reads and writes the setting through its RPCs', async () => {
    h.rpc.mockResolvedValueOnce({ data: false, error: null });
    expect(await getPurchaseLinePlanning()).toBe(false);
    h.rpc.mockResolvedValueOnce({ data: true, error: null });
    expect(await setPurchaseLinePlanning(true)).toBe(true);
    expect(h.rpc).toHaveBeenLastCalledWith('set_purchase_line_planning', { p_enabled: true });
  });

  it('sets and clears a line through set_procurement_line_planning', async () => {
    h.rpc.mockResolvedValue({ data: true, error: null });
    await setProcurementLinePlanning(ITEM, CAT, '2026-12-31');
    expect(h.rpc).toHaveBeenLastCalledWith('set_procurement_line_planning', { p_item: ITEM, p_category: CAT, p_needed_by: '2026-12-31' });
    await setProcurementLinePlanning(ITEM, null, null);
    expect(h.rpc).toHaveBeenLastCalledWith('set_procurement_line_planning', { p_item: ITEM, p_category: null, p_needed_by: null });
  });

  it('rejects a bad id or date before any call', async () => {
    await expect(setProcurementLinePlanning('nope', null, null)).rejects.toThrow('Invalid line id');
    await expect(setProcurementLinePlanning(ITEM, 'nope', null)).rejects.toThrow('Invalid category id');
    await expect(setProcurementLinePlanning(ITEM, null, '31/12/2026')).rejects.toThrow('YYYY-MM-DD');
    await expect(archivePurchaseLineCategory('x')).rejects.toThrow('Invalid category id');
    await expect(savePurchaseLineCategory('x', 'A')).rejects.toThrow('Invalid category id');
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('surfaces a refusal with its message and code', async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Line planning is not permitted', code: '42501' } });
    await expect(setProcurementLinePlanning(ITEM, null, null)).rejects.toMatchObject({ message: 'Line planning is not permitted' });
  });

  it('does not invent an id when the save returns nothing', async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(savePurchaseLineCategory(null, 'Site')).rejects.toThrow('not saved');
  });

  it('lists categories, leaving retired ones out for a picker', async () => {
    const range = vi.fn().mockResolvedValue({ data: [{ id: CAT, name: 'Site' }], error: null });
    const is = vi.fn().mockReturnValue({ range });
    const query = { order: vi.fn().mockReturnThis(), is };
    h.from.mockReturnValue({ select: vi.fn().mockReturnValue(query) });
    expect(await listPurchaseLineCategories({ activeOnly: true })).toEqual([{ id: CAT, name: 'Site' }]);
    expect(is).toHaveBeenCalledWith('archived_at', null);
  });

  it('#2996 sends the whole batch in one call, nulls included', async () => {
    h.rpc.mockResolvedValue({ data: true, error: null });
    await expect(saveProcurementLinePlanning({
      planning: [{ itemId: ITEM, categoryId: CAT, neededBy: null }],
      order: { procurementId: ITEM, neededBy: '2026-12-31', lines: [{ itemId: ITEM, neededBy: null }] },
      attribution: [{ itemId: ITEM, workOrderId: CAT, disciplineId: null }],
    })).resolves.toBe(true);
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith('save_procurement_line_planning', {
      p_planning: [{ item_id: ITEM, category_id: CAT, needed_by: null }],
      p_order: { procurement_id: ITEM, needed_by: '2026-12-31', lines: [{ item_id: ITEM, needed_by: null }] },
      p_attribution: [{ item_id: ITEM, work_order_id: CAT, discipline_id: null }],
    });
    await saveProcurementLinePlanning({ planning: [], order: null, attribution: [] });
    expect(h.rpc).toHaveBeenLastCalledWith('save_procurement_line_planning', { p_planning: [], p_order: null, p_attribution: [] });
  });

  it('#2996 answers false only when the database does not have the function; a refusal is thrown', async () => {
    const empty = { planning: [], order: null, attribution: [] };
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Could not find the function in the schema cache', code: 'PGRST202' } });
    await expect(saveProcurementLinePlanning(empty)).resolves.toBe(false);
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Category is not available', code: '42501' } });
    await expect(saveProcurementLinePlanning(empty)).rejects.toMatchObject({ message: 'Category is not available', code: '42501' });
  });

  it('#2996 rejects a bad id or date in the batch before any call', async () => {
    await expect(saveProcurementLinePlanning({ planning: [{ itemId: 'nope', categoryId: null, neededBy: null }], order: null, attribution: [] })).rejects.toThrow('Invalid line planning id');
    await expect(saveProcurementLinePlanning({ planning: [{ itemId: ITEM, categoryId: null, neededBy: '31/12/2026' }], order: null, attribution: [] })).rejects.toThrow('YYYY-MM-DD');
    expect(h.rpc).not.toHaveBeenCalled();
  });
});
