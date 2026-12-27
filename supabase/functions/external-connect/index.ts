/**
 * external-connect — Deno Edge Function entry point (Phase 2, task 2.2).
 *
 * Admin self-serve org-level connect for ClickUp / ERPNext.
 * Runs under the CALLER JWT (verified locally via verifyCallerJwt, ADR-0057),
 * then re-enforces the Admin/Operator activation gate BEFORE any Vault write or binding insert.
 *
 * Flow:
 * 1. Verify caller JWT locally (ES256, JWKS) → get `sub` (user id)
 * 2. Load profile (role, org_id, status) via service-role client
 * 3. Standing gate: the caller must be an active org member right now (actor_authorization_state;
 *    fail closed if it cannot be resolved)
 * 4. Activation gate: Admin of the org OR platform Operator
 * 5. Validate credential against external system (injected fetch for testability)
 *    - ClickUp: GET /api/v2/user with Bearer token
 *    - ERPNext: GET /api/method/frappe.auth.get_logged_user with token apiKey:apiSecret
 *    - SSRF hardening: reject private/loopback/link-local/metadata addresses for ERPNext
 * 6. On success: call create_vault_secret_for_org RPC (passes p_actor_id=sub for service-role path)
 * 7. ERPNext: call set_external_binding_site_url(org, 'erpnext', siteUrl, userId) — persists the site
 *    URL the admin submitted (create_vault_secret_for_org writes site_url = ''); a failure is a 500
 *    SITE_URL_NOT_PERSISTED and the binding is left inert (site_url='')
 * 8. For ClickUp: call admin_change_domain_ownership(org, 'clickup', 'tasks', 'employ', userId)
 * 9. Return { ok: true, binding: { secret_ref, status: 'active' } }
 *
 * Errors:
 * - 401: missing/invalid JWT
 * - 403: caller lacks active membership standing, or is not Admin of org and not Operator
 * - 422: invalid credential (validation failed) — NO Vault write, NO binding row
 * - 400: unknown tier or malformed body
 * - 500: internal error
 */

import { createClient } from '@supabase/supabase-js';
import {
  verifyCallerJwt,
  JwtVerifyError,
  jwksFromUrl,
  type JwksResolver,
  bearerToken,
} from '../../../pmo-portal/src/lib/auth/verifyCallerJwt.ts';
import { AppError } from '../../../pmo-portal/src/lib/appError.ts';
import { externalConnectEnabled } from '../_shared/externalConnectEnabled.ts';
import { resolvePerOrgSecret } from '../_shared/perOrgSecret.ts';
import { serveWithErrorReporting } from '../_shared/serveWithErrorReporting.ts';
import {
  hasActiveStanding,
  isAdminOrOperator,
  type AdminOrOperatorClient,
} from '../_shared/adminOrOperator.ts';
import { fetchBounded, FetchDeadlineError, readJsonBounded } from '../_shared/fetchWithDeadline.ts';
import { isPrivateOrReservedHost } from '../_shared/erpHostGuard.ts';
import { connectOdoo, type OdooCredential } from './odoo.ts';

interface ConnectBody {
  tier: 'clickup' | 'erpnext' | 'odoo';
  credential: OdooCredential & {
    token?: string;           // ClickUp personal access token
    apiKey?: string;          // ERPNext API key
    apiSecret?: string;       // ERPNext API secret
    siteUrl?: string;         // ERPNext site URL (e.g., https://erp.example.com)
  };
}

// Memoized JWKS resolver (same pattern as agent-chat, adapter-dispatch)
let _jwks: JwksResolver | null = null;
function getJwks(supabaseUrl: string): JwksResolver {
  if (!_jwks) _jwks = jwksFromUrl(`${supabaseUrl}/auth/v1/.well-known/jwks.json`);
  return _jwks;
}

// Test hook: allow injecting a local JWKS resolver to avoid background intervals from
// createRemoteJWKSet during tests.
export function setTestJwks(resolver: JwksResolver): void {
  _jwks = resolver;
}

