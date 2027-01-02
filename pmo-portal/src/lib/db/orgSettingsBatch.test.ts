import { describe, it, expect, vi, beforeEach } from 'vitest';

// One chainable builder; every await on it resolves the queued result and records the select/limit it was built with.
const h = vi.hoisted(() => {
  const state = { rows: [] as Array<Record<string, unknown>>, error: null as unknown, selects: [] as string[], limits: [] as number[], gate: null as Promise<void> | null };
  const builder: Record<string, unknown> = {};
  builder.select = (arg: string) => { state.selects.push(arg); return builder; };
  builder.limit = (n: number) => { state.limits.push(n); return builder; };
  builder.maybeSingle = async () => ({ data: state.rows[0] ?? null, error: state.error });
  builder.then = (resolve: (v: unknown) => unknown) => (state.gate ?? Promise.resolve()).then(() => resolve({ data: state.error ? null : state.rows, error: state.error }));
  const auth = { listener: null as null | ((event?: string, session?: { user: { id: string } } | null) => void) };
  return { state, from: vi.fn(() => builder), auth };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, auth: { onAuthStateChange: (cb: typeof h.auth.listener) => { h.auth.listener = cb; return { data: { subscription: { unsubscribe: () => {} } } }; } } } }));

import { readOrgColumns, readOrgColumnsStrict, invalidateOrgReads, seedOrgReads, SHELL_ORG_COLUMNS } from './orgSettingsBatch';
import { getOrgDefaultCurrency, getOrgLifecycleState } from './orgs';
import { queryClient } from '@/src/lib/queryClient';
import { getLeaveSettings } from './leave';
import { getClaimOverCap } from './claimOverCap';
import { getCrewLoansEnabled } from './crewLoans';
import { orgSwitchRepository } from '@/src/lib/repositories/orgSwitches';

beforeEach(() => {
  invalidateOrgReads();
  h.state.gate = null; h.state.rows = []; h.state.error = null; h.state.selects.length = 0; h.state.limits.length = 0; h.from.mockClear();
});

