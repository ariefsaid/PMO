// @e2e-isolation: self-isolated — owns a disposable organisation, a Project Manager login and one project without a budget; removes them in finally.
// #2426: a project manager starts the first budget of a project. The draft opens with one empty row for each category, the
// person types two amounts, and the database holds these two lines and nothing else.
import { test, expect } from '@playwright/test';
import { waitForFonts } from './helpers';
import { serviceClient, need } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { managedProject } from './support/managedProject';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';

for (const [name, viewport] of [['a desktop', { width: 1280, height: 900 }], ['a phone', { width: 390, height: 844 }]] as const) {
  test.describe(name, () => {
    test.use({ viewport });

    test(`JOB-2426 a project manager starts a budget from the category rows on ${name}`, async ({ page }) => {
      const db = serviceClient('JOB-2426');
      const must = need('JOB-2426');
      const org = must('organisation', await db.from('organizations').insert({
        name: `Budget start ${crypto.randomUUID()}`, default_currency: 'EUR', built_in_roles_enabled: true, management_views_enabled: true,
      }).select('id').single());
      let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
      try {
        manager = await createJobRoleUser(db, org.id, 'project_manager');
        const project = must('project', await db.from('projects').insert(managedProject(manager.id, {
          org_id: org.id, name: 'Harbour office', status: 'Ongoing Project', currency: 'EUR',
        })).select('id').single());
        const savedLines = async () => {
          const versions = must('versions', await db.from('budget_versions').select('id, status').eq('project_id', project.id));
          expect(versions.map((version) => version.status)).toEqual(['Draft']);
          return must('lines', await db.from('budget_line_items').select('category, budgeted_amount').eq('budget_version_id', versions[0].id).order('budgeted_amount', { ascending: false }));
        };

        await installJobTap(page);
        await manager.signIn(page);
        await page.goto(`/projects/${project.id}/budget`);
        await expect(page.getByText('The draft starts with the 10 budget categories. You enter the amounts.')).toBeVisible();
        await page.getByRole('button', { name: 'Create budget' }).click();
        await page.getByRole('textbox', { name: 'Version name' }).fill('Budget v1');
        await page.getByRole('button', { name: 'Create', exact: true }).click();
        await expectJobEvents(page, 'PM-8', ['user_job_started']);
        await page.getByRole('button', { name: 'Create version', exact: true }).click();

        // The editor is open with an empty amount for each category, and nothing is stored yet.
        const editor = page.getByRole('region', { name: 'Draft budget editor' });
        const amounts = editor.getByRole('textbox', { name: /^Amount, / });
        await expect(amounts).toHaveCount(10);
        await expectJobEvents(page, 'PM-8', ['user_job_started', 'user_job_done']);
        for (const field of await amounts.all()) await expect(field).toHaveValue('');
        expect(await savedLines()).toEqual([]);

        await editor.getByRole('textbox', { name: 'Amount, Labor' }).fill('60000');
        await editor.getByRole('textbox', { name: 'Amount, Materials' }).fill('48000');
        await expect(editor.getByTestId('budget-edit-total')).toHaveText('€108,000.00');
        await waitForFonts(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await editor.getByRole('button', { name: 'Save 2 lines' }).click();

        // The rows give way to the two saved lines.
        await expect(amounts).toHaveCount(0);
        await expect(editor.getByText('€60,000', { exact: true }).first()).toBeVisible();
        await expect(editor.getByText('€48,000', { exact: true }).first()).toBeVisible();
        expect((await savedLines()).map((line) => [line.category, Number(line.budgeted_amount)])).toEqual([['Labor', 60000], ['Materials', 48000]]);
      } finally {
        removeJobOrganization(org.id);
        await manager?.remove();
      }
    });
  });
}
