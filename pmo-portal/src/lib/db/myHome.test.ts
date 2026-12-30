import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  // the `absence_reports` read: each call of the chain is recorded, and awaiting it answers `answer`
  reads: [] as Array<[string, unknown[]]>,
  answer: { data: [] as unknown, error: null as unknown },
}));
vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    rpc: h.rpc,
    from: () => {
      const c: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'limit']) c[m] = (...a: unknown[]) => { h.reads.push([m, a]); return c; };
      c.then = (res: (v: unknown) => unknown) => Promise.resolve(h.answer).then(res);
      return c;
    },
  },
}));

import { getMyAbsence, getMyHome, withdrawAbsence } from './myHome';

beforeEach(() => {
  h.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  h.reads.length = 0;
  h.answer = { data: [], error: null };
});

describe('getMyHome (AC-S20)', () => {
  it('an already-cancelled signal sends no request and rejects with AbortError', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(getMyHome(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('hands the caller\'s signal to the home request', async () => {
    const abortSignal = vi.fn(() => Promise.resolve({ data: null, error: null }));
    h.rpc.mockImplementation(() => Object.assign(Promise.resolve({ data: null, error: null }), { abortSignal }));
    const { signal } = new AbortController();
    await getMyHome(signal);
    expect(abortSignal).toHaveBeenCalledWith(signal);
  });
});

/**
 * #3200 — the phone home's absence read at the DAL seam. A crew leader also reads their crew's reports (RLS, migration 1690), so a
 * read by day alone answered with a crew member's report as the caller's own. What this pins is the shape: the read names the day
 * and the signed-in person.
 */
describe('#3200 the absence read is the signed-in person’s own report (getMyAbsence)', () => {
  it('reads absence_reports for the day and the person, and takes one row', async () => {
    await getMyAbsence('2026-11-21', 'person-1');
    expect(h.reads).toContainEqual(['eq', ['work_date', '2026-11-21']]);
    expect(h.reads).toContainEqual(['eq', ['person_id', 'person-1']]);
    expect(h.reads).toContainEqual(['limit', [1]]);
  });

  it('answers the person’s report for that day', async () => {
    h.answer = { data: [{ reason: 'sick', note: 'fever' }], error: null };
    expect(await getMyAbsence('2026-11-21', 'person-1')).toEqual({ reason: 'sick', note: 'fever' });
  });

  it('answers null when the person has no report for that day', async () => {
    expect(await getMyAbsence('2026-11-21', 'person-1')).toBeNull();
  });
});

describe('#3238 the person withdraws their own absence report for today (withdrawAbsence)', () => {
  it('names no person and no day: the database takes both from the signed-in account', async () => {
    h.rpc.mockResolvedValue({ data: true, error: null });
    await withdrawAbsence();
    expect(h.rpc).toHaveBeenCalledWith('withdraw_absence_report');
  });

  it('a refusal from the database reaches the caller', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'not authenticated', code: '42501' } });
    await expect(withdrawAbsence()).rejects.toMatchObject({ code: '42501' });
  });
});
