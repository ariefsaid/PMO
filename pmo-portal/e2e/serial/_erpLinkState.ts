// @e2e-isolation: serial — sets the shared org's ERP link (binding, domain ownership, Vault secret, main currency) for one journey and puts back what it found.
import type { SupabaseClient } from '@supabase/supabase-js';
import { sqlAsOwner } from '../support/jobFixtures';
import { assertLocalBenchUrl } from './_benchGuard';

const ORG_ID = process.env.E2E_ORG_ID ?? '00000000-0000-0000-0000-000000000001';
const SITE_URL = process.env.ERPNEXT_SITE_URL ?? 'http://host.docker.internal:8080';
const SECRET_REF = 'local-bench';

type Row = Record<string, unknown>;

/** The org's ERP link as the journey found it, every column. */
export interface ErpLinkState {
  binding: Row | null;
  ownership: Row[];
  currency: string;
  /** Set when the journey put the bench credentials in Vault itself; removed again on restore. */
  ownSecret?: string;
}

export async function captureErpLink(admin: SupabaseClient): Promise<ErpLinkState> {
  const binding = await admin.from('external_org_bindings').select('*').eq('org_id', ORG_ID).eq('external_tier', 'erpnext').maybeSingle();
  const ownership = await admin.from('external_domain_ownership').select('*').eq('org_id', ORG_ID).eq('external_tier', 'erpnext');
  const org = await admin.from('organizations').select('default_currency').eq('id', ORG_ID).single();
  const error = binding.error ?? ownership.error ?? org.error;
  if (error) throw new Error(`ERP link capture failed: ${error.message}`);
  return { binding: binding.data as Row | null, ownership: (ownership.data ?? []) as Row[], currency: org.data!.default_currency as string };
}

/** The seed's own link: an active, activated binding to the bench company, and no domain owned by ERPNext. */
export async function linkBenchLikeSeed(admin: SupabaseClient): Promise<void> {
  assertLocalBenchUrl(SITE_URL);
  const now = new Date().toISOString();
  const flips = await admin.from('external_domain_ownership').delete().eq('org_id', ORG_ID).eq('external_tier', 'erpnext');
  if (flips.error) throw new Error(`ERP ownership reset failed: ${flips.error.message}`);
  const { error } = await admin.from('external_org_bindings').upsert({
    org_id: ORG_ID, external_tier: 'erpnext', site_url: SITE_URL, secret_ref: SECRET_REF, webhook_secret_ref: 'DEMO_ERP_WEBHOOK_SECRET',
    version_major: 15, config: { company: 'PMO Smoke Co' }, status: 'active', connected_at: now, activated_at: now, disconnected_at: null,
  }, { onConflict: 'org_id,external_tier' });
  if (error) throw new Error(`ERP binding seed failed: ${error.message}`);
}

/** Setup reads the ERP credentials from Vault only (no environment fallback), and the seed stores none, so put the bench pair under the binding's own ref. */
export async function ensureBenchCredentials(admin: SupabaseClient, state: ErpLinkState, adminToken: string, credentials: string): Promise<void> {
  const held = await admin.rpc('read_vault_secret', { p_secret_ref: SECRET_REF });
  if (held.error) throw new Error(`Vault read failed: ${held.error.message}`);
  if (held.data) return;
  const { data: { user } } = await admin.auth.getUser(adminToken);
  const created = await admin.rpc('create_vault_secret_for_org', {
    p_org_id: ORG_ID, p_external_tier: 'erpnext', p_secret_value: credentials, p_secret_name: SECRET_REF, p_actor_id: user?.id,
  });
  if (created.error) throw new Error(`Vault write failed: ${created.error.message}`);
  state.ownSecret = SECRET_REF;
}

/** Put the captured link back. Every step runs even when an earlier one failed; the failures are reported together. */
export async function restoreErpLink(admin: SupabaseClient, state: ErpLinkState): Promise<void> {
  const failures: string[] = [];
  const step = async (name: string, write: PromiseLike<{ error: { message: string } | null }>): Promise<void> => {
    const { error } = await write;
    if (error) failures.push(`${name}: ${error.message}`);
  };
  // `delete_vault_secret` is revoked from the service role, so the journey removes its own secret as the owner.
  if (state.ownSecret) sqlAsOwner(`delete from vault.secrets where name = '${state.ownSecret}';`);
  await step('currency', admin.from('organizations').update({ default_currency: state.currency }).eq('id', ORG_ID));
  await step('ownership reset', admin.from('external_domain_ownership').delete().eq('org_id', ORG_ID).eq('external_tier', 'erpnext'));
  await step('binding', state.binding
    ? admin.from('external_org_bindings').upsert(state.binding, { onConflict: 'org_id,external_tier' })
    : admin.from('external_org_bindings').delete().eq('org_id', ORG_ID).eq('external_tier', 'erpnext'));
  if (state.ownership.length) await step('ownership', admin.from('external_domain_ownership').insert(state.ownership));
  if (failures.length) throw new Error(`ERP link restore failed: ${failures.join('; ')}`);
}