describe('organisation setting reads in the same moment share one request', () => {
  it('merges the leave, claim-cap and crew-loan reads into ONE organizations request and each reader gets its own columns', async () => {
    h.state.rows = [{ leave_requests_enabled: true, leave_approver_role: 'Admin', claim_quantity_over_cap: 'block', crew_loans_enabled: true }];
    const [leave, cap, loans] = await Promise.all([getLeaveSettings(), getClaimOverCap(), getCrewLoansEnabled()]);
    expect(h.from).toHaveBeenCalledTimes(1);
    expect(h.state.selects).toHaveLength(1);
    expect(h.state.selects[0].split(',').map((c) => c.trim()).sort()).toEqual(
      ['claim_quantity_over_cap', 'crew_loans_enabled', ...SHELL_ORG_COLUMNS].sort());
    expect(leave).toEqual({ enabled: true, approver_role: 'Admin' });
    expect(cap).toBe('block');
    expect(loans).toBe(true);
  });

  it('merges the column-backed switches (module and switch) into one request', async () => {
    h.state.rows = [{ module_people_crews: false, clearance_checklist_enabled: true }];
    const [mod, sw] = await Promise.all([orgSwitchRepository.read('modulePeopleCrews'), orgSwitchRepository.read('clearance')]);
    expect(h.from).toHaveBeenCalledTimes(1);
    expect([mod, sw]).toEqual([false, true]);
  });

  it('readers of the shell columns in different moments take them from the one read already made (#3051)', async () => {
    h.state.rows = [{ default_currency: 'IDR', default_locale: 'id', default_number_locale: 'id-ID', default_timezone: 'Asia/Jakarta', lifecycle_state: 'demo', leave_requests_enabled: true, leave_approver_role: 'Admin', module_people_crews: true }];
    await getOrgDefaultCurrency();
    await new Promise((r) => setTimeout(r, 20)); // a later moment: the shell asks for its other settings
    const [life, leave, mod] = await Promise.all([getOrgLifecycleState(), getLeaveSettings(), orgSwitchRepository.read('modulePeopleCrews')]);
    expect(h.from).toHaveBeenCalledTimes(1);
    expect([life, leave, mod]).toEqual(['demo', { enabled: true, approver_role: 'Admin' }, true]);
  });

  it('the rail takes the payment request switch from the shell read already made: no request of its own', async () => {
    h.state.rows = [{ default_currency: 'IDR', default_locale: 'id', default_number_locale: 'id-ID', default_timezone: 'Asia/Jakarta', lifecycle_state: 'demo', clearance_checklist_enabled: false, payment_requests_enabled: true }];
    await orgSwitchRepository.read('clearance');
    const before = h.from.mock.calls.length;
    expect(await orgSwitchRepository.read('paymentRequests')).toBe(true);
    expect(h.from.mock.calls.length).toBe(before);
  });
  it('the rail takes the clearance switch from the shell read already made: no request of its own (#3275)', async () => {
    h.state.rows = [{ default_currency: 'IDR', default_locale: 'id', default_number_locale: 'id-ID', default_timezone: 'Asia/Jakarta', lifecycle_state: 'demo', leave_requests_enabled: true, leave_approver_role: 'Admin', module_people_crews: true, clearance_checklist_enabled: true }];
    await getOrgDefaultCurrency();
    await new Promise((r) => setTimeout(r, 20));
    expect(await orgSwitchRepository.read('clearance')).toBe(true);
    expect(h.from).toHaveBeenCalledTimes(1);
  });

  it('serves the Home management switch from the shell read and refreshes it after five minutes', async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      h.state.rows = [{ default_currency: 'USD', management_views_enabled: true }];
      await getOrgDefaultCurrency();
      expect(await orgSwitchRepository.read('managementViews')).toBe(true);
      expect(h.from).toHaveBeenCalledTimes(1);
      expect(h.state.selects[0].split(',')).toContain('management_views_enabled');

      clock.mockReturnValue(now + 5 * 60_000 + 1);
      h.state.rows = [{ management_views_enabled: false }];
      expect(await orgSwitchRepository.read('managementViews')).toBe(false);
      expect(h.from).toHaveBeenCalledTimes(2);

      invalidateOrgReads();
      h.state.rows = [{ management_views_enabled: true }];
      expect(await orgSwitchRepository.read('managementViews')).toBe(true);
      expect(h.from).toHaveBeenCalledTimes(3);
    } finally { clock.mockRestore(); }
  });

  it('a shell bootstrap seed preserves a newer column from the shared shell read', async () => {
    h.state.rows = [{ default_currency: 'IDR', default_locale: 'id', default_number_locale: 'id-ID', default_timezone: 'Asia/Jakarta', lifecycle_state: 'demo', leave_requests_enabled: true, leave_approver_role: 'Admin', module_people_crews: true, clearance_checklist_enabled: true }];
    await getOrgDefaultCurrency();
    seedOrgReads({ default_currency: 'IDR', default_locale: 'id', default_number_locale: 'id-ID', default_timezone: 'Asia/Jakarta', lifecycle_state: 'demo', leave_requests_enabled: true, leave_approver_role: 'Admin', module_people_crews: true });

    await expect(orgSwitchRepository.read('clearance')).resolves.toBe(true);
    expect(h.from).toHaveBeenCalledTimes(1);
  });

  it('the shell columns are kept for a later reader; any other setting is always read fresh; a mutation or sign-in change drops the share', async () => {
    h.state.rows = [{ leave_requests_enabled: true, leave_approver_role: 'Admin' }];
    await getLeaveSettings();
    await getLeaveSettings(); // kept: a shell reader in a later moment
    expect(h.from).toHaveBeenCalledTimes(1);
    h.state.rows = [{ crew_loans_enabled: false }];
    await getCrewLoansEnabled();
    await getCrewLoansEnabled(); // not a shell column: read fresh each time
    expect(h.from).toHaveBeenCalledTimes(3);
    invalidateOrgReads(); // what a saved setting or a sign-in change does
    h.state.rows = [{ leave_requests_enabled: false, leave_approver_role: null }];
    await expect(getLeaveSettings()).resolves.toEqual({ enabled: false, approver_role: null });
    expect(h.from).toHaveBeenCalledTimes(4);
  });

  it('a shell reader that arrives while the shared read is still in flight waits for it instead of asking again', async () => {
    let release = () => {};
    h.state.gate = new Promise<void>((r) => { release = r; });
    h.state.rows = [{ default_currency: 'IDR', lifecycle_state: 'demo', leave_requests_enabled: false, leave_approver_role: null }];
    const first = getOrgDefaultCurrency();
    await new Promise((r) => setTimeout(r, 20)); // the request has started and has not answered
    const second = getOrgLifecycleState();
    release();
    await expect(Promise.all([first, second])).resolves.toEqual(['IDR', 'demo']);
    expect(h.from).toHaveBeenCalledTimes(1);
  });

  it('a read that began before an invalidation is not kept', async () => {
    h.state.rows = [{ leave_requests_enabled: true, leave_approver_role: 'Admin' }];
    const first = getLeaveSettings();
    invalidateOrgReads();
    await first;
    await getLeaveSettings();
    expect(h.from).toHaveBeenCalledTimes(2);
  });

  it('a read error reaches every reader of the batch', async () => {
    h.state.error = { message: 'boom', code: 'XX000' };
    const results = await Promise.all([readOrgColumns(['a']), readOrgColumns(['b'])]);
    expect(results.map((r) => r.error?.code)).toEqual(['XX000', 'XX000']);
    expect(h.from).toHaveBeenCalledTimes(3); // the shared read, then each reader's own read
  });

  it('keeps single-row semantics: the strict reader refuses two visible organisations, the first-row reader takes the first', async () => {
    h.state.rows = [{ x: 1 }, { x: 2 }];
    await expect(readOrgColumnsStrict(['x'])).resolves.toMatchObject({ data: null, error: { code: 'PGRST116' } });
    await expect(readOrgColumns(['x'])).resolves.toEqual({ data: { x: 1 }, error: null });
  });

  it('a failed shared read falls back to each reader\'s own read, so one bad column does not break the others', async () => {
    h.from.mockImplementationOnce(() => { throw new TypeError('shared read unavailable'); });
    h.state.rows = [{ crew_loans_enabled: true, claim_quantity_over_cap: 'block' }];
    const [loans, cap] = await Promise.all([getCrewLoansEnabled(), getClaimOverCap()]);
    expect([loans, cap]).toEqual([true, 'block']);
    expect(h.from).toHaveBeenCalledTimes(3);
    expect(h.state.selects.slice(-2).sort()).toEqual(['claim_quantity_over_cap', 'crew_loans_enabled']);
  });

  it('a shared read that throws never leaves an unhandled rejection', async () => {
    const seen: unknown[] = [];
    const onRejection = (e: unknown) => seen.push(e);
    process.on('unhandledRejection', onRejection);
    h.from.mockImplementationOnce(() => { throw new Error('nope'); });
    h.state.rows = [{ x: 1 }];
    await expect(readOrgColumns(['x'])).resolves.toEqual({ data: { x: 1 }, error: null });
    await new Promise((r) => setTimeout(r, 10));
    process.off('unhandledRejection', onRejection);
    expect(seen).toEqual([]);
  });

  it('asks for one row, or two only when a reader must refuse a second visible organisation (or reads a shell column)', async () => {
    h.state.rows = [{ crew_loans_enabled: true }];
    await getCrewLoansEnabled();
    expect(h.state.limits).toEqual([1]);
    h.state.limits.length = 0;
    await getClaimOverCap();
    expect(h.state.limits).toEqual([2]);
  });

  it('a lone reader gets a database error back as its own error, with no second request', async () => {
    h.state.error = { message: 'denied', code: '42501' };
    await expect(getCrewLoansEnabled()).rejects.toMatchObject({ code: '42501' });
    expect(h.from).toHaveBeenCalledTimes(1);
  });

  it('no organisation visible reads as no row', async () => {
    h.state.rows = [];
    await expect(readOrgColumns(['x'])).resolves.toEqual({ data: null, error: null });
    await expect(readOrgColumnsStrict(['x'])).resolves.toEqual({ data: null, error: null });
  });
});

