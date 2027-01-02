import { expect, request as pwRequest, test as playwrightTest, type Locator, type Page, type Route, type TestInfo } from '@playwright/test';
import { readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { overrideProfile, localePatch } from './support/profile-override.ts';
import { needsFreshSignIn } from './support/capturedSession.mjs';

export const SEED_PASSWORD = 'Passw0rd!dev';

/** Copy project-level browser settings onto a context created outside Playwright's page fixture. */
export function ownedContextOptions(testInfo: Pick<TestInfo, 'project'>, overrides: Record<string, unknown> = {}) {
  const projectUse = testInfo.project.use;
  // Trace/screenshot are test-scoped; video is fixture-only, not a newContext option.
  const contextKeys = [
    'baseURL', 'locale', 'timezoneId', 'viewport', 'deviceScaleFactor', 'isMobile', 'hasTouch',
    'userAgent', 'javaScriptEnabled', 'bypassCSP', 'permissions', 'geolocation', 'offline', 'httpCredentials',
    'extraHTTPHeaders', 'ignoreHTTPSErrors', 'serviceWorkers', 'acceptDownloads', 'colorScheme',
  ] as const;
  const contextOptions = Object.fromEntries(
    contextKeys.filter((key) => projectUse[key] !== undefined).map((key) => [key, projectUse[key]]),
  );
  return { ...contextOptions, ...overrides };
}

/** Locate the rendered toast copy (not its separate, screen-reader-only live announcement).
 *  `.last()` targets the newest matching toast: the library stacks repeats instead of
 *  coalescing them, and assertions follow the toast the last action fired. */
export function visibleToast(page: Page, text: string | RegExp): Locator {
  return page.locator('[data-sonner-toast]').filter({ hasText: text }).last();
}

/** The line inside the approvals queue that names what a decision did; the queue shows it instead of a toast. */
export function decisionOutcome(page: Page, text: string | RegExp): Locator {
  return page.getByTestId('decision-outcome').filter({ hasText: text });
}

/** Keep project-create journeys independent of the seeded ERP host; native project persistence remains real. */
export async function stubErpProjectSync(page: Page): Promise<void> {
  await page.route('**/functions/v1/external-set-company', async (route) => {
    const body = route.request().postDataJSON() as { setupAction?: string } | null;
    if (body?.setupAction === 'ensure-project') {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'ERP setup is unavailable for this project-create journey.' }),
      });
      return;
    }
    await route.continue();
  });
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Directory the `setup` Playwright project (e2e/auth.setup.ts) writes captured sessions to. scripts/serve-functions.sh moves it out of the repository. */
export const AUTH_DIR = process.env.E2E_AUTH_DIR || path.join(__dirname, '.auth');

interface CapturedStorageState {
  origins: { origin: string; localStorage?: { name: string; value: string }[] }[];
}

const appOriginByPage = new WeakMap<Page, string>();

/** Materialize the app origin without booting the SPA before its captured session is installed. */
async function ensureAppOrigin(page: Page): Promise<void> {
  const configuredBaseURL = playwrightTest.info().project.use.baseURL;
  if (typeof configuredBaseURL !== 'string') {
    throw new Error('signIn: Playwright project must configure baseURL before replaying captured storage.');
  }
  const appOrigin = new URL(configuredBaseURL).origin;
  const knownOrigin = appOriginByPage.get(page);
  const currentUrl = page.url();
  if (knownOrigin === appOrigin && currentUrl !== 'about:blank' && new URL(currentUrl).origin === appOrigin) return;

  const isRootDocument = (url: URL) =>
    url.origin === appOrigin && url.pathname === '/' && !url.search && !url.hash;
  const serveEmptyOriginDocument = async (route: Route) => {
    const request = route.request();
    if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) {
      await route.continue();
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><head></head><body></body></html>',
    });
  };

  await page.route(isRootDocument, serveEmptyOriginDocument);
  try {
    await page.goto('/');
  } finally {
    await page.unroute(isRootDocument, serveEmptyOriginDocument);
  }

  appOriginByPage.set(page, new URL(page.url()).origin);
}

