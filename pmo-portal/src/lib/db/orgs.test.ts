import { describe, it, expect, vi, beforeEach } from 'vitest';

// Chainable supabase query-builder mock: `.from('organizations').select('default_currency').limit(1)`
// is awaited directly (thenable), so the builder resolves the queued result.
const h = vi.hoisted(() => {
  const result = { value: { data: null as unknown, error: null as unknown } };
  const queue: Array<{ data: unknown; error: unknown }> = []; // answers served before `result`, in order
  const calls = { from: [] as string[], select: [] as unknown[], limit: [] as unknown[], single: [] as unknown[], update: [] as unknown[], eq: [] as unknown[] };
  const builder: Record<string, unknown> = {};
  builder.select = (arg: unknown) => {
    calls.select.push(arg);
    return builder;
  };
  builder.limit = (arg: unknown) => {
    calls.limit.push(arg);
    return builder;
  };
  builder.single = () => {
    calls.single.push(true);
    return builder;
  };
  builder.update = (arg: unknown) => {
    calls.update.push(arg);
    return builder;
  };
  builder.eq = (...args: unknown[]) => {
    calls.eq.push(args);
    return builder;
  };
  builder.then = (resolve: (v: unknown) => unknown) => resolve(queue.shift() ?? result.value);
  const from = vi.fn((table: string) => {
    calls.from.push(table);
    return builder;
  });
  const authListeners: Array<() => void> = [];
  const auth = { onAuthStateChange: (cb: () => void) => { authListeners.push(cb); return { data: { subscription: { unsubscribe: () => {} } } }; } };
  return { from, auth, calls, result, queue, authChange: () => authListeners.forEach((cb) => cb()) };
});

vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, auth: h.auth } }));

beforeEach(() => { h.authChange(); invalidateOrgReads(); }); // each case starts without a shared org-settings read

import { queryClient } from '@/src/lib/queryClient';
import { invalidateOrgReads } from './orgSettingsBatch';
import { getOrgDefaultCurrency, getOrgLocaleDefaults, getOrgProjectNumberPattern, getOrgProjectNumberTimezone, setOrgProjectNumberPattern } from './orgs';
import { DEFAULT_PROJECT_NUMBER_PATTERN } from '@/src/lib/projectNumberPattern';

describe('getOrgDefaultCurrency — org operating currency for rowless figures (FR-L10N-020, OD-CR-5)', () => {
  beforeEach(() => {
    h.calls.from.length = 0;
    h.calls.select.length = 0;
    h.calls.limit.length = 0;
    h.calls.single.length = 0;
    h.calls.update.length = 0;
    h.calls.eq.length = 0;
    h.result.value = { data: null, error: null };
  });

  it('reads organizations.default_currency (SELECT-policy scoped to the caller org under RLS)', async () => {
    h.result.value = { data: [{ default_currency: 'IDR' }], error: null };
    await expect(getOrgDefaultCurrency()).resolves.toBe('IDR');
    expect(h.calls.from).toEqual(['organizations']);
    expect(String(h.calls.select[0]).split(',')).toEqual(expect.arrayContaining(['default_currency', 'default_locale', 'default_number_locale', 'default_timezone']));
    expect(h.calls.select).toHaveLength(1);
  });

  it('falls back to USD (0187 column default posture) when no org row is visible', async () => {
    h.result.value = { data: [], error: null };
    await expect(getOrgDefaultCurrency()).resolves.toBe('USD');
  });

  it('throws on a query error rather than silently formatting in a wrong currency', async () => {
    h.result.value = { data: null, error: { message: 'rls denied' } };
    await expect(getOrgDefaultCurrency()).rejects.toThrow('rls denied');
  });
});

