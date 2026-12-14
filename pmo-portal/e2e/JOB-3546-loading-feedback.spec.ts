// @e2e-isolation: read-only — delayed reads and failures are confined to the current browser.
import { expect, test, type Page, type Route } from '@playwright/test';
import { signIn } from './helpers';

const project = '/projects/41000000-0000-0000-0000-000000000001';
test.use({ serviceWorkers: 'block', contextOptions: { reducedMotion: 'reduce' } });

async function hold(page: Page, pattern: RegExp, respond = (route: Route) => route.continue()) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let count = 0;
  // Keep the handler alive until release. Later matching reads use the same response
  // immediately, including requests started as a result of the first response.
  await page.route(pattern, async (route) => {
    count += 1;
    await gate;
    await respond(route);
  });
  return { started: () => expect.poll(() => count).toBeGreaterThan(0), release };
}

test('a slow Home and a held Projects chunk leave the rail usable by keyboard', async ({ page }) => {
  const home = await hold(page, /\/rpc\/get_executive_dashboard\b/);
  const code = await hold(page, /\/Projects(?:-[\w-]+\.js|\.tsx)(?:\?|$)/);
  await signIn(page, 'admin@acme.test');
  await home.started();
  const figures = page.locator('main [data-company-role]');
  await expect(figures).toHaveAttribute('data-first-content', 'pending');
  const projects = page.locator('nav a[href="/projects"]:visible').first();
  await projects.press('Enter');
  await code.started();
  const progress = page.locator('[data-loading-feedback="navigation"]');
  await expect(progress).toBeVisible();
  const loadingPage = page.getByRole('status', { name: 'Loading page' });
  await expect(loadingPage).toHaveCount(1);
  await expect(loadingPage).toBeVisible();
  await expect(projects).toBeFocused();
  await page.goBack();
  await expect(progress).toHaveCount(0);
  code.release();
  home.release();
  await expect(figures).toHaveAttribute('data-first-content', 'ready');
  await expect(page).toHaveURL(/\/$/);
  await expect(progress).toHaveCount(0);
});

test('the list holds its shape until the server returns an empty page', async ({ page }) => {
  await signIn(page, 'pm@acme.test');
  const projects = /\/rest\/v1\/projects\?/;
  const held = await hold(page, projects, (route) => route.fulfill({ json: [] }));
  await page.goto('/projects');
  await held.started();
  await expect(page.getByTestId('projects-loading')).toBeVisible();
  await expect(page.getByText('No projects yet')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /new project/i })).toBeEnabled();
  held.release();
  await expect(page.getByText('No projects yet')).toBeVisible();
  await expect(page.getByTestId('projects-loading')).toHaveCount(0);
});

test('a phone Activity link retries only the failed read inside the drawer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'pm@acme.test');
  const history = /\/rpc\/list_record_history\b/;
  const held = await hold(page, history, (route) =>
    route.fulfill({ status: 403, json: { code: '42501', message: 'Unavailable' } }));
  await page.goto(project + '/activity');
  await held.started();
  const drawer = page.getByRole('dialog', { name: 'Activity' });
  const rows = drawer.getByTestId('record-history');
  await expect(rows).toHaveAttribute('data-first-content', 'pending');
  await expect(rows.locator('[data-loading-feedback="section"]')).toBeVisible();
  held.release();
  await expect(rows).toHaveAttribute('data-first-content', 'error');
  await page.route(history, (route) => route.fulfill({ json: [] }));
  await rows.getByRole('button', { name: 'Retry' }).click();
  await expect(rows.getByText('No changes recorded yet')).toBeVisible();
  await expect(rows).toHaveAttribute('data-first-content', 'ready');
  await expect(rows.locator('[data-loading-feedback]')).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Comments', exact: true }).click();
  await expect(drawer.getByTestId('comments-section')).toBeVisible();
});

test('a delayed Overview leaves the project header and Tasks tab available', async ({ page }) => {
  await signIn(page, 'pm@acme.test');
  const overview = await hold(page, /\/rpc\/get_project_overview_read\b/);
  await page.goto(project + '/overview');
  await overview.started();
  await expect(page.getByTestId('project-detail-panel-loading')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Meridian Steelworks 4.2 MW Rooftop PV' })).toBeVisible();
  const tasks = page.getByRole('tab', { name: /^Tasks/ });
  await tasks.press('Enter');
  await expect(tasks).toHaveAttribute('aria-selected', 'true');
  overview.release();
  await expect(page.getByTestId('project-detail-panel-loading')).toHaveCount(0);
  await expect(tasks).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/\/tasks$/);
});

test('a keyboard refresh keeps the current Home figure and focus while the new answer is pending', async ({ page }) => {
  await signIn(page, 'admin@acme.test');
  const dashboard = page.locator('main [data-company-role]');
  await expect(dashboard).toHaveAttribute('data-first-content', 'ready');
  const tile = dashboard.locator('[data-kpi-tile]').filter({ hasText: 'Contract on hand' }).first();
  await expect(tile).toContainText(/\d+ with a signed contract/);
  const current = await tile.innerText();
  const pending = await hold(page, /\/rpc\/get_executive_dashboard\b/);
  const refresh = dashboard.getByRole('button', { name: /^Refresh( dashboard)?$/ });
  await refresh.press('Enter');
  await pending.started();
  const updating = dashboard.getByRole('status').filter({ hasText: 'Updating…' });
  await expect(updating).toBeVisible();
  await expect(refresh).toBeFocused();
  await expect(tile).toHaveText(current, { useInnerText: true });
  await expect(dashboard).toHaveAttribute('data-first-content', 'ready');
  pending.release();
  await expect(updating).toHaveCount(0);
  await expect(refresh).toBeFocused();
});
