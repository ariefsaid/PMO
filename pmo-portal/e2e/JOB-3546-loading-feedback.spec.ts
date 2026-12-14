// @e2e-isolation: read-only — delayed reads and failures are confined to the current browser.
import { expect, test, type Page, type Route } from '@playwright/test';
import { signIn } from './helpers';

const project = '/projects/41000000-0000-0000-0000-000000000001';
test.use({ serviceWorkers: 'block', contextOptions: { reducedMotion: 'reduce' } });

async function hold(page: Page, pattern: RegExp) {
  const requests: Route[] = [];
  const collect = (route: Route) => { requests.push(route); };
  await page.route(pattern, collect);
  return {
    started: () => expect.poll(() => requests.length).toBeGreaterThan(0),
    release: async () => {
      await page.unroute(pattern, collect);
      await Promise.all(requests.map((request) => request.continue()));
    },
  };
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
  await expect(projects).toBeFocused();
  await page.goBack();
  await expect(progress).toHaveCount(0);
  await code.release();
  await home.release();
  await expect(figures).toHaveAttribute('data-first-content', 'ready');
  await expect(page).toHaveURL(/\/$/);
  await expect(progress).toHaveCount(0);
});

test('the list holds its shape until the server returns an empty page', async ({ page }) => {
  await signIn(page, 'pm@acme.test');
  const projects = /\/rest\/v1\/projects\?/;
  const held: Route[] = [];
  await page.route(projects, (route) => { held.push(route); });
  await page.goto('/projects');
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await expect(page.getByTestId('projects-loading')).toBeVisible();
  await expect(page.getByText('No projects yet')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /new project/i })).toBeEnabled();
  for (const request of held) await request.fulfill({ json: [] });
  await expect(page.getByText('No projects yet')).toBeVisible();
  await expect(page.getByTestId('projects-loading')).toHaveCount(0);
});

test('a phone Activity link retries only the failed read inside the drawer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'pm@acme.test');
  const history = /\/rpc\/list_record_history\b/;
  const held: Route[] = [];
  await page.route(history, (route) => { held.push(route); });
  await page.goto(project + '/activity');
  await expect.poll(() => held.length).toBeGreaterThan(0);
  const drawer = page.getByRole('dialog', { name: 'Activity' });
  const rows = drawer.getByTestId('record-history');
  await expect(rows).toHaveAttribute('data-first-content', 'pending');
  await expect(rows.locator('[data-loading-feedback="section"]')).toBeVisible();
  await page.unroute(history);
  for (const request of held) await request.fulfill({ status: 403, json: { code: '42501', message: 'Unavailable' } });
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
  await overview.release();
  await expect(page.getByTestId('project-detail-panel-loading')).toHaveCount(0);
  await expect(tasks).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/\/tasks$/);
});
