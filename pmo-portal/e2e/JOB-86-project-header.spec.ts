// @e2e-isolation: self-isolated — creates a Project Manager, company, project and task, then removes them.
import { test, expect } from '@playwright/test';
import { dropProject, need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

const db = serviceClient('JOB-86-project');
let pm: Awaited<ReturnType<typeof roleJobUser>> | undefined;
let companyId = '';
let projectId = '';

test.afterEach(async () => {
  if (projectId) await dropProject(db, projectId, ['tasks']);
  if (companyId) ok('company cleanup', await db.from('companies').delete().eq('id', companyId));
  await pm?.cleanup();
  companyId = '';
  projectId = '';
  pm = undefined;
});

test('a project manager switches task views and finds the same task', async ({ page }) => {
  const run = runId('JOB86PROJECT');
  pm = await roleJobUser(db, 'project_manager', run);
  companyId = need('client', await db.from('companies').insert({ org_id: ORG_ID, name: `${run} client`, type: 'Client' }).select('id').single()).id as string;
  projectId = need('project', await db.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, client_id: companyId, project_manager_id: pm.id, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id as string;
  need('task', await db.from('tasks').insert({ org_id: ORG_ID, project_id: projectId, name: `${run} inspection`, status: 'To Do', assignee_id: pm.id }).select('id').single());
  await pm.signIn(page);
  await page.goto(`/projects/${projectId}/tasks?view=list&scope=all`);
  await expect(page.getByTestId('record-header').getByRole('heading', { name: `${run} project` })).toBeVisible();
  await expect(page.getByRole('tab', { name: /tasks/i })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(`${run} inspection`).first()).toBeVisible();
  const views = page.getByRole('group', { name: 'Task view' });
  await views.getByRole('button', { name: 'Board' }).click();
  await expect(page).toHaveURL(/view=board/);
  await expect(page.getByText(`${run} inspection`).first()).toBeVisible();
  await page.getByRole('group', { name: 'Task view' }).getByRole('button', { name: 'List' }).click();
  await expect(page).toHaveURL(/view=list/);
  await expect(page.getByText(`${run} inspection`).first()).toBeVisible();
});


test('a project manager reads the contract lock explanation on a phone', async ({ page }) => {
  const run = runId('JOB86LOCK');
  pm = await roleJobUser(db, 'project_manager', run);
  companyId = need('client', await db.from('companies').insert({ org_id: ORG_ID, name: `${run} client`, type: 'Client' }).select('id').single()).id as string;
  projectId = need('project', await db.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, client_id: companyId, project_manager_id: pm.id, status: 'Ongoing Project', currency: 'USD', contract_value: 5000000, tax_treatment: 'exclusive', tax_amount: 0 }).select('id').single()).id as string;
  await page.setViewportSize({ width: 390, height: 844 });
  await pm.signIn(page);
  await page.goto(`/projects/${projectId}`);
  await page.getByRole('button', { name: 'Project actions' }).click();
  await page.getByRole('menuitem', { name: 'Project details' }).click();
  await expect(page.getByTestId('phone-contract-lock-note')).toBeVisible();
  await expect(page.getByTestId('phone-contract-lock-note')).toContainText('Once a project is won');
  await expect(page.getByRole('button', { name: /locked for your role/i })).toHaveCount(0);
});
