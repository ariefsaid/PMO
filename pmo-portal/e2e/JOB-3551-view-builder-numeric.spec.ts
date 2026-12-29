// @e2e-isolation: self-isolated — each author owns a uniquely named private view and a disposable login.
import { expect, test, type Page } from '@playwright/test';
import type { CompositionSpec } from '../src/lib/viewspec/types';
import { need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

const limitLabel = 'Limit (1–500)';
const spanLabel = 'Column span (1–4)';

function myViews(page: Page) {
  return page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'My Views', exact: true });
}

async function openSavedView(page: Page, name: string) {
  await myViews(page).click();
  const main = page.getByRole('main');
  await main.getByRole('link', { name, exact: true }).click();
  await expect(main.getByRole('heading', { name, exact: true })).toBeVisible();
}

async function editFirstPanel(page: Page) {
  await page.getByRole('main').getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Edit panel 1', exact: true }).click();
  return page.getByRole('dialog', { name: 'Edit panel', exact: true });
}

test('JOB-3551 view author corrects numeric drafts, saves numbers, and clears only the limit', async ({ page }) => {
  const svc = serviceClient('JOB-3551 numeric author');
  const name = runId('view-3551');
  const author = await roleJobUser(svc, 'administrator', name);
  const ownedView = () => svc.from('user_views');
  const saved = () => ownedView().select('id, spec').eq('org_id', ORG_ID).eq('user_id', author.id).eq('name', name);
  try {
    await author.signIn(page);
    await myViews(page).click();
    await page.getByRole('button', { name: 'New View', exact: true }).click();
    await page.getByRole('textbox', { name: 'View name', exact: true }).fill(name);
    await page.getByRole('button', { name: '+ Add panel', exact: true }).click();

    const panel = page.getByRole('dialog', { name: 'Add panel', exact: true });
    const addPanel = panel.getByRole('button', { name: 'Add panel', exact: true });
    await panel.getByRole('combobox', { name: 'Primitive', exact: true }).selectOption('DataTable');
    await panel.getByRole('combobox', { name: 'Entity', exact: true }).selectOption('companies');
    await panel.getByRole('checkbox', { name: 'name', exact: true }).check();
    await panel.getByRole('button', { name: '+ Add filter', exact: true }).click();
    await panel.getByLabel('Filter column', { exact: true }).selectOption('name');
    await panel.getByLabel('Filter operator', { exact: true }).selectOption('eq');
    await panel.getByLabel('Filter value', { exact: true }).fill(name);
    await panel.getByLabel('Order column', { exact: true }).selectOption('name');
    await panel.getByLabel('Direction', { exact: true }).selectOption('desc');
    await panel.getByLabel('Panel label', { exact: true }).fill('Matching companies');

    for (const { label, max, good } of [
      { label: limitLabel, max: 500, good: '12' },
      { label: spanLabel, max: 4, good: '2' },
    ]) {
      const field = panel.getByRole('textbox', { name: label, exact: true });
      for (const draft of ['2rows', '1.5', String(max + 1)]) {
        await test.step(`${label} rejects ${draft}`, async () => {
          await field.fill(draft);
          await expect(field).toHaveValue(draft);
          await expect(panel.getByText(`Enter a whole number from 1 to ${max}.`, { exact: true })).toBeVisible();
          await expect(addPanel).toBeDisabled();
          await field.press('Enter');
          await expect(panel).toBeVisible();
          await expect(page).toHaveURL(/\/views\/new$/);
          expect(need('unsaved draft readback', await saved())).toEqual([]);
        });
      }
      await field.fill(good);
      await expect(panel.getByText(`Enter a whole number from 1 to ${max}.`, { exact: true })).toBeHidden();
    }

    await addPanel.click();
    await expect(panel).toBeHidden();
    await page.getByRole('button', { name: 'Save view', exact: true }).click();
    await expect(page).toHaveURL(/\/views\/[\da-f-]{36}$/);
    const created = need('created view', await saved().single());
    const spec = created.spec as CompositionSpec;
    expect(spec.panels).toHaveLength(1);
    expect(spec.panels[0]).toMatchObject({
      primitive: 'DataTable',
      querySpec: {
        entity: 'companies', select: ['name'], limit: 12,
        filters: [{ column: 'name', op: 'eq', value: name }],
        orderBy: { column: 'name', dir: 'desc' },
      },
      layout: { colSpan: 2 },
      props: { label: 'Matching companies' },
    });

    await openSavedView(page, name);
    const editor = await editFirstPanel(page);
    await expect(editor.getByLabel(limitLabel, { exact: true })).toHaveValue('12');
    await expect(editor.getByLabel(spanLabel, { exact: true })).toHaveValue('2');
    await editor.getByLabel(limitLabel, { exact: true }).fill('');
    await editor.getByRole('button', { name: 'Update panel', exact: true }).click();
    await expect(editor).toBeHidden();
    await page.getByRole('button', { name: 'Update view', exact: true }).click();
    await expect(page).toHaveURL(`/views/${created.id}`);

    const expected = structuredClone(spec);
    delete expected.panels[0].querySpec.limit;
    expect(need('view after clearing limit', await saved().single()).spec).toEqual(expected);
    await page.reload();
    await expect(page.getByRole('main').getByRole('heading', { name, exact: true })).toBeVisible({ timeout: 20_000 });
    const reopened = await editFirstPanel(page);
    await expect(reopened.getByLabel(limitLabel, { exact: true })).toHaveValue('');
    await expect(reopened.getByLabel(spanLabel, { exact: true })).toHaveValue('2');
  } finally {
    try {
      ok('view cleanup', await ownedView().delete().eq('org_id', ORG_ID).eq('user_id', author.id).eq('name', name));
    } finally {
      await author.cleanup();
    }
  }
});

