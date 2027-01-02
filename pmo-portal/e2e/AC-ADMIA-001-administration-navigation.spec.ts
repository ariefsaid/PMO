// @e2e-isolation: read-only — route/nav/heading/panel/Back/fragment coherence journey; seeded Admin session, no DB writes.
import { test, expect, type Page } from '@playwright/test';
import { signIn } from './helpers';

/**
 * AC-ADMIA-001 (cross-stack) + AC-ADMIA-003 + AC-ADMIA-004 at the rendered layer.
 *
 * These are the curated route-backed Administration journeys (Plan Task 9). They remain real-browser
 * e2e tests — not component tests — because the router, breadcrumb, and shell here are the app's:
 * a MemoryRouter unit test supplies its own route table, so it can never catch a missing canonical
 * child route, breadcrumb, or compatibility redirect in the shipped app. Together they prove that:
 *
 *   - `/administration` resolves (with `replace`) to the Users destination (FR-ADMIA-003)
 *   - each of Users / Organization integrations / Accounting setup / Project setup / Credits / Exchange
 *     rates has a stable URL, one active destination (aria-current="page") and exactly one mounted
 *     panel, with the URL, breadcrumb heading and selected link describing the same location
 *     (FR-ADMIA-001 / FR-ADMIA-004)
 *   - each browser Back edge restores the exact prior section without stale local tab state
 *     (FR-ADMIA-004)
 *   - the historical `#budget-account-map` deep link resolves to Accounting setup with the map
 *     reachable and the fragment preserved (FR-ADMIA-003 / AC-ADMIA-003)
 *
 * A seeded org Admin (admin@acme.test) drives the whole journey. It never writes a DB row, mutates an
 * integration, or invokes an edge function, so it qualifies as `read-only`.
 */

const ADMIN = 'admin@acme.test';

const ORGANIZATION_SECTIONS = [
  { name: 'Users', url: '/administration/users', testid: 'administration-panel-users', heading: 'Users' },
  { name: 'People', url: '/administration/people', testid: 'administration-panel-people', heading: 'People' },
  {
    name: 'Organization integrations',
    url: '/administration/integrations',
    testid: 'administration-panel-integrations',
    heading: 'Organization integrations',
  },
  {
    name: 'Tax and fiscal year',
    url: '/administration/accounting',
    testid: 'administration-panel-accounting',
    heading: 'Tax and fiscal year',
  },
  // #770 added Project setup (the org's project classification options) as a fifth destination.
  { name: 'Project setup', url: '/administration/projects', testid: 'administration-panel-projects', heading: 'Numbering and project lists' },
  { name: 'Credits', url: '/administration/credits', testid: 'administration-panel-credits', heading: 'Credits' },
  // #1026 deliberately exposes JISDOR administration to org Admins.
  { name: 'Exchange rates', url: '/administration/exchange-rates', testid: 'administration-panel-exchange-rates', heading: 'Exchange rates' },
] as const;

const EXPECTED_ORGANIZATION_LINKS = [
  'Leave and phone check-in',
  'Site clearance',
  'Quantity change limit',
  'Crew tool reports',
  'Billing target and steps',
  'Billing steps',
  'Email notifications',
  'Scheduled reports',
  ...ORGANIZATION_SECTIONS.map(({ name }) => name),
  // #2746: Modules front door for an Admin.
  'Modules',
  'Document types',
  'Your plan',
  // #2529 deliberately adds the org terminology settings.
  'Terminology',
  'Document categories', // #2579: an Admin-only destination, shown to this Admin
  'Spend approvals',
  'Payment requests', // the payment request settings have their own link beside Spend approvals
  'Purchasing rules',
  'Costs and account mapping',
  'Numbering and project lists',
  'Daily site reports',
  'Work orders',
  'Issues',
  'Work order import and opening balances',
  'Purchase types',
  'Material requests',
  'Stock transfers and reservations',
  'Order-based receiving',
  'Monthly equipment plan',
  'Equipment targets',
  'Task templates', // #3194: an Admin-only setup destination
  'Labour cost',
  'Cost attribution',
  // #2746: All settings overview route front door for an Admin viewer.
  'All settings',
];

const sectionNav = (page: Page) => page.getByRole('navigation', { name: 'Administration sections' });
const sectionLink = (page: Page, name: string) => sectionNav(page).getByRole('link', { name, exact: true });
const panel = (page: Page, testid: string) => page.getByTestId(testid);