/**
 * Require SUPABASE_SERVICE_ROLE_KEY for specs that need service-role admin access.
 * Fails loudly in CI (throws) but skips gracefully in local development.
 *
 * Pattern: in a beforeAll or at the top of a spec file:
 *   const svcKey = requireServiceRoleKey();
 *   if (!svcKey) test.skip(true, 'SERVICE_ROLE_KEY not set (local) — skipping');
 */
export function requireServiceRoleKey(): string | undefined {
  const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SERVICE_ROLE_KEY;
  if (!svcKey && process.env.CI) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY missing in CI — this spec cannot silently skip');
  }
  return svcKey;
}

/**
 * Sign in as `email` by injecting a pre-captured session rather than driving the /login form.
 *
 * #306: the `setup` Playwright project (e2e/auth.setup.ts) runs once per test run and, for
 * each seed role, does ONE real form sign-in and saves the resulting `storageState` (the
 * localStorage the Supabase browser client persists its session in — `persistSession: true`,
 * src/lib/supabase/client.ts) to `e2e/.auth/<email>.json`. This function reads that fixture and
 * replays it directly, so specs land authenticated without paying a real bcrypt verification per
 * call. That per-spec bcrypt cost was the root cause of the old retry/backoff loop (a shared
 * CI GoTrue instance intermittently rejecting valid creds under concurrent-login load) — with
 * no real per-call sign-in, that flake's precondition is gone, so the retry loop is removed.
 *
 * Any prior session is cleared before injecting, so calling this multiple times within one spec
 * (to switch users mid-test) fully replaces the active session each time.
 *
 * The goal-oracle is UNCHANGED: the final assertion is still a hard `toHaveURL(/\/$/)`.
 *
 * @param password unused for injection (the captured session already encodes a successful
 *   sign-in) — kept so the call signature is unchanged for the 70+ existing call sites.
 */
export async function signIn(page: Page, email: string, passwordOrOptions: string | { home: '/my' } | { goto: string } = SEED_PASSWORD) {
  // A light account is sent on to its phone home; its journey says so: signIn(page, email, { home: '/my' }). Every other account lands on `/`.
  // A journey that goes straight to one page says so: signIn(page, email, { goto: '/projects/<id>/budget' }). That saves one boot of the dashboard.
  const target = typeof passwordOrOptions === 'object' && 'goto' in passwordOrOptions ? passwordOrOptions.goto : '/';
  const landing: RegExp | ((url: URL) => boolean) = typeof passwordOrOptions === 'object'
    ? ('goto' in passwordOrOptions ? (url: URL) => url.pathname === target : /\/my$/)
    : /\/$/;

  const statePath = path.join(AUTH_DIR, `${email}.json`);
  let state: CapturedStorageState;
  try {
    state = JSON.parse(readFileSync(statePath, 'utf-8')) as CapturedStorageState;
  } catch {
    throw new Error(
      `signIn: no captured session fixture for "${email}" at ${statePath}. ` +
        `Run the Playwright "setup" project first (e2e/auth.setup.ts), or — if "${email}" is a ` +
        'new seed user — add it to the SEED_EMAILS list in e2e/auth.setup.ts.'
    );
  }

  // Iterate ALL origins' localStorage rather than matching a single expected origin: the app
  // is captured and replayed against the same baseURL in practice, but this stays robust to
  // any origin variance between the setup run and the spec run.
  const entries = state.origins.flatMap((origin) => origin.localStorage ?? []);
  if (entries.length === 0) {
    throw new Error(`signIn: captured session fixture for "${email}" at ${statePath} has no localStorage entries.`);
  }

  // A captured session close to expiry is not replayed: sign in again and capture it afresh (capturedSession.mjs).
  if (needsFreshSignIn(entries)) {
    await signInAgain(page, email, typeof passwordOrOptions === 'string' ? passwordOrOptions : SEED_PASSWORD, statePath);
    await page.goto(target);
    await expect(page).toHaveURL(landing);
    return;
  }

  // A fresh page needs the app origin before localStorage can be written. A temporary empty
  // document provides that origin without paying for an unauthenticated SPA boot; later actor
  // switches reuse the page's known app origin. The route is removed before the authenticated app
  // navigation so it cannot affect the spec's own routes, filters, locale, or later user switches.
  await ensureAppOrigin(page);
  await page.evaluate((items: { name: string; value: string }[]) => {
    localStorage.clear();
    for (const { name, value } of items) localStorage.setItem(name, value);
  }, entries);
  // Re-navigate to '/' rather than reload(): reload() reloads the CURRENT url, which — if the
  // app's async unauth-redirect already bounced us to /login — would reload /login (no
  // already-authed guard there) and hang the assertion. An explicit goto('/') boots the app
  // authenticated (session now in localStorage) and lands deterministically on the dashboard.
  await page.goto(target);

  await expect(page).toHaveURL(landing);
}

