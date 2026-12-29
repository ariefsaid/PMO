// jest-dom matchers are DOM-only, so the node project skips them (64 ms per file, measured 2026-12-07).
// jest-axe is NOT loaded here (86 ms per file): a suite that calls toHaveNoViolations imports
// 'jest-axe/extend-expect' itself.
if (typeof window !== 'undefined') await import('@testing-library/jest-dom/vitest');
import { createElement } from 'react';
import { afterAll, afterEach, beforeEach, vi } from 'vitest';
import { setHidePricesActive, setPricesHidden } from '@/src/lib/priceReadPath';
import { assertNodeMajor } from './nodeMajorGuard';
import { duplicateSectionPage } from './sectionRowGuard';

assertNodeMajor(process.versions.node);

// Every mounted page gets the section-row guard, including pages outside a named sweep.
let sectionObserver: MutationObserver | undefined;
let duplicateSectionSeen = false;
beforeEach(() => {
  duplicateSectionSeen = false;
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
  const inspect = () => { if (duplicateSectionPage(document)) duplicateSectionSeen = true; };
  sectionObserver = new MutationObserver(inspect);
  sectionObserver.observe(document.body, { childList: true, subtree: true });
});
afterEach(() => {
  if (typeof document !== 'undefined' && duplicateSectionPage(document)) duplicateSectionSeen = true;
  sectionObserver?.disconnect();
  sectionObserver = undefined;
  if (duplicateSectionSeen) throw new Error('A page rendered more than one section navigation row');
});

// #1128: the app starts with price visibility unresolved (hidden) until the shell's sync hears the server. Suites render
// screens without that shell, so each test starts as if the server answered "the organisation does not hide prices", the
// state these suites assumed before the three-state store. Only the test environment's start changes; the app's own
// default and the server's masking are untouched. Suites about hiding, loading or failure seed that state themselves.
beforeEach(() => { setHidePricesActive(false); setPricesHidden(false, true); });

// Projects page suites predating the collection-money query intentionally render
// without a QueryClient. Their concerns are independent of this new read seam;
// dedicated collection-hook and Projects behavior tests exercise the real hook.
vi.mock('@/src/hooks/useProjectsMoneyCollection', () => ({
  useProjectsMoneyCollection: () => ({ data: undefined, isPending: true, isError: false }),
}));

// The org default-library card reads auth + a Microsoft connection query that the many Integrations
// view suites do not provide (and which they do not test). Its own suite un-mocks it with
// `vi.unmock`; the view suites need only to know it is mounted on the page.
// Same for the budget evidence panel (it needs a QueryClient + auth the page suites do not provide);
// ProjectBudget.test.tsx asserts the mount through this stub's data attributes.
vi.mock('@/src/components/m365/BudgetDocumentLinks', () => ({
  BudgetDocumentLinks: ({ versionId, status }: { versionId: string; status: string }) =>
    createElement('div', { 'data-testid': 'budget-evidence-mount', 'data-version': versionId, 'data-status': status }),
}));
vi.mock('@/src/components/integrations/M365DefaultLibraryCard', () => ({
  M365DefaultLibraryCard: () => createElement('div', { 'data-testid': 'm365-default-library-stub' }),
}));
// The org Microsoft app card (#1017) reads its own query; its suite un-mocks it.
vi.mock('@/src/components/integrations/M365AppRegistrationCard', () => ({
  M365AppRegistrationCard: () => createElement('div', { 'data-testid': 'm365-app-registration-stub' }),
}));

// #2517: the work-order / discipline pickers read their own queries (work orders, disciplines) and auth, which the
// page suites (timesheets, procurement, stock, equipment) do not provide. CostAttributionFields.test.tsx unmocks and
// proves them; the page suites need only know they are mounted.
vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({
  CostAttributionFields: ({ idPrefix }: { idPrefix?: string }) => createElement('div', { 'data-testid': 'cost-attribution-stub', 'data-prefix': idPrefix }),
}));

// The supplier-bill form's hold note reads the purchase rules and the three-way-match setting (auth + queries), which the
// record-capture suites do not provide. BillHoldNotice.test.tsx unmocks and proves it.
vi.mock('@/pages/procurement/BillHoldNotice', () => ({
  BillHoldNotice: () => createElement('div', { 'data-testid': 'bill-hold-stub' }),
}));

