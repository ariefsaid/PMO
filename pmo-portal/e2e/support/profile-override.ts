// @e2e-isolation: read-only — rewrites the signed-in profile in the responses the page reads; nothing is written.
import type { Page, Route } from '@playwright/test';

/**
 * The ONE place an e2e test rewrites the signed-in profile (language, number format, timezone).
 *
 * The shell reads the profile two ways: the start-up call `rpc/shell_bootstrap` (its `profile` section; the
 * normal path) and the plain `profiles` REST read (the fallback when the start-up call fails, and any other
 * profile read). A test that pins only one of them leaves the other to win, so this rewrites BOTH, and every
 * test that pins a profile uses it. Read-only and parallel-safe: no profile row is written.
 */
export type ProfilePatch = Record<string, unknown>;

/** A fixed patch, or a function read on every response (a journey that switches language mid-test). */
export type ProfilePatchSource = ProfilePatch | (() => ProfilePatch);

const LOCALE_FORMAT = { en: 'en-US', id: 'id-ID' } as const;

/** `locale` plus its matching `number_locale` — the pair every language pin needs. */
export function localePatch(locale: 'en' | 'id'): ProfilePatch {
  return { locale, number_locale: LOCALE_FORMAT[locale] };
}

const resolve = (source: ProfilePatchSource): ProfilePatch => (typeof source === 'function' ? source() : source);

// A read still in flight when the test ends: its response is disposed and the context is closing. Nothing waits on it,
// so its late answer is dropped; any other error still fails the test.
const ENDED = /disposed|Test ended|Target page, context or browser has been closed/;
const unlessEnded = (handler: (route: Route) => Promise<void>) => async (route: Route) => {
  try {
    await handler(route);
  } catch (error) {
    if (!ENDED.test(String((error as Error)?.message ?? error))) throw error;
  }
};

const isRow = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export async function overrideProfile(page: Page, source: ProfilePatchSource): Promise<void> {
  // 1. The plain profile read(s).
  await page.route('**/rest/v1/profiles?*', unlessEnded(async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch({ maxRetries: 2 });
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return route.fulfill({ response });
    }
    const patch = resolve(source);
    const apply = (row: unknown) => (isRow(row) && 'locale' in row ? { ...row, ...patch } : row);
    return route.fulfill({ response, json: Array.isArray(body) ? body.map(apply) : apply(body) });
  }));

  // 2. The start-up call: the profile arrives as its `profile` section.
  (await shellPatches(page)).profile.push(source);
}

/**
 * Rewrite the org row the start-up call carries (its `org` section, e.g. `default_currency`). The shell seeds the org
 * currency from it, so a fixture that pins only the plain `organizations` read leaves the real org row to win.
 */
export async function overrideShellOrg(page: Page, patch: ProfilePatch): Promise<void> {
  (await shellPatches(page)).org.push(patch);
}

// ponytail: ONE start-up handler per page applies every patch; two handlers would each fetch and the later one would drop the other's.
const shellState = new WeakMap<Page, { profile: ProfilePatchSource[]; org: ProfilePatch[] }>();
async function shellPatches(page: Page) {
  const existing = shellState.get(page);
  if (existing) return existing;
  const created = { profile: [] as ProfilePatchSource[], org: [] as ProfilePatch[] };
  shellState.set(page, created);
  await page.route('**/rest/v1/rpc/shell_bootstrap*', unlessEnded(async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const response = await route.fetch({ maxRetries: 2 });
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return route.fulfill({ response });
    }
    if (!isRow(body)) return route.fulfill({ response, json: body });
    const next: Record<string, unknown> = { ...body };
    if (isRow(body.profile)) next.profile = Object.assign({}, body.profile, ...created.profile.map(resolve));
    if (isRow(body.org)) next.org = Object.assign({}, body.org, ...created.org);
    return route.fulfill({ response, json: next });
  }));
  return created;
}