/** Real form sign-in for a role whose captured session is near expiry; rewrites its fixture for later tests. */
async function signInAgain(page: Page, email: string, password: string, statePath: string) {
  await ensureAppOrigin(page);
  await page.evaluate(() => localStorage.clear());
  await page.goto('/login');
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 });
  // Write then rename, so a parallel worker never reads half a file.
  const temp = `${statePath}.${process.pid}.${Date.now()}.tmp`;
  await page.context().storageState({ path: temp });
  renameSync(temp, statePath);
}

/** Open an app path; the dashboard at `/` is the home at every viewport size. */
export async function openAppPath(page: Page, path: string) {
  await page.goto(path);
}

/**
 * Wait for web fonts to settle before a spec MEASURES layout (#713).
 *
 * The app's Inter faces use `font-display: swap`: text is first laid out in the fallback
 * face and re-laid-out when the webfont arrives, so a `boundingBox()` / `getBoundingClientRect()` /
 * `scrollWidth` read in that window can see a different text width than the settled page and flip a
 * result that sits at a column boundary. Call this AFTER the content under test is visible (a face
 * is only requested once text using it is laid out — `document.fonts.ready` resolves immediately
 * when nothing has been requested yet) and BEFORE the first measurement.
 * `scripts/check-e2e-fonts-ready.mjs` fails verify for a geometry-measuring spec that omits it.
 */
