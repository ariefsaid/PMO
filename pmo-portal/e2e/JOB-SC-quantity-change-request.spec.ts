// @e2e-isolation: self-isolated — a throwaway organisation of its own (project, work order, over-contract line, the people of each role, the request limit); the whole organisation and its uploaded files are removed in finally.
// Scope 3.4.19 / 3.4.20 on screen as the job roles (Flow Chart steps 129-130: PC raises the RFI, PCM is accountable for it).
// 3.4.19: the project control manager raises the request and sends it for approval; a second project control manager (the manager) must review it before it goes to the client.
// 3.4.20: the Administrator sets the limit of requests per work order; an approved request goes to the client and, once accepted, becomes contract version 2 with its reason;
// the next request on that work order is refused at the limit.
import { test, expect, type Page } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { scopeOrg, type ScopeActor } from './support/scopeOrg';

test.setTimeout(240_000);
test.use({ viewport: { width: 1280, height: 900 } });

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

/** An over-contract line (contract 100, assessed 120, 60 allocated to an issued work order) in the throwaway organisation. */
async function overContractLine(svc: ReturnType<typeof serviceClient>, orgId: string, run: string, managerId: string) {
  const projectId = need('project', await svc.from('projects').insert({ org_id: orgId, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', project_manager_id: managerId }).select('id').single()).id as string;
  const workOrderId = need('work order', await svc.from('work_orders').insert({
    org_id: orgId, project_id: projectId, title: `${run} work order`, status: 'Issued', wo_number: `WO-${run.slice(-8)}`, order_value: 10_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD', issued_at: new Date().toISOString(),
  }).select('id').single()).id as string;
  const boqItemId = need('line', await svc.from('boq_items').insert({ org_id: orgId, project_id: projectId, item_code: 'EXC', description: 'Excavation', unit: 'm3', quantity: 100, rate: 50 }).select('id').single()).id as string;
  ok('allocation', await svc.from('work_order_lines').insert({ org_id: orgId, work_order_id: workOrderId, boq_item_id: boqItemId, quantity: 60 }));
  const entry = need('entry', await svc.from('project_progress_entries').insert({ org_id: orgId, project_id: projectId, month: '2026-02-01', pct_complete: 50 }).select('id').single()).id as string;
  ok('assessed', await svc.from('progress_assessment_quantities').insert({ org_id: orgId, entry_id: entry, boq_item_id: boqItemId, quantity_to_date: 120 }));
  return { projectId, workOrderId, boqItemId };
}

async function raiseAndSubmit(page: Page, actor: ScopeActor, projectId: string, run: string, quantity: string) {
  await actor.signIn(page);
  await page.goto(`/quantity-changes?project=${projectId}`);
  await page.getByRole('button', { name: 'New request' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Work order').selectOption({ label: `WO-${run.slice(-8)} · ${run} work order` });
  await dialog.getByLabel(/Requested total quantity/).fill(quantity);
  await dialog.getByLabel('Reason').fill('Rock found below the design level');
  await dialog.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/quantity-changes\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  const url = page.url();
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByTestId('qcr-status')).toHaveAttribute('data-status', 'pending_approval', { timeout: 20_000 });
  return url;
}

// ponytail: if this passes the app lets the PC-level manager approve; today policy.ts QCR_APPROVER is Admin, Executive, Finance only.
test('JOB-SC-3.4.19 a project control manager raises a quantity change request and a second project control manager reviews it before it goes to the client', async ({ page }) => {
  const svc = serviceClient('JOB-SC-3.4.19');
  const run = runId('sc3419');
  const org = await scopeOrg(svc, run);
  try {
    const pc = await org.user('project_control_manager', 'pc');
    const pcm = await org.user('project_control_manager', 'pcm');
    const fx = await overContractLine(svc, org.id, run, pc.id);
    const url = await raiseAndSubmit(page, pc, fx.projectId, run, '130');
    await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0); // the one who raised it does not review it

    await pcm.signIn(page);
    await page.goto(url);
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByTestId('qcr-status')).toHaveAttribute('data-status', 'approved', { timeout: 20_000 });
    await expect(page.getByTestId('qcr-approved-by')).toContainText(`${run} pcm`);
  } finally {
    await org.drop();
  }
});

test('JOB-SC-3.4.20 the client accepts an approved request: it becomes contract version 2 with its reason, and the Administrator\'s limit stops the next request', async ({ page }) => {
  const svc = serviceClient('JOB-SC-3.4.20');
  const run = runId('sc3420');
  const org = await scopeOrg(svc, run);
  let requestId = '';
  try {
    const admin = await org.user('administrator');
    const pc = await org.user('project_control_manager', 'pc');
    const reviewer = await org.user('finance_manager');
    const fx = await overContractLine(svc, org.id, run, pc.id);

    // The Administrator allows one request per work order.
    await admin.signIn(page);
    await page.goto('/quantity-changes');
    await page.getByLabel('Limit per work order').fill('1');
    await page.getByRole('button', { name: 'Save limit' }).click();
    await expect.poll(async () => (await svc.from('organizations').select('quantity_change_limit').eq('id', org.id).single()).data?.quantity_change_limit, { timeout: 20_000 }).toBe(1);

    const url = await raiseAndSubmit(page, pc, fx.projectId, run, '130');
    requestId = url.split('/').pop()!;
    await reviewer.signIn(page);
    await page.goto(url);
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByTestId('qcr-status')).toHaveAttribute('data-status', 'approved', { timeout: 20_000 });

    // The project control manager sends it to the client and records the acceptance.
    await pc.signIn(page);
    await page.goto(url);
    await page.getByTestId('qcr-file-input').setInputFiles({ name: 'letter.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(page.getByTestId('qcr-file')).toContainText('letter.pdf', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Record sent to client' }).click();
    await page.getByRole('dialog').getByLabel('Client reference').fill('CLIENT-REF-77');
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByTestId('qcr-status')).toHaveAttribute('data-status', 'sent_to_client', { timeout: 20_000 });
    await page.getByTestId('qcr-file-input').setInputFiles({ name: 'acceptance.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(page.getByTestId('qcr-files')).toContainText('acceptance.pdf', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Client accepted' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByTestId('qcr-status')).toHaveAttribute('data-status', 'client_accepted', { timeout: 20_000 });

    await page.getByRole('button', { name: 'Version history' }).click();
    const versions = page.getByTestId('qcr-versions');
    await expect(versions).toContainText('Version 2');
    await expect(versions).toContainText('130');
    await expect(versions).toContainText('Rock found below the design level'); // the reason stays with the revision
    expect(Number((await svc.from('boq_items').select('quantity').eq('id', fx.boqItemId).single()).data!.quantity)).toBe(130);

    // The limit of one request per work order is reached: a second request on it is not allowed.
    await page.goto(`/quantity-changes?project=${fx.projectId}`);
    await page.getByRole('button', { name: 'New request' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Work order').selectOption({ label: `WO-${run.slice(-8)} · ${run} work order` });
    await expect(dialog).toContainText('This work order has reached its request limit');
    await expect(dialog.getByRole('button', { name: 'Create draft' })).toBeDisabled();
  } finally {
    const files = requestId ? (await svc.from('quantity_change_request_files').select('file_path').eq('request_id', requestId)).data?.map((f) => f.file_path as string) ?? [] : [];
    await org.drop();
    if (files.length) await svc.storage.from('quantity-change-files').remove(files);
  }
});