test('JOB-3551 view author reads a legacy span, then clears it and preserves the rest of the spec', async ({ page }) => {
  const svc = serviceClient('JOB-3551 legacy span');
  const name = runId('legacy-span-3551');
  const author = await roleJobUser(svc, 'administrator', name);
  const id = crypto.randomUUID();
  const record = () => svc.from('user_views');
  const readSpec = async () => need('legacy spec readback', await record().select('spec').eq('id', id).single()).spec;
  const spec: CompositionSpec = {
    version: 1,
    panels: [
      {
        id: 'legacy',
        primitive: 'DataTable',
        querySpec: {
          entity: 'companies', select: ['name'], limit: 12,
          filters: [{ column: 'name', op: 'eq', value: name }],
          orderBy: { column: 'name', dir: 'desc' },
        },
        layout: { colSpan: 5, rowSpan: 2 },
        props: { label: 'Legacy panel', emptyTitle: 'No legacy companies match' },
      },
      {
        id: 'sibling',
        primitive: 'DataTable',
        querySpec: {
          entity: 'companies', select: ['id'],
          filters: [{ column: 'name', op: 'eq', value: name }],
        },
        layout: { colSpan: 1 },
        props: { label: 'Sibling panel', emptyTitle: 'No sibling companies match' },
      },
    ],
  };
  try {
    ok('seed legacy span', await record().insert({ id, org_id: ORG_ID, user_id: author.id, name, scope: 'private', spec }));
    await author.signIn(page);
    await openSavedView(page, name);
    await expect(page.getByRole('main').getByText('No legacy companies match', { exact: true })).toBeVisible();
    await expect(page.getByRole('main').getByText('No sibling companies match', { exact: true })).toBeVisible();

    await page.getByRole('main').getByRole('button', { name: 'Edit', exact: true }).click();
    const update = page.getByRole('button', { name: 'Update view', exact: true });
    await update.click();
    await expect(page.getByText(/^Check panel \d+ \(.+\)\. Open the panel and set the column span to a whole number from 1 to 4 or leave it blank\.$/)).toBeVisible();
    await expect(page).toHaveURL(`/views/${id}/edit`);
    expect(await readSpec()).toEqual(spec);

    await page.getByRole('button', { name: 'Edit panel 1', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Edit panel', exact: true });
    await expect(editor.getByLabel(spanLabel, { exact: true })).toHaveValue('5');
    await expect(editor.getByText('Enter a whole number from 1 to 4.', { exact: true })).toBeVisible();
    await editor.getByLabel(spanLabel, { exact: true }).fill('');
    await editor.getByRole('button', { name: 'Update panel', exact: true }).click();
    await expect(editor).toBeHidden();
    await update.click();
    await expect(page).toHaveURL(`/views/${id}`);

    const expected = structuredClone(spec);
    delete expected.panels[0].layout?.colSpan;
    expect(await readSpec()).toEqual(expected);
    await page.reload();
    await openSavedView(page, name);
    await expect(page.getByRole('main').getByText('No legacy companies match', { exact: true })).toBeVisible();
    await expect(page.getByRole('main').getByText('No sibling companies match', { exact: true })).toBeVisible();
    const reopened = await editFirstPanel(page);
    await expect(reopened.getByLabel(spanLabel, { exact: true })).toHaveValue('');
    await expect(reopened.getByLabel(limitLabel, { exact: true })).toHaveValue('12');
  } finally {
    try {
      ok('legacy view cleanup', await record().delete().eq('id', id));
    } finally {
      await author.cleanup();
    }
  }
});