export async function waitForFonts(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/**
 * Follow a list preview's "Open full page" link to the record it names.
 *
 * The preview panel slides in from the right for 200 ms (`.drawer-sheet`, index.css). On a busy machine two frames of that
 * slide can show the same position, so Playwright calls the link stable and presses it while it still moves: the press lands
 * on the link, the release beside it, and the browser makes no click. No person is that fast. So this waits for the panel's
 * own slide to end, not for a fixed time, then checks that the record's page opened: the preview repeats the record's title,
 * so a title alone does not prove that.
 */
export async function openFullPage(page: Page, preview: Locator = page.getByRole('dialog')): Promise<void> {
  const link = preview.getByRole('link', { name: 'Open full page', exact: true });
  await expect(link).toBeVisible();
  await expect.poll(() => link.evaluate((el) => {
    const panel = el.closest('[data-drawer-panel]');
    if (!panel) throw new Error('The "Open full page" link is not inside a preview panel');
    return !panel.hasAttribute('data-starting-style') && panel.getAnimations().length === 0;
  }), { message: 'the preview panel finished its slide' }).toBe(true);
  const path = await link.getAttribute('href');
  await link.click();
  await expect(page).toHaveURL((url) => url.pathname === path, { timeout: 15_000 });
}

/** Alias for signIn — used by data-layer e2e specs (AC-4xx). */
export const login = signIn;

/**
 * Pin the interface language WITHOUT a persisted profile write (one shared helper for the
 * English-pinned shell journeys — AC-1201 / AC-AUTH-003 / UIP-002 lineage, #994; same
 * technique as UXS-006).
 *
 * I18nProvider resolves the language ONLY from the signed-in profile (FR-L10N-003), so this
 * rewrites the profile row the AuthProvider reads (`select=*&id=eq.<uid>`) to carry
 * `locale: 'en'`. Read-only + parallel-safe, and immune to another session having drifted the
 * shared local profile's saved locale. Install it BEFORE sign-in/sign-out (signIn/login/goto)
 * so no DOM label ever observes the drifted locale.
 */
export async function pinEnglishLocale(page: Page): Promise<void> {
  await overrideProfile(page, localePatch('en'));
}

/**
 * Robustly pick an option from one of the app's async FK Comboboxes (src/components/ui/Combobox.tsx).
 *
 * The Combobox lazy-loads its options on open: it renders a `combo-loading` skeleton first, and the
 * underlying FK source (e.g. useClientCompanies) can resolve to `[]` then repopulate — so the option
 * `<li>`s are *replaced* during the load→ready transition. A naive
 * `getByRole('listbox').getByRole('option').first().click()` races that transition: Playwright can
 * resolve a `<li>` in the skeleton/empty window, the list then re-renders, and the click lands on a
 * detached node — the selection is silently lost, and the create form then blocks on the
 * "Select a company" validation error with the dialog stuck open. This was the dominant cross-stack
 * flake in the New-deal / Raise-request create flows under the single-DB parallel suite.
 *
 * This helper closes the race deterministically by asserting the REAL goal of the step — the
 * selection landed on the trigger — rather than a proxy. (Note: the listbox closing is NOT a valid
 * oracle: the Combobox also closes on an outside-click, so a click that misses the option closes the
 * list WITHOUT selecting.) It: opens the picker, waits for the loading skeleton to clear and the
 * option list to settle, reads the chosen option's label, clicks it, then asserts the trigger now
 * shows that label. If the click missed (trigger still on its placeholder), it reopens and retries.
 * The journey is unchanged — only the mechanical "wait for the list to settle / confirm the pick"
 * step is made non-flaky.
 *
 * @param scope    the dialog/page scope that contains the combobox trigger
 * @param page     the Page (the listbox is portal-rendered to document.body, outside `scope`)
 * @param name     the combobox's accessible name (its label), e.g. /client company/i
 * @param option   which option to select: a name matcher, or 'first' for the first option
 * @param search   text typed into the popup's search box before picking, as a person does. A long list
 *                 renders only its first 100 matches, so a target further down is never in the DOM until
 *                 the list is narrowed. Pass the option's visible name when the list can be long.
 */
/** A matcher for exactly this text (regex characters in a name or code are literal). */
export const exactly = (text: string): RegExp => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

export async function pickComboboxOption(
  scope: Locator | Page,
  page: Page,
  name: RegExp,
  option: RegExp | 'first' = 'first',
  search?: string,
) {
  const trigger = scope.getByRole('combobox', { name });
  // The unselected trigger shows its placeholder; on a successful select it re-renders to the chosen
  // option's chip. Capturing the placeholder text up front lets us confirm the trigger actually
  // CHANGED (a real selection), which a closed-listbox check cannot (an off-target click closes the
  // list via the outside-click handler WITHOUT selecting — the exact silent miss behind the flake).
  await expect(trigger).toBeVisible({ timeout: 15_000 });
  const placeholder = ((await trigger.textContent()) ?? '').trim();

  for (let attempt = 0; attempt < 3; attempt++) {
    await trigger.click();

    // The portal listbox only renders once the lazy load reaches `ready` (the skeleton is gone).
    // Generous timeout: the FK options come from a real Supabase fetch (useClientCompanies etc.)
    // which can be slow when the single local DB is saturated by the parallel suite — the data
    // does arrive, so we wait it out rather than fail a load that would have succeeded.
    await expect(page.getByTestId('combo-loading')).toHaveCount(0, { timeout: 30_000 });
    const listbox = page.getByRole('listbox');
    await expect(listbox).toBeVisible({ timeout: 30_000 });

    if (search) await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(search);

    const target =
      option === 'first'
        ? listbox.getByRole('option').first()
        : listbox.getByRole('option', { name: option });
    // Wait for the option to be present AND stable (the load→ready re-render has settled) before
    // clicking, so the click can't land on a node that the repopulating list is about to replace.
    await expect(target).toBeVisible({ timeout: 30_000 });
    await target.click();

    // REAL oracle: the selection landed → the trigger's chip is no longer its placeholder AND the
    // picker has closed (a clean select does both; an off-target click only closes the list). Both
    // conditions confirm the onChange committed before the caller submits.
    try {
      await expect(trigger).not.toHaveText(placeholder, { timeout: 5_000 });
      await expect(listbox).toBeHidden({ timeout: 5_000 });
      return; // pick confirmed
    } catch {
      // The click missed the option (list closed without selecting). Reopen and retry.
    }
  }
  throw new Error(`pickComboboxOption: could not confirm a selection on combobox "${name}"`);
}

// -----------------------------------------------------------------------
// Mailpit helpers (auth-production-floor Slice 6, D6). Split into two so
// each spec controls clear-ordering explicitly (mirrors the canonical
// e2e/AC-AUTH-005.spec.ts, which does api.delete(...) BEFORE the
// magic-link trigger, then polls): clear → trigger → poll.
// -----------------------------------------------------------------------

// Mailpit is the Supabase API port plus 3: 54321 -> 54324 in slot 1, 62321 -> 62324 in slot 2, and so on.
export const MAILPIT = `http://127.0.0.1:${process.env.PMO_E2E_SUPABASE_PORT ? Number(process.env.PMO_E2E_SUPABASE_PORT) + 3 : 54324}`;

/** Clear the Mailpit inbox so the next poll reads the freshest message. Call this BEFORE the
 *  send/trigger action (button click / service-role invite), mirroring AC-AUTH-005.spec.ts. */
export async function clearMailpit(): Promise<void> {
  const api = await pwRequest.newContext();
  try {
    const response = await api.delete(`${MAILPIT}/api/v1/messages`);
    expect(response.ok(), `Mailpit clear failed with HTTP ${response.status()}`).toBeTruthy();
  } finally {
    await api.dispose();
  }
}

/** Poll Mailpit for the most recent auth email to `email` and return the first http(s) link in the
 *  body. Does NOT clear the inbox — call clearMailpit() before the trigger action. */
export async function pollMailpitForAuthLink(email: string, timeout = 30_000): Promise<string> {
  const api = await pwRequest.newContext();
  let link: string | null = null;
  try {
    await expect
      .poll(
        async () => {
          const listRes = await api.get(`${MAILPIT}/api/v1/messages`);
          const list = await listRes.json();
          const msg = (list.messages ?? []).find((m: { To: { Address: string }[] }) =>
            m.To?.some((t) => t.Address === email)
          );
          if (!msg) return false;
          const bodyRes = await api.get(`${MAILPIT}/api/v1/message/${msg.ID}`);
          const body = await bodyRes.json();
          const text: string = `${body.Text ?? ''}\n${body.HTML ?? ''}`;
          const match = text.match(/https?:\/\/[^\s"'<>]*(?:verify|token|magiclink|otp|recovery|reset)[^\s"'<>]*/i);
          link = match ? match[0].replace(/&amp;/g, '&') : null;
          return Boolean(link);
        },
        { timeout, intervals: [500, 1000, 1500] }
      )
      .toBeTruthy();
  } finally {
    await api.dispose();
  }
  return link!;
}

/** Click a Sales Pipeline card/row, follow its delayed desktop panel link, and await the canonical record route. */
export async function openPipelineCard(page: Page, dealName: string, within?: Locator) {
  const card = (within ?? page).getByText(dealName).first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  const desktop = (page.viewportSize()?.width ?? 1280) >= 768;
  await expect(async () => {
    if (!new RegExp(`/projects/[0-9a-f-]+(?:$|[?#])`, 'i').test(page.url())) {
      if (desktop) {
        const openDeal = page.getByRole('link', { name: 'Open full page' });
        if (!(await openDeal.isVisible().catch(() => false))) {
          await card.click();
          await expect(openDeal).toBeVisible({ timeout: 5_000 });
        }
        await openDeal.click();
      } else {
        await card.click();
      }
    }
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+/, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
}

// -----------------------------------------------------------------------
// Personal Microsoft 365 card fixtures (read-only: no DB write, edge fn mocked).
// -----------------------------------------------------------------------

/**
 * The seed intentionally leaves `m365_integration` disabled. Entitle THIS page only by rewriting the
 * authenticated `org_features` read — the shared org row is never mutated and the route dies with the
 * page. Call after signIn and before the navigation that must see the card.
 */
export async function grantM365EntitlementFixture(page: Page): Promise<void> {
  await page.route('**/rest/v1/org_features*', async (route) => {
    const response = await route.fetch({ maxRetries: 2 });
    if (!response.ok()) {
      await route.fulfill({ response });
      return;
    }
    const rows = (await response.json()) as Array<{ feature_key?: string; enabled?: boolean }>;
    await route.fulfill({
      response,
      json: [
        ...rows.filter((row) => row.feature_key !== 'm365_integration'),
        { feature_key: 'm365_integration', enabled: true },
      ],
    });
  });
}

/**
 * Answers the personal card's `m365-token-custody` call with a 500 so the card settles on its
 * "status unknown" state (AC-M365-023) instead of depending on whether edge functions are served —
 * they are not, in the ordinary lanes (docs/e2e-parallel-conventions.md). Mocked, so a spec using it
 * stays `read-only`.
 */
export async function stubM365StatusUnavailable(page: Page): Promise<void> {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'POST, OPTIONS',
  };
  await page.route('**/functions/v1/m365-token-custody', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await route.fulfill({
      status: 500,
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'INTERNAL_ERROR', message: 'stubbed' }),
    });
  });
}

/** A project's details (codes, status control, contract lock, linked systems) open from its one header menu. */
export async function openProjectDetails(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Project actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Project details', exact: true }).click();
}

/** Open the project edit form: a button on a deal, a menu item on a running project (its filled action is "Update phases"). */
export async function openProjectEdit(page: Page): Promise<void> {
  const header = page.getByTestId('record-header');
  await header.getByRole('button', { name: 'Project actions', exact: true }).waitFor();
  const edit = header.getByRole('button', { name: 'Edit', exact: true });
  if (await edit.isVisible()) { await edit.click(); return; }
  await header.getByRole('button', { name: 'Project actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
}

/** A purchase's further documents (order, receipt, supplier invoice, payment) are items of its one header menu. */
export async function openPurchaseMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More procurement actions', exact: true }).click();
}

/** Row action on an ERPNext document not in a purchase. Works whether the actions are two buttons or one "Link…" menu. */
export async function clickOrphanAction(page: Page, row: Locator, action: 'Link to purchase' | 'New purchase from this') {
  await expect(row).toBeVisible();
  const direct = row.getByRole('button', { name: new RegExp(`^${action}`) });
  if (await direct.count()) { await direct.first().click(); return; }
  await row.getByRole('button', { name: /^Link\b/ }).click();
  await page.getByRole('menuitem', { name: new RegExp(`^${action}`) }).click();
}

/**
 * Record the order from the purchase page as a person does: tap "Record order", read the confirmation that names the
 * supplier and the amount, and confirm it. Pass `chooseSupplier` when the purchase has no supplier yet: the same dialog asks for it.
 */
export async function recordOrderWithConfirm(page: Page, expectSupplier?: string, chooseSupplier?: RegExp, whileOpen?: () => Promise<void>): Promise<void> {
  await page.getByRole('button', { name: 'Record order' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Record order' });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  if (chooseSupplier) await pickComboboxOption(dialog, page, /^Supplier/, chooseSupplier);
  if (expectSupplier) await expect(dialog).toContainText(expectSupplier);
  await whileOpen?.();
  await dialog.getByRole('button', { name: 'Record order' }).click();
}

/**
 * Choose an option on a field that is a native select on one screen and a searchable picker on another.
 * `nativeLabel` is the option text a native select shows. `pickerText` is the text that names the option in the picker.
 */
export async function chooseOption(
  scope: Locator | Page,
  page: Page,
  name: RegExp,
  nativeLabel: string,
  pickerText: string = nativeLabel,
  search?: string,
) {
  const field = scope.getByRole('combobox', { name }).first();
  await expect(field).toBeVisible({ timeout: 15_000 });
  if ((await field.evaluate((el) => el.tagName)) === 'SELECT') {
    await field.selectOption({ label: nativeLabel });
    return;
  }
  await pickComboboxOption(scope, page, name, exactly(pickerText), search);
}

/** Like chooseOption, for a native select that was set by option value (an id). */
export async function chooseOptionById(
  scope: Locator | Page,
  page: Page,
  name: RegExp,
  value: string,
  pickerText: string,
  search?: string,
) {
  const field = scope.getByRole('combobox', { name }).first();
  await expect(field).toBeVisible({ timeout: 15_000 });
  if ((await field.evaluate((el) => el.tagName)) === 'SELECT') {
    await field.selectOption(value);
    return;
  }
  await pickComboboxOption(scope, page, name, exactly(pickerText), search);
}

/** The phone's one-button section picker, when the project page shows it (below 640 px). */
const projectSectionPicker = (page: Page): Locator => page.getByTestId('project-section-tabs').locator('button[aria-haspopup="dialog"]');

/** Wait for the section navigation, then say whether it is the phone picker: asked before the page has loaded, neither is there. */
async function hasSectionPicker(page: Page): Promise<boolean> {
  await page.getByTestId('project-section-tabs').locator('button[aria-haspopup="dialog"], [role="tab"]').first().waitFor();
  return (await projectSectionPicker(page).count()) > 0;
}

/** Open the phase planner on the Overview: the header's button, or its menu item when another action holds the filled slot. */
export async function openPhasePlanner(page: Page): Promise<void> {
  const done = page.getByRole('region', { name: 'Phase timeline', exact: true }).getByRole('button', { name: 'Done', exact: true });
  const header = page.getByTestId('record-header');
  // The invoice action arrives after its own read and then moves "Update phases" into the menu, so a missed click tries again.
  await expect(async () => {
    const button = page.getByRole('button', { name: 'Update phases', exact: true }).first();
    if (await button.isVisible()) await button.click({ timeout: 2_000 });
    else {
      const item = page.getByRole('menuitem', { name: 'Update phases', exact: true });
      if (!(await item.isVisible())) await header.getByRole('button', { name: 'Project actions', exact: true }).click({ timeout: 2_000 });
      await item.click({ timeout: 2_000 });
    }
    await expect(done).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
}

/** Open a project section the way the width allows: the phone picker sheet when present, the tab otherwise. */
export async function openProjectSection(page: Page, name: RegExp | string): Promise<void> {
  const picker = projectSectionPicker(page);
  if (await hasSectionPicker(page)) {
    await picker.click();
    await page.getByRole('dialog').getByRole('button', { name }).click();
    return;
  }
  await page.getByRole('tab', { name }).click();
}

/** The section is the current one: the picker names it, or its tab is selected. */
export async function expectProjectSectionShown(page: Page, name: RegExp | string): Promise<void> {
  const picker = projectSectionPicker(page);
  if (await hasSectionPicker(page)) {
    // The button also says where the section stands ("1 of 9"), so a pattern that ends at the name must not end there.
    await expect(picker).toHaveText(new RegExp((name instanceof RegExp ? name.source : name).replace(/\$$/, '')));
    return;
  }
  await expect(page.getByRole('tab', { name, selected: true })).toBeVisible();
}