describe('the kept organisation read and sign-in events', () => {
  it('the start-up events for the session already in use keep it; another user, a sign-out or a profile change drop it', async () => {
    h.state.rows = [{ leave_requests_enabled: true, leave_approver_role: 'Admin' }];
    await getLeaveSettings(); // registers the listener
    const keptAfter = async (event: string, userId?: string) => {
      invalidateOrgReads();
      h.from.mockClear();
      await getLeaveSettings();
      h.auth.listener?.(event, userId ? { user: { id: userId } } : null);
      await getLeaveSettings();
      return h.from.mock.calls.length === 1;
    };
    expect(await keptAfter('INITIAL_SESSION', 'u1')).toBe(true);
    expect(await keptAfter('SIGNED_IN', 'u1')).toBe(true); // supabase-js announces the stored session again at start-up
    expect(await keptAfter('TOKEN_REFRESHED', 'u1')).toBe(true);
    expect(await keptAfter('SIGNED_IN', 'u2')).toBe(false); // another user
    expect(await keptAfter('USER_UPDATED', 'u2')).toBe(false);
    expect(await keptAfter('SIGNED_OUT')).toBe(false);
    expect(await keptAfter('SIGNED_IN', 'u3')).toBe(false); // first sign-in after a sign-out
  });
});

it('serves bootstrap shell settings without a read and expires them at the mutation boundary', async () => {
  seedOrgReads({ default_currency: 'USD', default_locale: 'en', default_number_locale: null, default_timezone: 'UTC', leave_requests_enabled: true, leave_approver_role: 'Admin' });
  expect(await getOrgDefaultCurrency()).toBe('USD');
  expect(await getLeaveSettings()).toMatchObject({ enabled: true });
  expect(h.from).not.toHaveBeenCalled();
  h.state.rows = [{ default_currency: 'IDR' }];
  invalidateOrgReads();
  expect(await getOrgDefaultCurrency()).toBe('IDR');
  expect(h.from).toHaveBeenCalledTimes(1);
});

it('keeps shell settings across later page opens until an Admin write invalidates them', async () => {
  h.state.rows = [{ default_currency: 'USD' }];
  expect(await getOrgDefaultCurrency()).toBe('USD');
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 600_000);
  try {
    expect(await getOrgDefaultCurrency()).toBe('USD');
    expect(h.from).toHaveBeenCalledTimes(1);
    const settingWrite = queryClient.getMutationCache().build(queryClient, {
      mutationFn: async () => { h.state.rows = [{ default_currency: 'IDR' }]; },
    });
    await settingWrite.execute(undefined);
    expect(await getOrgDefaultCurrency()).toBe('IDR');
    expect(h.from).toHaveBeenCalledTimes(2);
  } finally { clock.mockRestore(); }
});
