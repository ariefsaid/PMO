// @e2e-isolation: self-isolated — owns its organisation, two Project Managers, projects, purchases, tasks, issue and document.
import { expect, test } from '@playwright/test';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test('JOB-2133 a project manager sees how much is in every tab before opening one', async ({ page }) => {
  const db = serviceClient('JOB-2133-tab-counts');
  const suffix = crypto.randomUUID().slice(0, 8);
  const org = need('organisation', await db.from('organizations').insert({
    name: `Tab counts ${suffix}`, built_in_roles_enabled: true, default_currency: 'USD', default_timezone: 'Asia/Jakarta',
  }).select('id').single());
  const people: Awaited<ReturnType<typeof createJobRoleUser>>[] = [];
  try {
    const pm = await createJobRoleUser(db, org.id, 'project_manager');
    people.push(pm);
    const colleague = await createJobRoleUser(db, org.id, 'project_manager');
    people.push(colleague);
    const newProject = async (name: string, manager: string) => need(name, await db.from('projects').insert({
      org_id: org.id, name: `${name} ${suffix}`, project_manager_id: manager, status: 'Ongoing Project', currency: 'USD',
    }).select('id').single());
    const own = await newProject('Own', pm.id);
    const other = await newProject('Other', colleague.id);
    need('purchases', await db.from('procurements').insert(['Cement', 'Steel'].map((title) => (
      { org_id: org.id, project_id: own.id, title, requested_by_id: colleague.id, status: 'Draft', currency: 'USD' }))).select('id'));
    need('tasks', await db.from('tasks').insert([own.id, own.id, own.id, other.id].map((project_id, i) => (
      { org_id: org.id, project_id, name: `Work ${i + 1}`, status: 'To Do' }))).select('id'));
    need('issue', await db.from('incident_reports').insert(
      { org_id: org.id, project_id: own.id, type: 'Near miss', severity: 'Low', incident_date: '2026-12-01', reported_by: pm.id }).select('id'));

    const asked: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/rpc/get_project_tab_counts')) asked.push(request.postDataJSON());
    });
    await pm.signIn(page);
    await page.goto(`/projects/${own.id}`);
    const tabs = page.getByRole('tablist', { name: 'Project sections' });
    for (const name of ['Procurement 2', 'Tasks 3', 'Issues 1', 'Documents 0']) await expect(tabs.getByRole('tab', { name, exact: true })).toBeVisible();
    expect(asked).toEqual([{ p_project_id: own.id, p_include_procurement: true }]);

    // Each tab's own list reports the number that was shown before it was opened.
    for (const [name, content] of [['Procurement 2', 'Cement'], ['Tasks 3', 'Work 1'], ['Issues 1', 'Near miss']] as const) {
      await tabs.getByRole('tab', { name, exact: true }).click();
      await expect(page.getByRole('tabpanel')).toContainText(content);
      await expect(tabs.getByRole('tab', { name, exact: true })).toHaveAttribute('aria-selected', 'true');
    }

    // A colleague's project has no Procurement tab for this person, and its purchases are not asked for.
    asked.length = 0;
    await page.goto(`/projects/${other.id}`);
    await expect(tabs.getByRole('tab', { name: 'Tasks 1', exact: true })).toBeVisible();
    await expect(tabs.getByRole('tab', { name: /^Procurement/ })).toHaveCount(0);
    expect(asked).toEqual([{ p_project_id: other.id, p_include_procurement: false }]);
  } finally {
    try { removeJobOrganization(org.id); } finally { for (const person of people) await person.remove(); }
  }
});
