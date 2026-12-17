// @e2e-isolation: self-isolated — its own organisation, an Engineer requester, a Project Manager who maintains the catalogue, a project, a work order and a unit; two browser contexts so the requester's form stays open; deletes the organisation and its users in finally.
// JOB-3564 (a requester needs a material that is not in the catalogue). Owner decision 16 Dec 2026: a requester may send a missing-material request to the people who can already add
// catalogue items; catalogue creation rights do not change. Goal: the Engineer, halfway through a material request, cannot find the item, asks for it to be added, and keeps the form;
// the Project Manager (who may add items) opens the request from the bell, lands on the Materials screen with the New item form already holding the requested name, adds the item;
// the Engineer then finds the item and saves the draft from the same form.
// Runtime prerequisites (root): the local Supabase stack with migrations 3009 and 3011 applied (scripts/e2e-local.sh does db reset + migrations), SUPABASE_SERVICE_ROLE_KEY exported by that script,
// the stock module on for the organisation (the default plan). Command: cd pmo-portal && ../scripts/with-test-lock.sh npx playwright test --project=chromium e2e/JOB-3564-missing-material-request.spec.ts
import { test, expect } from '@playwright/test';
import { need, serviceClient } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(180_000);

test('JOB-3564 a requester asks for a missing material, a catalogue maintainer adds it from the request, and the requester finishes the same form', async ({ browser }) => {
  const db = serviceClient('JOB-3564');
  const must = need('JOB-3564');
  const suffix = crypto.randomUUID().slice(0, 8);
  const itemName = `Zinc elbow ${suffix}`;
  const itemCode = `ZE-${suffix}`;
  const org = must('organisation', await db.from('organizations').insert({ name: `Missing material ${suffix}`, default_currency: 'USD', built_in_roles_enabled: true }).select('id').single());
  const requester = await createJobRoleUser(db, org.id, 'engineer');
  const maintainer = await createJobRoleUser(db, org.id, 'project_manager');
  const requesterContext = await browser.newContext();
  const maintainerContext = await browser.newContext();

  try {
    const project = must('project', await db.from('projects').insert({ org_id: org.id, name: `Quay ${suffix}`, status: 'Ongoing Project', currency: 'USD', project_manager_id: maintainer.id }).select('id').single());
    must('work order', await db.from('work_orders').insert({
      org_id: org.id, project_id: project.id, wo_number: `WO-${suffix}`, title: 'Quay slab', status: 'Issued', order_value: 20_000, responsible_person_id: requester.id,
      issued_at: new Date().toISOString(), tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single());
    // A request needs a place to deliver to: one site location for the project.
    must('site location', await db.from('stock_warehouses').insert({ org_id: org.id, code: `SITE-${suffix}`, name: `Quay yard ${suffix}`, kind: 'site', project_id: project.id }).select('id').single());
    must('unit', await db.from('stock_units').insert({ org_id: org.id, code: 'pc', name: 'Piece', whole_only: true }).select('id').single());

    // 1. The Engineer starts a material request, fills the project, work order and quantity, and searches for an item that is not in the catalogue.
    const mine = await requesterContext.newPage();
    await requester.signIn(mine);
    await mine.goto('/material-requests/new');
    await mine.getByRole('combobox', { name: /^project/i }).click();
    await mine.getByRole('option', { name: `Quay ${suffix}` }).click();
    await mine.getByRole('combobox', { name: /^work order/i }).click();
    await mine.getByRole('option', { name: new RegExp(`WO-${suffix}`) }).first().click();
    await mine.getByLabel(/^quantity/i).fill('12');
    await mine.getByRole('combobox', { name: /^item/i }).click();
    await mine.getByRole('combobox', { name: /search/i }).fill(itemName);
    await expect(mine.getByText(`No item matches "${itemName}"`)).toBeVisible({ timeout: 20_000 });
    // An Engineer may not add items: no link to the Materials screen, only the request.
    await expect(mine.getByTestId('material-add-link')).toHaveCount(0);

    // 2. The request is sent. The form keeps its values and nothing is created in the catalogue.
    await mine.getByRole('button', { name: `Ask for "${itemName}" to be added` }).click();
    await expect(mine.getByTestId('material-request-sent')).toBeVisible({ timeout: 20_000 });
    await mine.keyboard.press('Escape');
    await expect(mine.getByLabel(/^quantity/i)).toHaveValue('12');
    await expect(mine.getByRole('combobox', { name: /^project/i })).toContainText(`Quay ${suffix}`);
    const created = await db.from('stock_items').select('id').eq('org_id', org.id).eq('name', itemName);
    expect(created.data ?? []).toHaveLength(0);

    // 3. The request is stored for the maintainer only (durable, in their inbox), not for the requester.
    const stored = must('notifications', await db.from('notifications').select('owner_id, metadata').eq('org_id', org.id).eq('metadata->>kind', 'missing_material'));
    expect(stored.map((n) => n.owner_id)).toEqual([maintainer.id]);

    // 4. The maintainer opens it from the bell and lands on the Materials screen with the New item form holding the requested name.
    const theirs = await maintainerContext.newPage();
    await maintainer.signIn(theirs);
    await theirs.getByRole('button', { name: /notifications/i }).click();
    await theirs.getByRole('button', { name: /missing material requested/i }).click();
    await expect(theirs).toHaveURL(/\/stock\/materials/);
    const form = theirs.getByRole('dialog');
    await expect(form.getByLabel(/^name/i)).toHaveValue(itemName, { timeout: 20_000 });
    // Nothing is in the catalogue until the maintainer saves it.
    expect((await db.from('stock_items').select('id').eq('org_id', org.id).eq('name', itemName)).data ?? []).toHaveLength(0);
    await form.getByLabel(/^code/i).fill(itemCode);
    await form.getByLabel(/^unit/i).selectOption({ label: 'Piece (pc)' });
    await form.getByRole('button', { name: 'Create item' }).click();
    await expect(form).toBeHidden({ timeout: 20_000 });

    // 5. The request is answered once: one stored link to the new item, and one notification for the requester that opens the screen they sent the request from.
    // The form closes before the answer call returns (Materials.tsx onDone), so wait for the stored row.
    const readAnswers = async () => must('answers', await db.from('material_request_answers').select('requested_by, item_id').eq('org_id', org.id));
    await expect.poll(async () => (await readAnswers()).length, { timeout: 15_000 }).toBe(1);
    const answered = await readAnswers();
    expect(answered[0].requested_by).toBe(requester.id);
    const told = must('answer notifications', await db.from('notifications').select('owner_id, metadata').eq('org_id', org.id).eq('metadata->>kind', 'missing_material_answer'));
    expect(told.map((n) => n.owner_id)).toEqual([requester.id]);
    await mine.getByRole('button', { name: /notifications/i }).click();
    await mine.getByRole('button', { name: /material you asked for is added/i }).click();
    await expect(mine).toHaveURL(/\/material-requests\/new/);

    // 6. The Engineer's form is as they left it; they find the new item and save the draft.
    await expect(mine.getByLabel(/^quantity/i)).toHaveValue('12');
    await mine.getByRole('combobox', { name: /^item/i }).click();
    await mine.getByRole('combobox', { name: /search/i }).fill(itemName);
    await mine.getByRole('option', { name: new RegExp(itemName) }).click();
    // The work order has no plan for this item, so the form asks for a reason.
    await mine.getByLabel(/why do you need this without a plan/i).fill('Quay slab edge work');
    await mine.getByRole('button', { name: 'Save draft' }).click();
    await expect(mine).toHaveURL(/\/material-requests\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  } finally {
    await requesterContext.close();
    await maintainerContext.close();
    removeJobOrganization(org.id);
    await maintainer.remove();
    await requester.remove();
  }
});
