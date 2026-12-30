import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ range: vi.fn(), ids: vi.fn(), rpc: vi.fn(), signedUrl: vi.fn(), upload: vi.fn(), tables: [] as string[], embedded: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => {
  const builder = { select: () => builder, gte: () => builder, lte: () => builder, eq: () => builder, in: (column: string, ids: string[]) => { h.ids(column, ids); return builder; }, order: (column: string, options?: { referencedTable?: string }) => { if (options?.referencedTable) h.embedded('order', column, options); return builder; }, limit: (n: number, options?: { referencedTable?: string }) => { if (options) { h.embedded('limit', n, options); return builder; } return h.range(0, 999); }, range: h.range };
  return { supabase: { from: (table: string) => { h.tables.push(table); return builder; }, rpc: h.rpc, storage: { from: () => ({ createSignedUrl: h.signedUrl, upload: h.upload }) } } };
});
import { listLatestStatusDays, listRentalTerms, listEquipmentProofs, rentalCheck, proofUrl, setStatus, setStatusBulk, addProof, uploadProof, getMetrics, listDowntimeFlags, setOwnership, saveRentalTerm, changeRentalRate, setWorkingHours, createRentedAsset } from './equipmentAvailability';

describe('status reads', () => {
  it('returns each machine’s most recent status, read as one latest row per machine from the asset (#3757)', async () => {
    h.range.mockReset(); h.tables.length = 0; h.embedded.mockClear();
    h.range.mockResolvedValueOnce({ data: [
      { id: 'a', equipment_status_days: [{ status_date: '2026-01-31', status: 'broken', note: null }] },
      { id: 'b', equipment_status_days: [{ status_date: '2026-01-20', status: 'standby', note: 'x' }] },
      { id: 'c', equipment_status_days: [] },
    ], error: null });
    expect(await listLatestStatusDays(['a', 'b', 'c'], '2026-02-02')).toEqual([
      { asset_id: 'a', status_date: '2026-01-31', status: 'broken', note: null },
      { asset_id: 'b', status_date: '2026-01-20', status: 'standby', note: 'x' },
    ]);
    expect(h.tables).toEqual(['equipment_assets']);
    expect(h.range).toHaveBeenCalledTimes(1);
    expect(h.embedded).toHaveBeenCalledWith('limit', 1, { referencedTable: 'equipment_status_days' });
    expect(h.embedded).toHaveBeenCalledWith('order', 'status_date', { ascending: false, referencedTable: 'equipment_status_days' });
  });

  it('returns rental history beyond the server page cap', async () => {
    const first = Array.from({ length: 1000 }, (_, i) => ({ id: String(i), rate: 1 }));
    const last = { id: 'last', rate: 2 };
    h.range.mockReset();
    h.range.mockResolvedValueOnce({ data: first, error: null }).mockResolvedValueOnce({ data: [last], error: null });
    const rows = await listRentalTerms('a');
    expect(rows).toHaveLength(1001);
    expect(rows[1000]).toEqual(last);
    expect(h.range.mock.calls).toEqual([[0, 999], [1000, 1999]]);
  });

  it('keeps the code of a refused rental history read (#2989)', async () => {
    h.range.mockReset().mockResolvedValueOnce({ data: null, error: { message: 'denied', code: '42501' } });
    await expect(listRentalTerms('a')).rejects.toMatchObject({ code: '42501' });
  });

  it('limits the status read to the current equipment page', async () => {
    h.range.mockReset().mockResolvedValue({ data: [], error: null });
    h.ids.mockClear();
    await listLatestStatusDays(['a', 'b'], '2026-09-30');
    expect(h.ids).toHaveBeenCalledWith('id', ['a', 'b']);
  });

  it('requests proof status for the selected page and day', async () => {
    h.rpc.mockResolvedValueOnce({ data: [{ asset_id: 'a', proven: true }], error: null });
    expect(await listEquipmentProofs(['a'], '2026-09-10')).toEqual([{ asset_id: 'a', proven: true }]);
    expect(h.rpc).toHaveBeenCalledWith('list_equipment_proofs', { p_asset_ids: ['a'], p_on: '2026-09-10' });
  });

  it('passes the comparison inputs to the secured RPC and preserves its decimal response', async () => {
    h.rpc.mockResolvedValueOnce({ data: { rental_amount: '30000.00', expected_amount: '27000.00' }, error: null });
    const value = await rentalCheck('a', '2026-09-01', '2026-09-30', '27500.00');
    expect(h.rpc).toHaveBeenCalledWith('equipment_rental_check', { p_asset: 'a', p_from: '2026-09-01', p_to: '2026-09-30', p_invoice_amount: '27500.00', p_include_unproven_reason: null });
    expect(value.expected_amount).toBe('27000.00');
  });
  it('uses a short-lived private link for evidence and reports a signing error', async () => {
    h.signedUrl.mockResolvedValueOnce({ data: { signedUrl: 'https://example.test/signed' }, error: null });
    expect(await proofUrl('org/a/p/ticket.pdf')).toBe('https://example.test/signed');
    expect(h.signedUrl).toHaveBeenCalledWith('org/a/p/ticket.pdf', 60);
    h.signedUrl.mockResolvedValueOnce({ data: null, error: { message: 'denied' } });
    await expect(proofUrl('org/a/p/ticket.pdf')).rejects.toThrow('denied');
  });

  it('sends status and proof writes through RPCs without client-supplied tenancy or actor', async () => {
    h.rpc.mockReset().mockResolvedValue({ data: 1, error: null });
    await setStatus('a', '2026-01-01', 'ready', 'checked');
    await setStatusBulk('2026-01-01', [{ asset_id: 'a', status: 'broken' }]);
    await addProof('a', '2026-01-01', 'photo.jpg');
    expect(h.rpc.mock.calls).toEqual([
      ['set_equipment_status', { p_asset: 'a', p_date: '2026-01-01', p_status: 'ready', p_note: 'checked' }],
      ['set_equipment_status_bulk', { p_date: '2026-01-01', p_items: [{ asset_id: 'a', status: 'broken' }] }],
      ['add_equipment_downtime_proof', { p_asset: 'a', p_proof_date: '2026-01-01', p_file_name: 'photo.jpg', p_note: null }],
    ]);
    h.upload.mockResolvedValueOnce({ error: null });
    const file = new File(['x'], 'photo.jpg');
    await uploadProof('org/a/p/photo.jpg', file);
    expect(h.upload).toHaveBeenCalledWith('org/a/p/photo.jpg', file, { upsert: false });
  });
  it('uses scoped server RPCs for terms, settings, metrics and escalation', async () => {
    h.rpc.mockReset().mockResolvedValue({ data: [], error: null });
    const term = { asset_id: 'a', vendor_id: 'v', rate: '5', basis: 'day' as const, currency: 'IDR', rented_from: '2026-01-01' };
    await setOwnership('a', 'owned', null); await saveRentalTerm(term); await changeRentalRate('a', '2026-02-01', '6');
    await setWorkingHours('8'); await getMetrics(['a'], '2026-01-01', '2026-01-31', 'month'); await listDowntimeFlags();
    expect(h.rpc.mock.calls).toEqual([
      ['set_equipment_ownership', { p_asset: 'a', p_ownership: 'owned', p_in_service_on: null }],
      ['save_equipment_rental_term', { p_term: term }],
      ['change_equipment_rental_rate', { p_asset: 'a', p_effective_on: '2026-02-01', p_new_rate: '6' }],
      ['set_equipment_working_hours', { p_hours: '8' }],
      ['equipment_metrics', { p_asset_ids: ['a'], p_from: '2026-01-01', p_to: '2026-01-31', p_grain: 'month' }],
      ['list_equipment_downtime_flags', undefined],
    ]);

  });

});