// #2732: the claim's work-order card reads its own queries (work orders, disciplines) and needs a query client, which the
// ExpenseClaimDetail suites do not provide. ExpenseAttributionCard.test.tsx unmocks and proves it.
vi.mock('@/pages/expenses/ExpenseAttributionCard', () => ({
  ExpenseAttributionCard: () => createElement('div', { 'data-testid': 'expense-attribution-stub' }),
}));

// #2519: the plan-vs-actual card reads its own queries (work-order money, disciplines) and auth, which the contract-area
// suites (WorkOrdersTab.*) do not provide. WorkOrderPlanVsActual.test.tsx unmocks and proves it.
vi.mock('@/pages/project-detail/WorkOrderPlanVsActual', () => ({
  default: ({ projectId }: { projectId: string }) => createElement('div', { 'data-testid': 'wo-plan-vs-actual-stub', 'data-project': projectId }),
}));

// #2669: profit per discipline and the contract-line discipline field read their own queries (setting, revenue, auth),
// which the contract-area suites do not provide; both render nothing while the setting is off. Their own tests unmock them.
vi.mock('@/pages/project-detail/DisciplineProfit', () => ({ default: () => null }));
vi.mock('@/pages/project-detail/EarnedBilledProfit', () => ({ default: () => null })); // #2733
vi.mock('@/pages/ManagementPackEarned', () => ({ default: () => null })); // #2733
vi.mock('@/src/hooks/useManagementPackEarned', () => ({ useManagementPackEarned: vi.fn(() => ({})) })); // its reads belong to the table
vi.mock('@/pages/project-detail/BoqDisciplinePicker', () => ({ default: () => null }));
vi.mock('@/pages/admin/OrgDisciplineProfit', () => ({ default: () => null }));

// #2058: the purchase's approval chain reads whether approval goes by amount tier, which the approval and procurement page
// suites do not provide a query client for. Default: tiers are off. usePurchaseTier.test.tsx unmocks and proves it.
vi.mock('@/src/hooks/usePurchaseTier', () => ({
  usePurchaseTierReads: () => ({ tiersOn: false, approvers: [], pending: false, error: false, refetch: () => {} }),
}));

// #2622: the purchase ledger reads the organisation's three-way match and each bill's match, which the procurement page
// suites (ProcurementDetails.*) do not provide a query client for. Default: the match is off. ProcurementLedger.threeWayMatch
// and BillMatchDrawer tests mock it with their own states.
vi.mock('@/src/hooks/useThreeWayMatch', () => ({
  useThreeWayMatchOn: () => ({ on: false, query: { data: null, isPending: false, isError: false } }),
  useBillMatches: (ids: readonly string[]) => ids.map(() => ({ data: undefined, isPending: false, isError: false, refetch: () => Promise.resolve() })),
  useApproveBillMatchException: () => ({ mutateAsync: () => Promise.reject(new Error('not mocked')), isPending: false }),
}));

// #2688: the purchase-order print action reads the org's print setting, which the procurement page/ledger suites do not
// provide a query client (or an authenticated session) for. Default: printing off, as for an org that never turned it on.
// The hook's own suite and the settings-section suite unmock it; the print-action tests register their own value.
vi.mock('@/src/hooks/usePurchaseOrderSettings', () => import('@/pages/__tests__/helpers/purchaseOrderSettingsMock'));

// roles-that-decide: the ordering-by-built-in-role gate is a query the procurement, rail and shell suites do not provide a client
// for. Default: no ordering role (an organisation that named none). The hook's suite and the settings-section suite unmock it.
vi.mock('@/src/hooks/useOrderJobRoles', () => ({
  ORDER_JOB_ROLES_KEY: 'order-job-roles',
  MAY_ORDER_PURCHASES_KEY: 'may-order-purchases',
  useMayOrderPurchases: () => false,
  useOrderJobRoles: () => ({ data: [], isPending: false, isError: false, refetch: () => Promise.resolve() }),
  useOrderJobRolesMutation: () => ({ mutateAsync: async () => [], isPending: false }),
}));

// 2290: the site-report validator job-role list is read on SiteReports and SiteReportDetail, whose existing suites render without a QueryClient.
vi.mock('@/src/hooks/useDailyReportValidateRoles', () => ({
  DAILY_REPORT_VALIDATE_ROLES_KEY: 'daily-report-validate-roles',
  useDailyReportValidateRoles: () => ({ data: [], isPending: false, isError: false, refetch: () => Promise.resolve() }),
  useSaveDailyReportValidateRoles: () => ({ mutateAsync: async () => [], isPending: false }),
}));

