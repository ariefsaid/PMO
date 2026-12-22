// @e2e-isolation: self-isolated — creates its own disposable project manager, project, and 6 requested procurements; deletes them in afterEach.
import { test, expect } from '@playwright/test';
import { serviceClient, dropProject, need, ORG_ID, runId, uniq } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { managedProject } from './support/managedProject';

test.setTimeout(150_000);

const db = serviceClient('JOB-E06-01');
/** Seeded engineer used as requester so the disposable PM is not self-approving (SoD-a). */
const REQUESTER_ID = '00000000-0000-0000-0000-0000000000a4';

let projectId = '';
let pm: Awaited<ReturnType<typeof roleJobUser>> | undefined;

test.afterEach(async () => {
  try {
    if (projectId) {
      const { data: procRows } = await db.from('procurements').select('id').eq('project_id', projectId);
      const ids = (procRows ?? []).map((row) => row.id);
      if (ids.length > 0) {
        await db.from('procurement_status_events').delete().in('procurement_id', ids);
      }
      await dropProject(db, projectId, ['procurements']);
    }
  } finally {
    await pm?.cleanup();
    projectId = '';
    pm = undefined;
  }
});

test('JOB-E06-01 project manager filters Approvals by kind chip, pages to page 2, and reloads on page 2', async ({ page }) => {
  const suffix = uniq();
  const tag = `E0601-${suffix}`;
  pm = await roleJobUser(db, 'project_manager', runId('E0601'), 'Project Manager');

  const project = need(
    'project',
    await db
      .from('projects')
      .insert(managedProject(pm.id, { org_id: ORG_ID, name: tag, status: 'Ongoing Project' }))
      .select('id')
      .single(),
  );
  projectId = project.id;

  const rows = Array.from({ length: 26 }, (_, i) => ({
    org_id: ORG_ID,
    project_id: projectId,
    requested_by_id: REQUESTER_ID,
    status: 'Requested' as const,
    title: `${tag} item ${String(i + 1).padStart(2, '0')}`,
    currency: 'USD',
    total_value: 1000 * (i + 1),
    created_at: `2026-06-${String(i + 1).padStart(2, '0')}T08:00:00.000Z`,
  }));
  need('procurements', await db.from('procurements').insert(rows).select('id'));

  await pm.signIn(page);
  await page.goto('/approvals');

  const scopeGroup = page.getByTestId('approvals-scope-scroll').getByRole('group');
  await expect(scopeGroup).toBeVisible({ timeout: 15_000 });
  await scopeGroup.getByRole('button', { name: /Procurement cases|Pengadaan/i }).click();
  await expect(page).toHaveURL(/scope=procurement/);

  await page.getByRole('searchbox').fill(tag);
  const queueList = page.getByTestId('approvals-queue-list');
  await expect(queueList.getByRole('button')).toHaveCount(25, { timeout: 15_000 });
  await expect(page.getByTestId('approvals-queue-pagination-summary')).toHaveText(/1.*25.*26/);
  await expect(queueList.getByRole('button', { name: new RegExp(`${tag} item 01`) })).toBeVisible();

  const pagination = page.getByTestId('approvals-queue-pagination');
  await expect(pagination.getByRole('button', { name: /^(Previous|Sebelumnya)$/i })).toBeDisabled();

  await pagination.getByRole('button', { name: /^(Next|Berikutnya)$/i }).click();
  await expect(page).toHaveURL(/scope=procurement/);
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByTestId('approvals-queue-pagination-summary')).toHaveText(/26.*26.*26/);
  await expect(pagination.getByRole('button', { name: /^(Page 2|Halaman 2)$/i })).toHaveAttribute('aria-current', 'page');
  await expect(pagination.getByRole('button', { name: /^(Next|Berikutnya)$/i })).toBeDisabled();
  await expect(queueList.getByRole('button', { name: new RegExp(`${tag} item 26`) })).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/scope=procurement/);
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByTestId('approvals-queue-pagination-summary')).toHaveText(/26.*26.*26/);
  await expect(queueList.getByRole('button', { name: new RegExp(`${tag} item 26`) })).toBeVisible();

  await pagination.getByRole('button', { name: /^(Previous|Sebelumnya)$/i }).click();
  await expect(page).not.toHaveURL(/page=2/);
  await expect(queueList.getByRole('button', { name: new RegExp(`${tag} item 01`) })).toBeVisible();
});
