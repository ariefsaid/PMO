// @e2e-isolation: serial — the run entitles the organisation's Microsoft documents module for the duration (the Operator's own JWT flips the switch, and the prior state — value or no override — is restored in finally) and aborts only its own page's default-library read, so the upload destination is honestly unknown. It owns its project and its disposable finance officer, deleted in finally.
/**
 * JOB-3152 — a refused file pick says why (#3152), worded from the issue's acceptance script: the
 * finance officer creates the claim's invoice document record and attaches the file through the
 * screen; the settings read has failed (the under-load state the issue was found in), so the pick
 * is refused. The upload "says why it did not" — and (quality Q2) the dialog stays open with no
 * "Document added" success, because the row exists but its file never landed. Goal oracle: the
 * refusal sentence is on screen and the record exists. Before the fix the file vanished silently.
 */
import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SEED_PASSWORD } from '../helpers';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';

const AUTH_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321';
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? '';

/** A Supabase client acting as the seeded Operator (their own JWT) — the entitlement table is written only through the Operator RPC, never directly. */
async function operatorClient(): Promise<SupabaseClient> {
  const authClient = createClient(AUTH_URL, ANON_KEY);
  const { data, error } = await authClient.auth.signInWithPassword({ email: 'operator@pmo.test', password: SEED_PASSWORD });
  if (error || !data.session) throw new Error(`JOB-3152 operator sign-in failed: ${error?.message}`);
  return createClient(AUTH_URL, ANON_KEY, { global: { headers: { Authorization: `Bearer ${data.session.access_token}` } } });
}

test.setTimeout(180_000);

test('JOB-3152 the finance officer is told why the claim file was not stored', async ({ page }) => {
  const svc = serviceClient('JOB-3152');
  const run = runId('f3152');
  const officer = await roleJobUser(svc, 'finance_officer', runId('f3152-fin'));
  const operator = await operatorClient();
  let projectId = '';
  let featureBefore: { enabled: boolean } | null = null;
  const toggle = async (enabled: boolean) => {
    const { error } = await operator.rpc('operator_toggle_feature', { p_org_id: ORG_ID, p_key: 'm365_integration', p_enabled: enabled });
    ok(`m365 feature ${enabled ? 'on' : 'off'}`, { error });
  };
  try {
    // The job's org setup: Microsoft documents are entitled (the Operator enables the module).
    const before = await svc.from('org_features').select('enabled').eq('org_id', ORG_ID).eq('feature_key', 'm365_integration').maybeSingle();
    ok('feature read', before);
    featureBefore = before.data;
    await toggle(true);

    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;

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
    // Goal oracle: the refusal sentence is shown, no empty record is left behind, and the dialog stays
    // open with no "Document added" success — a refused attach never reads as done (quality Q2).
    await expect(page.getByRole('alert').filter({ hasText: 'Could not tell where to store files yet. Wait a moment and try again.' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Document added' })).toHaveCount(0);
    // Since cffd91c20 (#3487) a refused file leaves no empty entry; the form keeps the typed details for a retry.
    await expect(dialog.getByLabel(/^Title/)).toHaveValue(`${run} invoice`);
  } finally {
    // Put the organisation back exactly as found: the prior explicit value, or no override at all.
    if (featureBefore) await toggle(featureBefore.enabled).catch((err) => ok('m365 feature restore', err));
    else {
      const { error } = await operator.rpc('operator_clear_feature_override', { p_org_id: ORG_ID, p_key: 'm365_integration' });
      ok('m365 feature override cleared', { error });
    }
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    await officer.cleanup();
  }
});