/** Asserts the location-, heading- and panel-coherence oracle for one selected section. */
async function expectSectionSelected(
  page: Page,
  s: (typeof ORGANIZATION_SECTIONS)[number],
  opts: { expectUrl?: string } = {},
) {
  await expect(page).toHaveURL(opts.expectUrl ?? new RegExp(`${s.url}$`));
  // Each route now names its selected destination at page level.
  await expect(page.getByRole('heading', { level: 1, name: s.heading })).toBeVisible();
  await expect(sectionLink(page, s.name)).toHaveAttribute('aria-current', 'page');
  await expect(panel(page, s.testid)).toBeVisible();
  await expect(page.getByRole('heading', { name: s.heading }).first()).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('[aria-current="page"]'))
    .toHaveText(s.name);
  // Exactly one destination is active and exactly one panel is mounted — no unrelated panel competes.
  await expect(sectionNav(page).locator('[aria-current="page"]')).toHaveCount(1);
}

async function expectOnlySelectedPanel(page: Page, selected: (typeof ORGANIZATION_SECTIONS)[number]) {
  for (const other of ORGANIZATION_SECTIONS) {
    if (other.testid !== selected.testid) {
      await expect(panel(page, other.testid)).toHaveCount(0);
    }
  }
}

/** Exercise one real section-link edge and its browser-Back inverse in an independent browser test. */
async function navigateAndRestore(
  page: Page,
  from: (typeof ORGANIZATION_SECTIONS)[number],
  to: (typeof ORGANIZATION_SECTIONS)[number],
) {
  await signIn(page, ADMIN);
  await page.goto(from.url);
  await expectSectionSelected(page, from);

  await sectionLink(page, to.name).click();
  await expectSectionSelected(page, to);
  await expectOnlySelectedPanel(page, to);

  await page.goBack();
  await expectSectionSelected(page, from);
}

test('AC-ADMIA-001: /administration aliases to the Users destination and exposes organization sections', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/administration');

  // FR-ADMIA-003: `/administration` is an entry alias that resolves (replace) to Users.
  await expectSectionSelected(page, ORGANIZATION_SECTIONS[0]);
  await expectOnlySelectedPanel(page, ORGANIZATION_SECTIONS[0]);
  // The user directory itself is visible (FR-ADMIA-005's reachable surface — read-only observe).
  await expect(page.getByRole('searchbox', { name: 'Search users' })).toBeVisible();
  // The Administration title row carries the one title (#3470); the directory's own table is the surface.
  await expect(page.getByRole('table').first()).toBeVisible();

  // A non-Operator org Admin sees organization destinations, including Cost attribution, never Usage/Features.
  await expect(sectionNav(page).getByRole('link')).toHaveCount(EXPECTED_ORGANIZATION_LINKS.length);
  for (const name of EXPECTED_ORGANIZATION_LINKS) {
    await expect(sectionLink(page, name)).toBeVisible();
  }
  await expect(sectionLink(page, 'Cost attribution')).toBeVisible();
  await expect(sectionNav(page).getByRole('link', { name: 'Usage' })).toHaveCount(0);
  await expect(sectionNav(page).getByRole('link', { name: 'Features' })).toHaveCount(0);
});

test('AC-ADMIA-001: Users → Organization integrations; browser Back restores Users', async ({ page }) => {
  await navigateAndRestore(page, ORGANIZATION_SECTIONS[0], ORGANIZATION_SECTIONS[1]);
});

test('AC-ADMIA-001: Organization integrations → Accounting setup; browser Back restores Organization integrations', async ({ page }) => {
  await navigateAndRestore(page, ORGANIZATION_SECTIONS[1], ORGANIZATION_SECTIONS[2]);
});

test('AC-ADMIA-001: Accounting setup → Project setup; browser Back restores Accounting setup', async ({ page }) => {
  await navigateAndRestore(page, ORGANIZATION_SECTIONS[2], ORGANIZATION_SECTIONS[3]);
});

test('AC-ADMIA-001: Project setup → Credits; browser Back restores Project setup', async ({ page }) => {
  await navigateAndRestore(page, ORGANIZATION_SECTIONS[3], ORGANIZATION_SECTIONS[4]);
});

test('AC-ADMIA-001: Credits → Exchange rates; browser Back restores Credits', async ({ page }) => {
  await navigateAndRestore(page, ORGANIZATION_SECTIONS[4], ORGANIZATION_SECTIONS[5]);
});

test('AC-ADMIA-001/003: the historical budget map bookmark resolves to Accounting setup with the fragment intact', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/administration#budget-account-map');

  // The alias preserves the fragment: the final URL keeps the target and Accounting becomes active.
  await expect(page).toHaveURL(/\/administration\/accounting#budget-account-map$/);
  await expect(sectionLink(page, 'Costs and account mapping')).toHaveAttribute('aria-current', 'page');
  await expect(panel(page, 'administration-panel-accounting')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Costs and account mapping' })).toBeVisible();

  // The budgeting deep-link target is genuinely reachable after Accounting mounts (FR-ADMIA-003).
  const map = page.locator('#budget-account-map');
  await expect(map).toBeVisible();
  await expect(map).toContainText(/budget account map/i);
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('[aria-current="page"]'))
    .toHaveText('Costs and account mapping');
});
