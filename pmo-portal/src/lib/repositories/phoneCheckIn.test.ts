/** #2705 — the repository seam sends the position and the crew to ONE RPC, never an "inside" flag, and keeps error codes. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rpc: vi.fn(), upload: vi.fn(), signed: vi.fn(), from: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, storage: { from: h.from } } }));
import { phoneCheckInRepository } from './phoneCheckIn';

beforeEach(() => {
  vi.clearAllMocks();
  h.from.mockReturnValue({ upload: h.upload, createSignedUrls: h.signed });
});

describe('phoneCheckInRepository', () => {
  it('checkIn calls phone_check_in with the position, the chosen crew and the photo path, and sends no hours', async () => {
    h.rpc.mockResolvedValue({ data: { status: 'recorded', outcome: 'inside' }, error: null });
    const res = await phoneCheckInRepository.checkIn({ workOrderId: 'w1', crewId: 'c1', photoPath: 'o/u/p.jpg', position: { lat: 1, lng: 2, accuracy: 9 } });
    expect(res.status).toBe('recorded');
    expect(h.rpc).toHaveBeenCalledWith('phone_check_in', { p_work_order_id: 'w1', p_crew_id: 'c1', p_lat: 1, p_lng: 2, p_accuracy: 9, p_no_position: false, p_photo_path: 'o/u/p.jpg' });
    expect(Object.keys(h.rpc.mock.calls[0][1])).not.toContain('p_inside');
    expect(Object.keys(h.rpc.mock.calls[0][1])).not.toContain('p_hours');
  });
  it('a screen that still passes hours does not send them', async () => {
    h.rpc.mockResolvedValue({ data: { status: 'recorded' }, error: null });
    await phoneCheckInRepository.checkIn({ workOrderId: 'w1', crewId: 'c1', hours: 8, photoPath: 'o/u/p.jpg' });
    expect(Object.keys(h.rpc.mock.calls[0][1])).not.toContain('p_hours');
  });
  it('a request without a position sends nulls and the no-position flag; without a photo it sends no path', async () => {
    h.rpc.mockResolvedValue({ data: { status: 'pending' }, error: null });
    await phoneCheckInRepository.checkIn({ workOrderId: 'w1', crewId: null, noPosition: true });
    expect(h.rpc).toHaveBeenCalledWith('phone_check_in', expect.objectContaining({ p_lat: null, p_lng: null, p_accuracy: null, p_no_position: true, p_photo_path: undefined }));
  });
  it('a photo refusal keeps its code', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'PCI_PHOTO_USED: this photo belongs to another check-in', code: '23514' } });
    await expect(phoneCheckInRepository.checkIn({ workOrderId: 'w1', crewId: null, photoPath: 'o/u/p.jpg' })).rejects.toMatchObject({ code: '23514' });
  });
  it('uploadPhoto stores the blob under the org and user folders in the check-in bucket and returns the path', async () => {
    h.upload.mockResolvedValue({ data: { path: 'x' }, error: null });
    const blob = new Blob(['x'], { type: 'image/webp' });
    const path = await phoneCheckInRepository.uploadPhoto(blob, { orgId: 'org1', userId: 'user1' });
    expect(path).toMatch(/^org1\/user1\/[0-9a-f-]{36}\.webp$/);
    expect(h.from).toHaveBeenCalledWith('checkin-photos');
    expect(h.upload).toHaveBeenCalledWith(path, blob, { upsert: false, contentType: 'image/webp' });
  });
  it('uploadPhoto names a jpeg .jpg, and a refused upload keeps its status', async () => {
    h.upload.mockResolvedValue({ data: null, error: { message: 'too big', status: 413 } });
    await expect(phoneCheckInRepository.uploadPhoto(new Blob(['x'], { type: 'image/jpeg' }), { orgId: 'o', userId: 'u' })).rejects.toMatchObject({ status: 413 });
    expect(h.upload.mock.calls[0][0]).toMatch(/\.jpg$/);
  });
  it('photoUrls signs the whole list in one call for 60 seconds and returns a map', async () => {
    h.signed.mockResolvedValue({ data: [{ path: 'o/u/a.jpg', signedUrl: 'https://s/a', error: null }, { path: 'o/u/b.jpg', signedUrl: 'https://s/b', error: null }], error: null });
    expect(await phoneCheckInRepository.photoUrls(['o/u/a.jpg', 'o/u/b.jpg'])).toEqual({ 'o/u/a.jpg': 'https://s/a', 'o/u/b.jpg': 'https://s/b' });
    expect(h.signed).toHaveBeenCalledTimes(1);
    expect(h.signed).toHaveBeenCalledWith(['o/u/a.jpg', 'o/u/b.jpg'], 60);
  });
  it('photoUrls tolerates an entry that fails: it is null and the others stay', async () => {
    h.signed.mockResolvedValue({ data: [{ path: 'o/u/a.jpg', signedUrl: 'https://s/a', error: null }, { path: 'o/u/b.jpg', signedUrl: null, error: 'Object not found' }], error: null });
    expect(await phoneCheckInRepository.photoUrls(['o/u/a.jpg', 'o/u/b.jpg', 'o/u/c.jpg'])).toEqual({ 'o/u/a.jpg': 'https://s/a', 'o/u/b.jpg': null, 'o/u/c.jpg': null });
  });
  it('photoUrls with no paths makes no call', async () => {
    expect(await phoneCheckInRepository.photoUrls([])).toEqual({});
    expect(h.signed).not.toHaveBeenCalled();
  });
  it('photoUrls fails as a whole only when the call itself fails', async () => {
    h.signed.mockResolvedValue({ data: null, error: { message: 'down', status: 500 } });
    await expect(phoneCheckInRepository.photoUrls(['o/u/a.jpg'])).rejects.toBeTruthy();
  });
  it('requests carry the photo path and the roster fact; a missing photo is null', async () => {
    h.rpc.mockResolvedValue({ data: [
      { id: 'r1', work_order_id: 'w', work_order_title: 'T', worker_name: 'N', crew_id: 'c', crew_name: 'C', work_date: '2026-12-24', hours: 0, outcome: 'no_photo',
        distance_m: null, accuracy_m: null, checked_in_at: 't', area_lat: null, area_lng: null, area_radius_m: null, photo_path: null, rostered: true },
      { id: 'r2', work_order_id: 'w', work_order_title: 'T', worker_name: 'M', crew_id: null, crew_name: null, work_date: '2026-12-24', hours: 0, outcome: 'outside',
        distance_m: 240, accuracy_m: 12, checked_in_at: 't', area_lat: 1, area_lng: 2, area_radius_m: 150, photo_path: 'o/u/p.jpg', rostered: false },
    ], error: null });
    const rows = await phoneCheckInRepository.requests();
    expect(rows.map((r) => [r.photo_path, r.rostered, r.outcome])).toEqual([[null, true, 'no_photo'], ['o/u/p.jpg', false, 'outside']]);
  });
  it('decide sends the request, the decision and the reason; a refusal keeps its code', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'PCI_SELF: no', code: '42501' } });
    await expect(phoneCheckInRepository.decide('r1', false, 'not here')).rejects.toMatchObject({ code: '42501' });
    expect(h.rpc).toHaveBeenCalledWith('phone_check_in_decide', { p_request_id: 'r1', p_approve: false, p_reason: 'not here' });
  });
  it('AC-WCI-040 setArea writes through the check-in area RPC, never a table update; clearing sends nulls; a refusal keeps its code', async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    await phoneCheckInRepository.setArea('w1', { lat: 1.5, lng: 2.5, radius_m: 80 });
    expect(h.rpc).toHaveBeenCalledWith('set_work_order_check_in_area', { p_work_order: 'w1', p_lat: 1.5, p_lng: 2.5, p_radius_m: 80 });
    await phoneCheckInRepository.setArea('w1', null);
    expect(h.rpc).toHaveBeenLastCalledWith('set_work_order_check_in_area', { p_work_order: 'w1', p_lat: null, p_lng: null, p_radius_m: null });
    h.rpc.mockResolvedValue({ data: null, error: { message: 'only an Admin ...', code: '42501' } });
    await expect(phoneCheckInRepository.setArea('w1', null)).rejects.toMatchObject({ code: '42501' });
  });
  it('requests returns an empty list when the database returns nothing', async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    expect(await phoneCheckInRepository.requests()).toEqual([]);
  });
});