// The Odoo section reads its own queries (connection, companies, ownership) that the Integrations view suites do not
// provide. Its parts have their own suites; the view suites need only know it is mounted.
vi.mock('@/src/components/integrations/odoo/OdooIntegrationSection', () => ({
  OdooIntegrationSection: () => createElement('div', { 'data-testid': 'odoo-section-stub' }),
}));

// Background route preloads (App.tsx `preloadForPath`, fired by the shell on every route entry) start
// real chunk imports that no test awaits. A whole-App test can end with one still in flight; jsdom is
// then torn down under it and the import rejects with an EnvironmentTeardownError nobody handles,
// failing an otherwise green run (#2408). `lazyWithPreload` must keep rethrowing a failed preload (the
// stale-chunk reload guard reads it), so the fix is here: every `preload()` in every file is tracked
// and `afterAll` waits (bounded, and swallowing the outcome) for the ones still pending, so the
// import settles inside the environment. The wrapper hands back the same memoized promise, so
// lazyWithPreload's own contract is unchanged.
const pendingPreloads = vi.hoisted(() => new Set<Promise<unknown>>());
vi.mock('@/src/lib/lazyWithPreload', async (importActual) => {
  const actual = await importActual<typeof import('@/src/lib/lazyWithPreload')>();
  return {
    ...actual,
    lazyWithPreload: ((factory) => {
      const lazy = actual.lazyWithPreload(factory);
      const preload = lazy.preload;
      lazy.preload = () => {
        const started = preload();
        pendingPreloads.add(started);
        return started;
      };
      return lazy;
    }) as typeof actual.lazyWithPreload,
  };
});
afterAll(async () => {
  if (pendingPreloads.size === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const bound = new Promise((resolve) => { timer = setTimeout(resolve, 10_000); });
  await Promise.race([Promise.allSettled([...pendingPreloads]), bound]);
  clearTimeout(timer);
  pendingPreloads.clear();
});

// Some local Node/Vitest combinations expose jsdom but do not install a usable
// localStorage global. Several app primitives persist per-device UI prefs, so
// unit tests need a Storage-compatible shim when the environment lacks one.
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

if (typeof window !== 'undefined') {
  let storage: Storage | undefined;
  try {
    storage = window.localStorage;
  } catch {
    storage = undefined;
  }

  if (!storage) {
    storage = createMemoryStorage();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: storage,
    });
  }

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: storage,
  });
}

// jsdom implements no layout/scroll APIs. Element.scrollIntoView is used by
// keyboard-driven list components (e.g. Combobox active-option tracking); shim
// it as a no-op so production code can call it and tests can spy on it.
if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function scrollIntoView() {};
}

// Base UI's ScrollArea viewport schedules a getAnimations() call after mount,
// but jsdom has no Web Animations API. Expose an empty result only on Base UI
// viewports (their data-id ends with "-viewport") so popup lifecycle checks
// still see no getAnimations method and finish synchronously.
if (typeof Element !== 'undefined' && !Element.prototype.getAnimations) {
  const noScrollAreaAnimations = () => [] as Animation[];
  const getScrollAreaAnimations = function (this: Element) {
    return this.getAttribute('data-id')?.endsWith('-viewport')
      ? noScrollAreaAnimations
      : undefined;
  };

  Object.defineProperty(Element.prototype, 'getAnimations', {
    configurable: true,
    get: getScrollAreaAnimations,
  });
}

// Same class of gap: BlockNote's side menu (MinutesEditor) calls
// `document.elementsFromPoint` from its capture-phase mousemove handler, and
// jsdom has no implementation. Until 2026-10-31 the suite got axe-core's
// polyfill as an invisible side effect of the global `jest-axe/extend-expect`
// import (removed for speed — it cost ~72 ms/file). An empty result is the
// faithful jsdom answer — axe's own polyfill also resolves to [] here, because
// jsdom's elementFromPoint does no layout — and sends BlockNote down its
// existing menu-hide path, exactly as before.
if (typeof document !== 'undefined' && !document.elementsFromPoint) {
  document.elementsFromPoint = () => [];
}