// Test hook: Supabase client options for tests (disable auto-refresh to prevent timer leaks).
export const testSupabaseOptions = {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
};

/** Strip a case-insensitive `Bearer ` prefix; return null if absent or malformed. */
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }, // #641: every answer is CORS-readable
  });
}

function errorResponse(message: string, code: string, status: number): Response {
  return json({ error: code, message }, status);
}

// ============================================================================
// Credential validators (injected fetch for unit testability)
// ============================================================================

interface ValidatorDeps {
  fetchImpl: typeof fetch;
}

/**
 * Validate the token against `GET /user` and return the ClickUp actor id (`user.id`, stringified) —
 * the echo-loop guard's identity (item 4 of the read-hygiene fix: PMO writes with a token belonging to
 * a real ClickUp user, so PMO's own writes fire webhooks back at PMO; ClickUp's only supported
 * loop-break is comparing `history_items[*].user.id` against this persisted actor id).
 *
 * Returns `null` (never throws) when the response is missing/malformed `user.id` — the token itself
 * validated fine (`res.ok`), so an unexpected wire shape must not block the connect; it only means the
 * echo-loop guard can't be armed for this org until a later reconnect gets a well-formed response.
 */
/** 429 and 5xx are the upstream being unavailable (retry); any other refusal is the credential or request being rejected. */
function upstreamRefusal(status: number, rejected: string, label: string): AppError {
  return status === 429 || status >= 500
    ? new AppError(`${label} is unavailable; try again`, 'external-unreachable')
    : new AppError(rejected, 'config-rejected');
}