describe('#2111 the org settings the app reads on load are one request', () => {
  beforeEach(() => {
    h.calls.from.length = 0;
    h.calls.select.length = 0;
    h.result.value = { data: [{ default_currency: 'IDR', default_locale: 'id', default_number_locale: 'id-ID', default_timezone: 'Asia/Jakarta' }], error: null };
  });

  it('serves the currency and the locale defaults that load together from one read', async () => {
    const [currency, locale] = await Promise.all([getOrgDefaultCurrency(), getOrgLocaleDefaults()]);
    expect(currency).toBe('IDR');
    expect(locale).toEqual({ defaultLocale: 'id', defaultNumberLocale: 'id-ID', defaultTimezone: 'Asia/Jakarta' });
    expect(h.calls.from).toEqual(['organizations']);
  });

  it('shares settings for the session and reads the new currency after an Admin settings mutation', async () => {
    vi.useFakeTimers();
    try {
      const first = getOrgDefaultCurrency();
      await vi.advanceTimersByTimeAsync(10);
      await first;
      await vi.advanceTimersByTimeAsync(6_000);
      const second = getOrgDefaultCurrency();
      await vi.advanceTimersByTimeAsync(10);
      await second;
      expect(h.calls.from).toEqual(['organizations']);
      const mutation = queryClient.getMutationCache().build(queryClient, {
        mutationFn: async () => {
          h.result.value = { data: [{ default_currency: 'USD' }], error: null };
        },
      });
      await mutation.execute(undefined);
      const updated = getOrgDefaultCurrency();
      await vi.advanceTimersByTimeAsync(10);
      expect(await updated).toBe('USD');
      expect(h.calls.from).toEqual(['organizations', 'organizations']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shares nothing after a sign-in change', async () => {
    await getOrgDefaultCurrency();
    h.authChange();
    await getOrgDefaultCurrency();
    expect(h.calls.from).toEqual(['organizations', 'organizations']);
  });
});

describe('AC-CODE-001 organization project-number pattern DAL', () => {
  beforeEach(() => {
    h.calls.from.length = 0;
    h.calls.select.length = 0;
    h.calls.limit.length = 0;
    h.calls.single.length = 0;
    h.calls.update.length = 0;
    h.calls.eq.length = 0;
    h.result.value = { data: null, error: null };
  });

  it('reads the RLS-scoped current organization pattern', async () => {
    h.result.value = { data: [{ project_number_pattern: 'PR-{CLIENT}-{YY}-{SEQ4}' }], error: null };
    await expect(getOrgProjectNumberPattern()).resolves.toBe('PR-{CLIENT}-{YY}-{SEQ4}');
    expect(h.calls.from).toEqual(['organizations']);
    expect(h.calls.select).toEqual(['project_number_pattern']);
    expect(h.calls.limit).toEqual([1]);
  });

  it('reads a successful nullable organization timezone through a strict single-row projection', async () => {
    h.queue.push({ data: [{ id: 'org-1' }], error: null });
    h.result.value = { data: { default_timezone: 'Asia/Jakarta' }, error: null };
    await expect(getOrgProjectNumberTimezone()).resolves.toEqual({ timezone: 'Asia/Jakarta' });
    expect(h.calls.from).toEqual(['organizations', 'organizations']);
    expect(h.calls.select).toEqual(['id', 'default_timezone']);
    expect(h.calls.eq).toEqual([['id', 'org-1']]);
    expect(h.calls.single).toEqual([true]);
  });

  it('distinguishes a successfully read null timezone from no row and query failure', async () => {
    h.queue.push({ data: [{ id: 'org-1' }], error: null });
    h.result.value = { data: { default_timezone: null }, error: null };
    await expect(getOrgProjectNumberTimezone()).resolves.toEqual({ timezone: null });

    h.result.value = { data: null, error: null };
    await expect(getOrgProjectNumberTimezone()).rejects.toThrow('Organisation numbering timezone unavailable');

    h.result.value = { data: null, error: { message: 'read denied', code: '42501' } };
    await expect(getOrgProjectNumberTimezone()).rejects.toMatchObject({ message: 'read denied', code: '42501' });

    h.queue.push({ data: [{ id: 'org-1' }], error: null }); // the organisation is found, then the setting read fails
    await expect(getOrgProjectNumberTimezone()).rejects.toMatchObject({ message: 'read denied', code: '42501' });
  });

  it('rejects a malformed timezone projection rather than treating it as UTC', async () => {
    h.queue.push({ data: [{ id: 'org-1' }], error: null });
    h.result.value = { data: { default_timezone: 7 }, error: null };
    await expect(getOrgProjectNumberTimezone()).rejects.toMatchObject({ code: 'invalid-numbering-timezone' });
  });

  it('updates only the one readable organization row and maps system default to NULL', async () => {
    h.result.value = { data: [{ id: 'org-1' }], error: null };
    await setOrgProjectNumberPattern('PRJ-{YY}-{SEQ4}');
    expect(h.calls.select).toContain('id');
    expect(h.calls.update).toEqual([{ project_number_pattern: null }]);
    expect(h.calls.eq).toEqual([['id', 'org-1']]);
  });

  it('stores the default pattern the setup page offers as NULL (#2989)', async () => {
    h.result.value = { data: [{ id: 'org-1' }], error: null };
    await setOrgProjectNumberPattern(DEFAULT_PROJECT_NUMBER_PATTERN);
    expect(h.calls.update).toEqual([{ project_number_pattern: null }]);
  });
});