// jsdom has no `window.matchMedia`. The DataTable (and other responsive
// primitives via useIsDesktop) read it synchronously at first paint to pick the
// single render branch. Default the mock to DESKTOP — `matches: true` for the
// `(min-width: 768px)` query — so every test renders the desktop `<table>`
// branch by default (a single DOM copy of each cell, matching how the suite was
// originally written). Tests that need the mobile card branch override this with
// a per-test stub (see DataTable.mobile.test.tsx).
//
// addEventListener/removeEventListener are no-op stubs: jsdom never changes the
// viewport mid-test, so the change-listener never fires. Hooks/tests that want
// to exercise the change path stub matchMedia themselves (e.g.
// usePrefersReducedMotion.test.ts) and restore it afterwards.
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = (query: string): MediaQueryList =>
    ({
      // Return true for any min-width query with a value ≤ the default desktop viewport
    // (≥768px queries all pass in a desktop jsdom context). The 1440 cap matches the
    // AssistantPanel 1024px threshold and any other responsive breakpoint we use.
    matches: (() => {
      const m = /min-width:\s*(\d+)px/.exec(query);
      return m ? parseInt(m[1], 10) <= 1440 : false;
    })(),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

// ADR-0042 §4: build-time version identity (`vite.config.ts` `define`). Vite's
// `define` replacement does NOT run under Vitest, so the bare `__*__` tokens
// referenced at module-eval in `src/lib/version.ts` would throw ReferenceError
// in any test that transitively imports it (AppShell/LoginPage render
// <AppVersion>). Default them here so the broader suite stays green; the
// dedicated `version.test.ts` / `AppVersion.test.tsx` override per-test via
// `vi.stubGlobal` + `vi.resetModules` + a fresh dynamic import.
(globalThis as Record<string, unknown>).__APP_VERSION__ ??= '0.0.0-test';
(globalThis as Record<string, unknown>).__GIT_SHA__ ??= 'testsha';
(globalThis as Record<string, unknown>).__BUILD_TIME__ ??= '1970-01-01T00:00:00.000Z';

// ── i18next test instance (M12, #526 review) ───────────────────────────────
// Without an initialised instance, react-i18next's notReady `t` returns the default string and
// SILENTLY DROPS the options bag — `t('k', 'Share with {{name}}', { name })` rendered the literal
// braces in every unit test, which is why interpolated keys were banned (the Companies.tsx notes)
// and values were string-concatenated instead. Initialising a minimal synchronous instance here
// makes `t` behave in tests as it does at runtime: a missing key resolves to its defaultValue WITH
// interpolation applied. Resources stay empty on purpose — the suite asserts the English source
// strings the call sites carry, never a catalogue (catalogues are fetched JSON, FR-L10N-043); the exception is `refusals`, whose sentences live only in the catalogue.
import i18nextTest from 'i18next';
import { initReactI18next } from 'react-i18next';
import refusalsEn from '../public/locales/en/refusals.json';
import refusalsId from '../public/locales/id/refusals.json';

void i18nextTest.use(initReactI18next).init({
  lng: 'en',
  fallbackLng: 'en',
  // refusals: the one catalogue whose sentences have no inline default. `id` carries it too, so a language with any
  // resource still resolves to itself (i18next's `resolvedLanguage` skips a language that holds none).
  resources: { en: { common: {}, refusals: refusalsEn }, id: { refusals: refusalsId } },
  defaultNS: 'common',
  initImmediate: false, // synchronous init — no async gap before the first render
  interpolation: { escapeValue: false }, // React escapes; double-escaping corrupts "D&B" etc.
});

// ── Locale pin (AC-L10N-061) ───────────────────────────────────────────────
// Every formatter in src/lib/format.ts now reads the resolved locale out of a module holder, so
// without an explicit pin the suite would certify whatever locale the holder happened to be left
// in. 53 test files assert `$`-shaped money and several assert "Mon D, YYYY" dates; pinned here so
// those assertions state a CHOSEN locale rather than inheriting one — an unpinned suite either goes
// red for the wrong reason or, worse, stays green while proving nothing.
//
// `afterEach` restores it so a test that switches locale to exercise `id` cannot leak that choice
// into the next file's money assertions.
import { setActiveLocale } from '@/src/lib/locale/activeLocale';

const TEST_LOCALE = { locale: 'en', numberLocale: 'en-US', timezone: 'UTC' };
setActiveLocale(TEST_LOCALE);
afterEach(() => {
  setActiveLocale(TEST_LOCALE);
});

// jsdom has no ResizeObserver; the ReUI gantt measures its viewport with one. A no-op is enough:
// jsdom reports zero sizes either way.
if (typeof window !== 'undefined' && !('ResizeObserver' in window)) {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// Base UI opens a Menu on the frame after the pointer-down, so a bare `await userEvent.click(trigger)`
// returns before the popup exists. Wait for the trigger's aria-expanded to flip so tests keep reading
// as the user's journey; closing and non-flipping clicks time out quietly (nothing to wait for).
type Click = (element: Element, ...rest: never[]) => Promise<void>;
if (typeof document !== 'undefined') {
  const userEvent = (await import('@testing-library/user-event')).default as unknown as {
    click: Click;
    setup: (...args: unknown[]) => { click: Click };
  };
  const { waitFor } = await import('@testing-library/react');
  const waitForMenu = (click: Click): Click => async (element, ...rest) => {
    const trigger = element instanceof Element ? element.closest('[aria-haspopup="menu"]') : null;
    const wasClosed = trigger?.getAttribute('aria-expanded') === 'false';
    await click(element, ...rest);
    if (trigger && wasClosed) {
      await waitFor(() => {
        if (trigger.isConnected && trigger.getAttribute('aria-expanded') === 'true' && !document.querySelector('[role="menu"]')) throw new Error('popup not mounted');
        if (trigger.isConnected && trigger.getAttribute('aria-expanded') !== 'true') throw new Error('menu not open yet');
      }, { timeout: 500 }).catch(() => undefined);
    }
  };
  userEvent.click = waitForMenu(userEvent.click.bind(userEvent));
  const setup = userEvent.setup.bind(userEvent);
  userEvent.setup = (...args) => {
    const instance = setup(...args);
    instance.click = waitForMenu(instance.click.bind(instance));
    return instance;
  };
}

// fix-waiting: the two database reads behind the shared waiting list are held idle by default, so a test of one screen sees only the
// kinds it feeds. A test of the list itself (or of a kind that needs them) overrides this with its own vi.mock of the module.
// The module's two cache-key builders are part of that same public contract: screens seed their QueryClient through them. They are
// pure derivations, so this factory carries their exact signatures/tuples instead of loading the module's auth/provider/DAL imports.
// Keep in step with useWaitingDecisions.ts:7-8.
vi.mock('@/src/hooks/useWaitingDecisions', () => ({
  waitingDecisionsKey: (orgId: string | undefined, userId: string | undefined) =>
    ['waiting-decisions', orgId, userId] as const,
  decisionStandingKey: (orgId: string | undefined, userId: string | undefined) =>
    ['decision-standing', orgId, userId] as const,
  useDatabaseWaiting: () => ({ data: [], isPending: false, isError: false, refetch: () => undefined }),
  useDecisionStanding: () => ({ data: false, isPending: false, isError: false }),
}));

vi.mock('@/src/hooks/usePurchaseCaseRead', () => ({ usePurchaseCaseRead: () => false }));

// M8: Projects and Dashboard suites predating work-in-hand summary cards render without a QueryClient or mocked work-in-hand read.
// Dedicated tests (useWorkInHand.test.tsx, WorkInHand.test.tsx, WorkInHandSummary.test.tsx) unmock or override this.
vi.mock('@/src/hooks/useWorkInHand', () => ({
  WORK_IN_HAND_KEY: 'work-in-hand',
  WORK_IN_HAND_CAPACITY_KEY: 'work-in-hand-capacity',
  useWorkInHand: () => ({ rows: [], facts: undefined, isLoading: false, isError: false, isSuccess: false, error: null, refetch: () => Promise.resolve() }),
  useWorkInHandCapacity: () => ({ data: undefined, isLoading: false, isError: false, isSuccess: false, refetch: () => Promise.resolve() }),
  useSetWorkInHandCapacity: () => ({ mutateAsync: async () => undefined, isPending: false }),
}));

// A long list draws its first rows, then the rest when the browser has time. In a unit test that second step depends on how
// busy the machine is, so lists draw whole here. The step has its own test (useFirstRows.test.tsx), which undoes this.
vi.mock('@/src/hooks/useFirstRows', () => ({ FIRST_TABLE_ROWS: 16, firstTableRows: () => 16, useFirstRows: (total: number) => total }));
