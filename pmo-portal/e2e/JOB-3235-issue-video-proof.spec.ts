// @e2e-isolation: self-isolated — unique issue type, own project and work order, and its own project-administrator and engineer logins; the issue, its files and the fixture rows are removed in finally.
// #3235 (issue capturer): a video clip attaches to an issue as proof, the way a phone records the scene. Goal: the issue
// shows the clip beside the photos and another viewer of the issue can open it, served as video.
import { test, expect } from '@playwright/test';
import { pickComboboxOption } from './helpers';
import { addIssueType, cleanSiteIssue } from './siteIssueFixture';
import { cleanupAll, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(150_000);

test('#3235 an issue capturer attaches a video clip as proof and another viewer opens it', async ({ page }) => {
  const admin = serviceClient('#3235');
  const run = runId('P3235');
  const capturer = await roleJobUser(admin, 'project_administrator', `${run}-pa`);
  const viewer = await roleJobUser(admin, 'engineer', `${run}-eng`);
  const type = `E2E-Issue-${run}`;
  let projectId = '';
  let woIds: string[] = [];

  try {
    const fx = await projectWithWorkOrders(admin, run, ['Coating']);
    projectId = fx.projectId; woIds = fx.workOrders.map((w) => w.id);

    await addIssueType(type);
    await capturer.signIn(page);
    await page.goto('/incidents');
    await page.getByTestId('list-page-header').getByRole('button', { name: /file incident/i }).click();
    const dialog = page.getByRole('dialog', { name: /file incident/i });
    await dialog.getByLabel(/^type/i).selectOption({ label: type });
    await pickComboboxOption(dialog, page, /^project/i, new RegExp(`${run} project`));
    await pickComboboxOption(dialog, page, /work order/i, new RegExp(fx.workOrders[0].number));
    // A short fake clip: storage accepts it by its declared video type, which is what the journey proves.
    const clip = Buffer.from('3235-video-proof-bytes', 'utf8');
    await dialog.getByTestId('incident-photo-input').setInputFiles({ name: 'scene.mp4', mimeType: 'video/mp4', buffer: clip });
    await expect(dialog.getByRole('list', { name: /photos/i }).getByText('scene.mp4')).toBeVisible();
    await dialog.getByRole('button', { name: /^file incident$/i }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 20_000 });
    await page.getByRole('link', { name: new RegExp(`open ${type}`, 'i') }).click();
    await page.getByRole('tab', { name: /^Photos(?:\s+\d+)?$/ }).click();
    await expect(page.getByTestId('incident-evidence').getByText('scene.mp4')).toBeVisible({ timeout: 20_000 });
    const issueUrl = page.url();

    // Another viewer opens the same issue and plays the clip through a signed link that serves video.
    await viewer.signIn(page);
    await page.goto(issueUrl);
    await page.getByRole('tab', { name: /^Photos(?:\s+\d+)?$/ }).click();
    await expect(page.getByTestId('incident-evidence').getByText('scene.mp4')).toBeVisible({ timeout: 20_000 });
    const opened = page.context().waitForEvent('page');
    await page.getByTestId('incident-evidence').getByRole('button', { name: 'scene.mp4' }).click();
    const tab = await opened;
    await tab.waitForLoadState('domcontentloaded');
    expect(tab.url()).toMatch(/\/storage\/v1\/object\/sign\/incident-files\//);
    const served = await page.request.get(tab.url());
    expect(served.ok()).toBe(true);
    expect(served.headers()['content-type']).toContain('video/mp4');
  } finally {
    await cleanSiteIssue(type);
    await cleanupAll(admin, [['work_orders', 'id', woIds], ['projects', 'id', projectId ? [projectId] : []]]);
    await viewer.cleanup();
    await capturer.cleanup();
  }
});