describe('#3561 rental currency at the write boundary', () => {
  const term = { asset_id: 'a', vendor_id: 'v', rate: '5', basis: 'day' as const, rented_from: '2026-01-01' };
  it('refuses an unsupported or lower-case currency before any request, for a new term and a new rented asset', async () => {
    h.rpc.mockReset().mockResolvedValue({ data: 'x', error: null });
    await expect(saveRentalTerm({ ...term, currency: 'XXZ' })).rejects.toMatchObject({ details: 'currency-unsupported' });
    await expect(saveRentalTerm({ ...term, currency: 'usd' })).rejects.toMatchObject({ details: 'currency-unsupported' });
    await expect(createRentedAsset({ code: 'c', name: 'n', default_unit: 'hours', vendor_id: 'v', rate: '5', basis: 'day', currency: '', rented_from: '2026-01-01' })).rejects.toMatchObject({ details: 'currency-unsupported' });
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it('a permitted foreign rental and its exact text rate pass through unchanged', async () => {
    h.rpc.mockReset().mockResolvedValue({ data: 'x', error: null });
    await saveRentalTerm({ ...term, rate: '250.50', currency: 'USD' });
    expect(h.rpc).toHaveBeenCalledWith('save_equipment_rental_term', { p_term: expect.objectContaining({ rate: '250.50', currency: 'USD' }) });
  });
});