async function validateClickUpToken(
  token: string,
  deps: ValidatorDeps,
): Promise<string | null> {
  let res: Response;
  try {
    res = await fetchBounded(deps.fetchImpl, 'https://api.clickup.com/api/v2/user', {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof FetchDeadlineError) throw new AppError('ClickUp did not respond in time', 'external-unreachable');
    throw new AppError('ClickUp could not be reached; try again', 'external-unreachable');
  }
  if (!res.ok) {
    throw upstreamRefusal(res.status, 'Invalid ClickUp token', 'ClickUp');
  }
  try {
    const body = await readJsonBounded<{ user?: { id?: number | string } }>(res, 'ClickUp did not respond in time');
    const id = body.user?.id;
    return id !== undefined && id !== null ? String(id) : null;
  } catch (err) {
    if (err instanceof AppError) throw err;
    return null;
  }
}

/**
 * The workspace this connection is bound to. A token that covers one workspace gives that one. A token that covers several keeps the
 * workspace already bound (`boundTeamId`) while the token still has it; with none bound, or the bound one gone, it is refused with a
 * sentence that asks for a token of one workspace: taking the first of several would bind the wrong organisation's workspace, silently (#3805).
 */
async function validateClickUpTeam(token: string, deps: ValidatorDeps, boundTeamId: string | null = null): Promise<string> {
  let res: Response;
  try {
    res = await fetchBounded(deps.fetchImpl, 'https://api.clickup.com/api/v2/team', {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch (err) {
    if (err instanceof FetchDeadlineError) throw new AppError('ClickUp did not respond in time', 'external-unreachable');
    throw err;
  }
  if (!res.ok) throw upstreamRefusal(res.status, 'Unable to resolve ClickUp workspace', 'ClickUp');
  try {
    const body = await readJsonBounded<{ teams?: Array<{ id?: number | string }> }>(res, 'ClickUp did not respond in time');
    const ids = (body.teams ?? []).map((t) => (t.id === undefined || t.id === null ? '' : String(t.id))).filter((id) => id !== '');
    if (ids.length === 0) throw new Error('missing team id');
    if (ids.length === 1) return ids[0]!;
    if (boundTeamId !== null && ids.includes(boundTeamId)) return boundTeamId;
    throw new AppError(
      `This ClickUp token covers ${ids.length} workspaces, so PMO cannot tell which one to use. Connect with a token that covers only the workspace PMO should follow.`,
      'config-rejected',
    );
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('Unable to resolve ClickUp workspace', 'config-rejected');
  }
}

/**
 * What a connect writes into the binding config. With no ClickUp user id the previous token's actor id is CLEARED and the identity stays
 * incomplete: keeping the old id would name the wrong person as the actor, and "complete" would hide that (#3805).
 */
function clickUpIdentityPatch(userId: string | null, teamId: string | null): Record<string, unknown> {
  const patch: Record<string, unknown> = { identity_incomplete: userId === null };
  patch.clickup_actor_id = userId;
  if (teamId !== null) patch.clickup_team_id = teamId;
  return patch;
}

async function validateErpNextCredentials(
  siteUrl: string,
  apiKey: string,
  apiSecret: string,
  deps: ValidatorDeps,
): Promise<void> {
  // SSRF hardening: parse URL and reject private/loopback/link-local/metadata addresses
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(siteUrl);
  } catch {
    throw new AppError('Invalid site URL', 'config-rejected');
  }

  if (parsedUrl.protocol !== 'https:') {
    throw new AppError('Only HTTPS URLs are allowed', 'config-rejected');
  }

  const hostname = parsedUrl.hostname;
  if (await isPrivateOrReservedHost(hostname)) {
    throw new AppError('Private or reserved addresses are not allowed', 'config-rejected');
  }

  try {
    const url = `${siteUrl.replace(/\/$/, '')}/api/method/frappe.auth.get_logged_user`;
    const res = await deps.fetchImpl(url, {
      headers: { Authorization: `token ${apiKey}:${apiSecret}` },
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    // Frappe names User docs by email, never by api key, so the old `/api/resource/User/<apiKey>`
    // probe never matched a real document. `get_logged_user` returns the authenticated user's email
    // for a valid credential, or `Guest` for the anonymous identity. Treat the credential as valid
    // ONLY on a 2xx whose body carries a non-empty, non-`Guest` `message`.
    if (!res.ok) {
      throw upstreamRefusal(res.status, 'Invalid ERPNext credentials', 'ERPNext');
    }
    let body: { message?: unknown };
    try {
      body = (await res.json()) as { message?: unknown };
    } catch {
      throw new AppError('Invalid ERPNext credentials', 'config-rejected');
    }
    if (
      typeof body.message !== 'string' ||
      body.message.trim() === '' ||
      body.message === 'Guest'
    ) {
      throw new AppError('Invalid ERPNext credentials', 'config-rejected');
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('ERPNext could not be reached; try again', 'external-unreachable');
  }
}

// ============================================================================
// Main handler (exported for testability)
// ============================================================================

export async function handleConnectRequest(req: Request): Promise<Response> {
  const corsHeaders = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  // 1. Extract and verify caller JWT (ADR-0057)
  const jwt = bearerToken(req.headers.get('Authorization'));
  if (!jwt) {
    return errorResponse('Missing Authorization header', 'UNAUTHORIZED', 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return errorResponse('Server misconfigured', 'MISCONFIGURED', 500);
  }

  let userId: string;
  try {
    const verified = await verifyCallerJwt(jwt, getJwks(supabaseUrl), {
      issuer: Deno.env.get('EDGE_JWT_ISSUER') ?? `${supabaseUrl}/auth/v1`,
      audience: 'authenticated',
      algorithms: ['ES256'],
    });
    userId = verified.sub;
  } catch (err) {
    const status = err instanceof JwtVerifyError ? err.status : 401;
    return errorResponse('Invalid JWT', 'UNAUTHORIZED', status);
  }

  // 2. Service-role client for admin lookups (profile, operator check)
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, testSupabaseOptions);

  // 3. Load caller profile (role + org_id + status)
  const { data: profile, error: profileError } = await serviceClient
    .from('profiles')
    .select('org_id, role, status')
    .eq('id', userId)
    .single();

  if (profileError || !profile) {
    return errorResponse('Profile not found', 'FORBIDDEN', 403);
  }

  // 4. Standing gate: the roles below authorize only while the membership is active NOW. A
  // deactivated or banned caller with an unexpired JWT stops here, before any Vault write.
  if (!(await hasActiveStanding({
    stateClient: serviceClient,
    orgId: profile.org_id,
    userId,
    profileStatus: profile.status,
  }))) {
    return errorResponse('Active organization member required', 'FORBIDDEN', 403);
  }

  // 5. Activation gate: Admin of this org OR platform Operator. The shared predicate is only
  // this activation decision; it is not the M365 member data-access gate.
  if (!(await isAdminOrOperator({
    profile,
    operatorClient: serviceClient as unknown as AdminOrOperatorClient,
    userId,
  }))) {
    return errorResponse('Admin or Operator role required', 'FORBIDDEN', 403);
  }

  // 6. Parse body
  let body: ConnectBody;
  try {
    body = (await req.json()) as ConnectBody;
  } catch {
    return errorResponse('Invalid JSON body', 'BAD_REQUEST', 400);
  }

  const { tier, credential } = body;
  if (tier !== 'clickup' && tier !== 'erpnext' && tier !== 'odoo') {
    return errorResponse('Unknown tier (must be clickup, erpnext or odoo)', 'BAD_REQUEST', 400);
  }

  const featureKey = tier === 'clickup' ? 'clickup_sync' : 'erp_sync';
  const { data: integrationEnabled, error: featureError } = await serviceClient.rpc('service_feature_enabled', {
    p_org_id: profile.org_id,
    p_key: featureKey,
  });
  if (featureError) return errorResponse('Could not resolve the plan switch', 'INTERNAL', 500);
  if (integrationEnabled !== true) return errorResponse('Integration is not enabled for this organization', 'feature_off', 409);

  // 7. The deployment kill-switch is checked before external validation and all writes.
  // It is an operator break-glass, never a client-side status signal.
  const killSwitchEnabled = externalConnectEnabled();
  if (!killSwitchEnabled) {
    return errorResponse('Integration disabled by operator; try again later', 'INTEGRATION_DISABLED', 503);
  }
  if (!credential || typeof credential !== 'object') return errorResponse('credential is required', 'BAD_REQUEST', 400);
  if (tier === 'odoo') return await connectOdoo(serviceClient, profile.org_id, userId, credential, killSwitchEnabled, json);

  // FR-ODC-011 parity with Odoo: an ERPNext refusal leaves one audit row with its outcome class (never the credential
  // or an upstream body). Best effort: a failed audit write never changes the answer.
  const refuse = async (message: string, code: string, status: number, outcomeClass: string = code): Promise<Response> => {
    if (tier === 'erpnext') {
      await serviceClient.rpc('log_audit', { p_action: 'integration.connect.refused', p_org_id: profile.org_id, p_actor_id: userId,
        p_entity_id: null, p_detail: { tier, actor: userId, outcome_class: outcomeClass } }).then(() => {}, () => {});
    }
    return errorResponse(message, code, status);
  };

  // Validate credential against external system BEFORE any Vault write.
  const validatorDeps = { fetchImpl: fetch };
  let clickUpUserId: string | null = null;
  let clickUpTeamId: string | null = null;
  try {
    if (tier === 'clickup') {
      const token = credential.token;
      if (!token || typeof token !== 'string') {
        return errorResponse('ClickUp token is required', 'BAD_REQUEST', 400);
      }
      clickUpUserId = await validateClickUpToken(token, validatorDeps);
      const { data: bound } = await serviceClient.from('external_org_bindings').select('config')
        .eq('org_id', profile.org_id).eq('external_tier', 'clickup').maybeSingle();
      const boundTeam = (bound as { config?: { clickup_team_id?: unknown } } | null)?.config?.clickup_team_id;
      clickUpTeamId = await validateClickUpTeam(token, validatorDeps, typeof boundTeam === 'string' && boundTeam !== '' ? boundTeam : null);
    } else {
      const { siteUrl, apiKey, apiSecret } = credential;
      if (!siteUrl || !apiKey || !apiSecret) {
        return errorResponse('ERPNext siteUrl, apiKey, and apiSecret are required', 'BAD_REQUEST', 400);
      }
      await validateErpNextCredentials(siteUrl, apiKey, apiSecret, validatorDeps);
    }
  } catch (err) {
    if (err instanceof AppError && err.code === 'config-rejected') {
      return await refuse(err.message, err.code, 422);
    }
    if (err instanceof AppError && err.code === 'external-unreachable') {
      return await refuse(err.message, err.code, 502);
    }
    return await refuse('Credential validation failed', 'config-rejected', 422);
  }

  // FR-ODC-008: one ERP tier per org. Checked before any write; a failed check refuses (fail closed).
  if (tier === 'erpnext') {
    const { data: odoo, error: odooError } = await serviceClient.from('external_org_bindings').select('external_tier')
      .eq('org_id', profile.org_id).eq('external_tier', 'odoo').eq('status', 'active').maybeSingle();
    if (odooError) return await refuse('Connection check failed; nothing was connected', 'CONNECT_NOT_COMMITTED', 500);
    if (odoo) return await refuse('Another accounting system is already connected; disconnect it first.', 'another-erp-active', 409);
  }

  // 8. Credential is valid → create Vault secret + upsert binding via RPC
  //    The RPC handles: Vault write, binding upsert, audit log, secret rotation on reconnect
  const secretName = `${tier}_token_${profile.org_id}_${Date.now()}`;
  const secretValue = tier === 'clickup'
    ? credential.token!
    : `${credential.apiKey}:${credential.apiSecret}`;

  // ClickUp stages the secret (the previous credential is retained until finalize commits, so a failed
  // rotate compensates to the prior binding — #653); ERPNext keeps the revoke-on-write RPC.
  const { data: secretRef, error: rpcError } = await serviceClient.rpc(
    tier === 'clickup' ? 'stage_vault_secret_for_org' : 'create_vault_secret_for_org',
    {
      p_org_id: profile.org_id,
      p_external_tier: tier,
      p_secret_value: secretValue,
      p_secret_name: secretName,
      // Pass the verified caller's sub as p_actor_id.
      // The RPC uses coalesce(auth.uid(), p_actor_id) — service_role has auth.uid()=null,
      // so p_actor_id becomes the effective actor for the privilege check.
      p_actor_id: userId,
    }
  );

  if (rpcError) {
    const pgCode = (rpcError as { code?: string }).code ?? 'INTERNAL';
    // The audit row carries a classified outcome, never the raw SQLSTATE.
    return await refuse(rpcError.message, pgCode, pgCode === '42501' ? 403 : 500, pgCode === '42501' ? 'forbidden' : 'CONNECT_NOT_COMMITTED');
  }

  // 8b. FR-EAC-101 — persist the site URL the admin submitted. `create_vault_secret_for_org` writes
  // `site_url = ''` (mig 0180) and its signature is on production, so this is a second, additive RPC
  // rather than a parameter change (ADR-0073 §1: a dropped 5-arg overload would PGRST202 the deployed
  // connect path during the deploy window).
  if (tier === 'erpnext') {
    const { error: siteUrlError } = await serviceClient.rpc('set_external_binding_site_url', {
      p_org_id: profile.org_id,
      p_external_tier: 'erpnext',
      p_site_url: credential.siteUrl!,
      p_actor_id: userId,
    });
    if (siteUrlError) {
      // No compensating delete: the binding is left with `site_url = ''`, which external-set-company
      // (FR-EAC-103) and activate_external_binding's own guard both refuse. The partial state is inert,
      // and a retry of Connect rotates it. See ADR-0073 "Costs and risks accepted".
      console.error('set_external_binding_site_url failed', siteUrlError);
      return await refuse(
        'The ERPNext site URL could not be saved; no connection was activated. Please try connecting again.',
        'SITE_URL_NOT_PERSISTED', 500);
    }
  }

  // 9. Readiness is exactly the valid token plus the real per-org Vault resolver. No extra
  // ClickUp API call is made. The final RPC is the only path that can employ ownership.
  if (tier === 'clickup') {
    const readiness = await resolvePerOrgSecret({
      connectEnabled: true,
      orgId: profile.org_id,
      tier: 'clickup',
      lookupBinding: async (orgId, externalTier) => {
        const { data, error } = await serviceClient.from('external_org_bindings')
          .select('secret_ref').eq('org_id', orgId).eq('external_tier', externalTier)
          .eq('status', 'active').maybeSingle();
        if (error) throw new AppError('binding read failed', error.code); // a store error is not an absent row
        return data as { secret_ref?: string | null } | null;
      },
      readVaultSecret: async (ref) => {
        const { data, error } = await serviceClient.rpc('read_vault_secret', { p_secret_ref: ref });
        if (error) throw new AppError('vault read failed', error.code); // a store error is not a missing secret
        return typeof data === 'string' ? data : null;
      },
    });
    if (readiness.kind !== 'resolved') {
      // The service-only finalize boundary performs the binding + Vault cleanup in its transaction.
      // The fallback is defensive for an unavailable RPC and remains secret-free.
      const { error: readinessError } = await serviceClient.rpc('finalize_external_connect', {
        p_org_id: profile.org_id, p_external_tier: tier, p_secret_ref: secretRef,
        p_kill_switch_enabled: killSwitchEnabled, p_ready: false, p_actor_id: userId,
      });
      if (readinessError) {
        await serviceClient.rpc('cleanup_external_connect_attempt', {
          p_org_id: profile.org_id, p_external_tier: tier, p_secret_ref: secretRef, p_actor_id: userId,
        });
      }
      // A store error is retryable and must not read as "not ready" (a clean miss): distinct class, same refusal.
      if (readiness.kind === 'read-failed') {
        return errorResponse('The secret store could not be read; no connection was activated. Please try again.', 'SECRET_STORE_UNAVAILABLE', 503);
      }
      return errorResponse('ClickUp sync is not ready; no connection was activated', 'SYNC_NOT_READY', 422);
    }

    const { error: finalizeError } = await serviceClient.rpc('finalize_external_connect', {
      p_org_id: profile.org_id,
      p_external_tier: tier,
      p_secret_ref: secretRef,
      p_kill_switch_enabled: killSwitchEnabled,
      p_ready: true,
      p_actor_id: userId,
    });
    if (finalizeError) {
      await serviceClient.rpc('cleanup_external_connect_attempt', {
        p_org_id: profile.org_id, p_external_tier: tier, p_secret_ref: secretRef, p_actor_id: userId,
      });
      return errorResponse('ClickUp sync could not be activated; no connection was committed', 'CONNECT_NOT_COMMITTED', 500);
    }

    // Persist both identities atomically after the ownership/binding commit. They contain no secret.
    const configPatch = clickUpIdentityPatch(clickUpUserId, clickUpTeamId);
    const { error: configError } = await serviceClient.rpc('merge_external_org_binding_config', {
      p_org_id: profile.org_id, p_external_tier: 'clickup', p_patch: configPatch,
    });
    if (configError) {
      // Retryable: Connect again rotates the binding and rewrites the identity (same recovery as the site-url write).
      console.error('external_org_bindings clickup identity persist failed', configError);
      // Best effort: mark the committed connection incomplete (cleared by the next successful connect below).
      await serviceClient.rpc('merge_external_org_binding_config', {
        p_org_id: profile.org_id, p_external_tier: 'clickup', p_patch: { identity_incomplete: true },
      });
      return errorResponse(
        'ClickUp connected but its workspace could not be saved. Please try connecting again.',
        'CONNECT_IDENTITY_NOT_SAVED', 500);
    }
  }

  // 10. Return success
  return json({
    ok: true,
    binding: {
      secret_ref: secretRef,
      status: 'active',
    },
  });
}

// Deno.serve entry point (only runs when module is main)
if (import.meta.main) {
  serveWithErrorReporting('external-connect', handleConnectRequest);
}

// Export validators and SSRF helper for testability
export { validateClickUpToken, validateClickUpTeam, validateErpNextCredentials, clickUpIdentityPatch };
export type { ValidatorDeps };
