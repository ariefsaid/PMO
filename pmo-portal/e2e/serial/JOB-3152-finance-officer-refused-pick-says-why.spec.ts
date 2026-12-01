// @e2e-isolation: serial — the run entitles the organisation's Microsoft documents module for the duration (prior state restored in finally) and aborts only its own page's default-library read, so the upload destination is honestly unknown. It owns its project and its disposable finance officer, deleted in finally.
/**
 * JOB-3152 — a refused file pick says why (#3152), worded from the issue's acceptance script: the
 * finance officer creates the claim's invoice document record and attaches the file through the
 * screen; the settings read has failed (the under-load state the issue was found in), so the pick
 * is refused. The upload "says why it did not" — and (quality Q2) the dialog stays open with no
 * "Document added" success, because the row exists but its file never landed. Goal oracle: the
 * refusal sentence is on screen and the record exists. Before the fix the file vanished silently.
 */
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';

test.setTimeout(120_000);

test('JOB-3152 the finance officer is told why the claim file was not stored', async ({ page }) => {
  const svc = serviceClient('JOB-3152');
  const run = runId('f3152');
  const officer = await roleJobUser(svc, 'finance_officer', runId('f3152-fin'));
  let projectId = '';
  let featureBefore: { enabled: boolean } | null = null;
  try {
    // The job's org setup: Microsoft documents are entitled (an Operator enables the module).
    const before = await svc.from('org_features').select('enabled').eq('org_id', ORG_ID).eq('feature_key', 'm365_integration').maybeSingle();
    ok('feature read', before);
    featureBefore = before.data;
    ok('m365 entitled', await svc.from('org_features').upsert({ org_id: ORG_ID, feature_key: 'm365_integration', enabled: true }, { onConflict: 'org_id,feature_key' }));

    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;

    await officer.signIn(page);
    await officer.signIn(page);
    // The reported state, made deterministic: the default-library read fails (installed before the
    // documents page mounts, so the destination is never cached as known), and the app honestly
    // cannot tell where files would be stored.
    await page.route('**/rest/v1/org_m365_document_settings*', (route) => route.abort());
    await page.goto(`/projects/${projectId}/documents`);
    await page.getByRole('button', { name: 'Add document' }).click();
    await page.getByRole('menuitem', { name: 'Upload a document' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/^Title/).fill(`${run} invoice`);
    await dialog.getByLabel('File').setInputFiles({ name: 'invoice.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
    await dialog.getByRole('button', { name: 'Add document', exact: true }).click();
    // Goal oracle: the refusal sentence is shown, the record itself was created, and the dialog stays
    // open with no "Document added" success — a refused attach never reads as done (quality Q2).
    await expect(page.getByRole('alert').filter({ hasText: 'Could not tell where to store files yet. Wait a moment and try again.' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Document added' })).toHaveCount(0);
    await expect(page.getByText(`${run} invoice`).first()).toBeVisible();
  } finally {
    if (featureBefore) ok('m365 feature restore', await svc.from('org_features').update({ enabled: featureBefore.enabled }).eq('org_id', ORG_ID).eq('feature_key', 'm365_integration'));
    else ok('m365 feature remove', await svc.from('org_features').delete().eq('org_id', ORG_ID).eq('feature_key', 'm365_integration'));
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    await officer.cleanup();
  }
});
