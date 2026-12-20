/**
 * external-set-company — Deno Edge Function entry point (OD-INT-6).
 *
 * Org-level ERPNext Company selection: validates the Company exists on the ERPNext site
 * and writes it to external_org_bindings.config.company.
 *
 * Flow:
 * 1. Verify caller JWT locally (ES256, JWKS) → get `sub` (user id)
 * 2. Load profile (role, org_id) via service-role client
 * 3. Role gate: Admin of the org OR platform Operator (direct platform_operators check), and the caller
 *    must currently be an active member of the org (actor_authorization_state)
 * 4. Load ERPNext binding for this org; refuse an empty site_url (FR-EAC-103)
 * 5. Resolve credentials from Vault via read_vault_secret RPC
 * 6. Validate Company exists on ERPNext site (SSRF-guarded exactly like external-connect); returns the doc
 * 7. Version handshake (frappe.utils.change_log.get_versions) BEFORE any write (FR-EAC-104); a major
 *    outside {15,16} is a 422 config-rejected that writes nothing (FR-EAC-105)
 * 8. Read-permission probe (#656, R13): the integration user must read the doctypes of the org's
 *    currently-owned domains + the ledgers; a missing read is a 422 naming them, unreachable a 502
 * 9. activate_external_binding RPC — ONE statement: version_major + config (company + Company account
 *    defaults) + the set-once activated_at (FR-EAC-106/107)
 * 10. Audit log via log_audit('integration.set_company', ...)
 * 11. Return { ok: true, companyId, versionMajor, activatedAt }
 *
 * Errors:
 * - 401: missing/invalid JWT
 * - 403: not Admin of org and not Operator
 * - 404: no ERPNext binding found for this org / company not found in ERPNext
 * - 422: binding not active / Vault secret missing / unsupported version / integration user lacks reads
 * - 500: internal/upstream error
 */

import { splitAuthPair } from '../_shared/erpAuthPair.ts';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  bearerToken,
  verifyCallerJwt,
  JwtVerifyError,
  jwksFromUrl,
  type JwksResolver,
} from '../../../pmo-portal/src/lib/auth/verifyCallerJwt.ts';
import { AppError } from '../../../pmo-portal/src/lib/appError.ts';
import {
  fetchErpVersionMajor,
  companyDefaultsFromDoc,
  probeActivationReadPermissions,
  probeStatementReportReadability,
  ACTIVATION_CALL_TIMEOUT_MS,
  SUPPORTED_VERSION_MAJORS,
  type ReadPermFailure,
} from '../../../pmo-portal/src/lib/adapterSeam/erpnext/binding.ts';
import { applyErpSetup, type ErpSetupBody } from './setup.ts';
import { routeOdoo } from './odoo/router.ts';
import { erpSyncFeatureDecision } from './featureGate.ts';
import { CONNECT_ACTIONS, handleConnectAction } from './connect.ts';
import { serveWithErrorReporting } from '../_shared/serveWithErrorReporting.ts';
import { guardedErpFetch, isPermittedErpSiteUrl, isPrivateOrReservedHost } from '../_shared/erpHostGuard.ts';

interface SetCompanyBody extends ErpSetupBody {
  tier: 'erpnext' | 'odoo';
  companyId: string;
}

interface SetCompanyResponse {
  ok: true;
  companyId: string;
  versionMajor: number;
  activatedAt: string | null;
  /** Setup warnings that never block the connection. `statements-unavailable` marks the financial
   *  statements feature (only) unavailable: the integration user cannot read those reports. */
  warnings?: Array<{ code: 'statements-unavailable'; reports: Array<{ name: string; error: string }>; message: string }>;
}

// Memoized JWKS resolver (same pattern as agent-chat, adapter-dispatch, external-connect)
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

const ERPNEXT_READ_ACTIONS = new Set(['readiness', 'list-projects', 'verify-links']);

function shouldGateErpNextWrite(body: SetCompanyBody): boolean {
  return !body.setupAction || !ERPNEXT_READ_ACTIONS.has(body.setupAction);
}

async function erpSyncRefusal(serviceClient: SupabaseClient, orgId: string): Promise<Response | null> {
  const decision = await erpSyncFeatureDecision(serviceClient, orgId);
  if (decision === 'on') return null;
  if (decision === 'off') return errorResponse('ERP integration is not enabled for this organization', 'feature_off', 409);
  return errorResponse('Could not resolve the plan switch', 'INTERNAL', 500);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }, // #641: every answer is CORS-readable
  });
}

/** `detail` carries structured fields the Company dialog renders in the viewer's language (#656). */
function errorResponse(message: string, code: string, status: number, detail: Record<string, unknown> = {}): Response {
  return json({ ...detail, error: code, message }, status);
}

// ============================================================================
// SSRF guard (mirrors external-connect exactly)
// ============================================================================

// ============================================================================
// ERPNext Company validation (injected fetch for testability)
// ============================================================================

interface ErpCompanyDeps {
  fetchImpl: typeof fetch;
  siteUrl: string;
  apiKey: string;
  apiSecret: string;
}

async function validateErpNextCompany(deps: ErpCompanyDeps, companyId: string): Promise<Record<string, unknown>> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(deps.siteUrl);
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
    const url = `${deps.siteUrl.replace(/\/$/, '')}/api/resource/Company/${encodeURIComponent(companyId)}`;
    const res = await deps.fetchImpl(url, {
      headers: { Authorization: `token ${deps.apiKey}:${deps.apiSecret}` },
      redirect: 'manual',
      // #656 review: the shared activation per-call budget (Company + handshake + probe stay < the client's 20s).
      signal: AbortSignal.timeout(ACTIVATION_CALL_TIMEOUT_MS),
    });
    if (!res.ok) {
      if (res.status === 404) {
        throw new AppError('Company not found in ERPNext', 'NOT_FOUND');
      }
      throw new AppError('Failed to validate ERPNext company', 'external-unreachable');
    }
    // FR-EAC-106: the Company doc is the source of the account defaults `bodies/paymentEntry.ts` reads.
    // Frappe wraps a single doc as `{ data: {...} }`; tolerate an unwrapped body too.
    const body = (await res.json()) as { data?: Record<string, unknown> } & Record<string, unknown>;
    return (body.data ?? body) as Record<string, unknown>;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('Failed to validate ERPNext company', 'external-unreachable');
  }
}

// ============================================================================
// Main handler (exported for testability)
// ============================================================================

export async function handleSetCompanyRequest(req: Request): Promise<Response> {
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

  // 2. Service-role client for admin lookups
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, testSupabaseOptions);

  // 3. Load caller profile (role + org_id)
  const { data: profile, error: profileError } = await serviceClient
    .from('profiles')
    .select('org_id, role')
    .eq('id', userId)
    .single();

  if (profileError || !profile) {
    return errorResponse('Profile not found', 'FORBIDDEN', 403);
  }

  // 5. Parse body
  let body: SetCompanyBody;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return errorResponse('Invalid setup request', 'BAD_REQUEST', 400);
    }
    body = parsed as SetCompanyBody;
  } catch {
    return errorResponse('Invalid JSON body', 'BAD_REQUEST', 400);
  }

  // 4. Role gate: Admin of this org OR platform Operator
  //    REPLACED: is_operator() RPC call (uses auth.uid() which is null under service_role)
  //    WITH: direct platform_operators table check on the verified userId
  const { data: isOperator } = await serviceClient
    .from('platform_operators')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();

  const isAdmin = profile.role === 'Admin';
  const isPlatformOperator = !!isOperator;
  // ECA setup verbs (#1605): one path for every tier; the verbs gate on role themselves, and a person's decisions run as the caller.
  if (typeof body.setupAction === 'string' && CONNECT_ACTIONS.has(body.setupAction)) {
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    if (!anonKey) return errorResponse('Server misconfigured', 'MISCONFIGURED', 500);
    const { data: state, error: stateError } = await serviceClient.rpc('actor_authorization_state', { p_org_id: profile.org_id, p_user_id: userId });
    if (stateError || (state as { active?: unknown } | null)?.active !== true) {
      return errorResponse('Only an active member of this organization can set up its ERP connection', 'FORBIDDEN', 403);
    }
    try {
      const callerClient = createClient(supabaseUrl, anonKey, { ...testSupabaseOptions, global: { headers: { Authorization: `Bearer ${jwt}` } } });
      return json(await handleConnectAction({ serviceClient, callerClient, orgId: profile.org_id, userId, role: profile.role, body: body as unknown as Record<string, unknown> }));
    } catch (err) {
      const code = (err as { code?: string }).code ?? 'INTERNAL';
      const status: Record<string, number> = { FORBIDDEN: 403, NOT_FOUND: 404, BAD_REQUEST: 400, 'config-rejected': 422, 'external-unreachable': 502, feature_off: 409 };
      return errorResponse(err instanceof AppError ? err.message : 'The request could not be completed', code, status[code] ?? 500);
    }
  }
  // Odoo (#1504 S2, PQ-12): its router runs the active-member check and per-verb gates itself.
  if (body.tier === 'odoo') {
    return await routeOdoo({
      sc: serviceClient, orgId: profile.org_id, userId, role: profile.role, operator: isPlatformOperator,
      body: body as unknown as Record<string, unknown>, respond: json,
    });
  }
  const mayEnsureProject = body.setupAction === 'ensure-project' && ['Executive', 'Project Manager', 'Finance'].includes(profile.role);
  if (!isAdmin && !isPlatformOperator && !mayEnsureProject) {
    return errorResponse('Admin or Operator role required', 'FORBIDDEN', 403);
  }

  // 4b. #656 review — the caller must CURRENTLY be an active member of the org they are activating for
  // (profile status active and not banned), not just hold the role on a valid token. Same service-role
  // accessor the dispatch guard uses (`actor_authorization_state`, the `is_active_member()` predicate
  // for an arbitrary user id). Fail closed when it cannot be resolved.
  const { data: actorState, error: actorError } = await serviceClient.rpc('actor_authorization_state', {
    p_org_id: profile.org_id,
    p_user_id: userId,
  });
  if (actorError || !actorState || (actorState as { active?: unknown }).active !== true) {
    return errorResponse('Only an active member of this organization can activate its ERPNext connection', 'FORBIDDEN', 403);
  }

  const { tier, companyId } = body;
  if (tier !== 'erpnext') {
    return errorResponse('Only erpnext tier is supported for company selection', 'BAD_REQUEST', 400);
  }

  if (shouldGateErpNextWrite(body)) {
    const refused = await erpSyncRefusal(serviceClient, profile.org_id);
    if (refused) return refused;
  }

  if (!body.setupAction && (!companyId || typeof companyId !== 'string')) {
    return errorResponse('companyId is required for ERPNext', 'BAD_REQUEST', 400);
  }

  // 6. Load ERPNext binding for this org
  const { data: binding, error: bindingError } = await serviceClient
    .from('external_org_bindings')
    .select('secret_ref, status, config, site_url, activated_at, version_major')
    .eq('org_id', profile.org_id)
    .eq('external_tier', 'erpnext')
    .single();

  if (bindingError || !binding) {
    return errorResponse('No ERPNext binding found for this org', 'NOT_FOUND', 404);
  }

  if (binding.status !== 'active') {
    return errorResponse('ERPNext binding is not active', 'CONFIG_REJECTED', 422);
  }

  // FR-EAC-103 — `create_vault_secret_for_org` writes `site_url = ''` (mig 0180). Without this guard the
  // handler would build `'/api/resource/Company/…'` against an empty base and fail as `external-unreachable`,
  // which tells the admin nothing about what to do.
  if (!binding.site_url || String(binding.site_url).trim() === '') {
    return errorResponse(
      'This ERPNext connection has no site URL. Disconnect and connect again to continue.',
      'CONFIG_REJECTED', 422);
  }

  // 7. Resolve credentials from Vault
  const { data: vaultSecret, error: vaultError } = await serviceClient.rpc('read_vault_secret', {
    p_secret_ref: binding.secret_ref,
  });

  if (vaultError || !vaultSecret) {
    return errorResponse('ERPNext credentials not found in Vault', 'CONFIG_REJECTED', 422);
  }

  let apiKey: string;
  let apiSecret: string;
  try {
    ({ apiKey, apiSecret } = splitAuthPair(vaultSecret as string));
  } catch {
    return errorResponse('Invalid ERPNext credential format in Vault', 'CONFIG_REJECTED', 422);
  }

  if (body.setupAction) {
    if (!isAdmin && !mayEnsureProject) return errorResponse('Admin role required', 'FORBIDDEN', 403);
    const company = binding.config?.company;
    if (!binding.activated_at || typeof company !== 'string' || !company) return errorResponse('Select the ERPNext Company before setup', 'config-rejected', 422);
    try {
      if (!(await isPermittedErpSiteUrl(binding.site_url))) throw new AppError('ERPNext site URL is not allowed', 'config-rejected');
      return json(await applyErpSetup(body, { serviceClient, orgId: profile.org_id, actorId: userId, company, config: binding.config,
        client: { fetchImpl: guardedErpFetch(binding.site_url), baseUrl: binding.site_url, apiKey, apiSecret } }));
    } catch (err) {
      const code = (err as { code?: string }).code ?? 'INTERNAL';
      return errorResponse(err instanceof Error ? err.message : 'ERP setup failed', code,
        code === 'FORBIDDEN' ? 403 : code === 'NOT_FOUND' ? 404 : code === 'BAD_REQUEST' ? 400 : code === 'config-rejected' || code === 'send-refused' ? 422 : code === 'send-in-flight' || code === 'send-held' || code === 'expense-account-changed' ? 409 : code === 'external-unreachable' ? 502 : 500);
    }
  }

  // 8. Validate Company exists in ERPNext (SSRF-guarded) and capture the doc — it is the source of
  // the account defaults the activation RPC persists (FR-EAC-106).
  let companyDoc: Record<string, unknown>;
  try {
    companyDoc = await validateErpNextCompany({
      fetchImpl: guardedErpFetch(binding.site_url),
      siteUrl: binding.site_url,
      apiKey,
      apiSecret,
    }, companyId);
  } catch (err) {
    if (err instanceof AppError) {
      const status = err.code === 'NOT_FOUND' ? 404 : err.code === 'config-rejected' ? 422 : 502;
      return errorResponse(err.message ?? 'ERPNext error', err.code ?? 'external-unreachable', status);
    }
    return errorResponse('Company validation failed', 'external-unreachable', 502);
  }

  // 9. FR-EAC-104/105 — the version handshake, BEFORE any write. OD-INT-6 makes Company selection the
  // activation event; DD-OPS-10 makes {15, 16} the supported set.
  let versionMajor: number;
  try {
    versionMajor = await fetchErpVersionMajor({
      fetchImpl: guardedErpFetch(binding.site_url), creds: { apiKey, apiSecret }, siteUrl: binding.site_url,
    });
  } catch (err) {
    console.error('erpnext version handshake failed', err);
    return errorResponse(
      'Could not read the ERPNext version from that site; no connection was activated.',
      'external-unreachable', 502);
  }

  if (!SUPPORTED_VERSION_MAJORS.includes(versionMajor)) {
    return errorResponse(
      `ERPNext ${versionMajor} is not supported (PMO supports ${SUPPORTED_VERSION_MAJORS.join(' and ')}). No connection was activated.`,
      // Review #650: the handler's other 422 bodies say CONFIG_REJECTED; this one outlier said
      // 'config-rejected'. Aligned — same status/message semantics, one vocabulary.
      'CONFIG_REJECTED', 422,
      { reason: 'erpnext-unsupported-version', versionMajor, supportedMajors: [...SUPPORTED_VERSION_MAJORS] });
  }

  // 10. #656 (R13) — the integration user must be able to READ what the sweep will poll for this org
  // (its currently-owned domains + the ledgers), or the org's read-models stay silently empty. Same
  // 5s / no-retry budget as the handshake; a missing read refuses with every doctype named, an
  // unreachable site is a 502. Domains employed after activation are not covered here.
  const { data: owned, error: ownedError } = await serviceClient
    .from('external_domain_ownership')
    .select('domain')
    .eq('org_id', profile.org_id)
    .eq('external_tier', 'erpnext');
  if (ownedError) {
    console.error('external_domain_ownership load failed', ownedError);
    return errorResponse('Could not read this organization\'s ERPNext domains; no connection was activated.', 'INTERNAL', 500);
  }

  let missingReads: ReadPermFailure[];
  try {
    missingReads = await probeActivationReadPermissions({
      fetchImpl: guardedErpFetch(binding.site_url),
      creds: { apiKey, apiSecret },
      siteUrl: binding.site_url,
      ownedDomains: ((owned ?? []) as Array<{ domain: string }>).map((r) => r.domain),
    });
  } catch (err) {
    console.error('erpnext read-permission probe failed', err);
    return errorResponse(
      'Could not check the ERPNext user\'s permissions on that site; no connection was activated.',
      'external-unreachable', 502);
  }
  if (missingReads.length > 0) {
    return errorResponse(
      `The ERPNext integration user cannot read: ${missingReads.map((f) => f.name).join(', ')}. ` +
        'The platform operator will fix the integration user\'s role. No connection was activated.',
      'CONFIG_REJECTED', 422,
      { reason: 'erpnext-missing-read-permissions', missing: missingReads.map((f) => f.name) });
  }

  // 10b. #1213 — the three financial-statement REPORTS. Advisory only: it never refuses, deactivates or
  // downgrades a connection (new setup or an existing Company re-save); an unreadable report blocks the
  // statements feature alone and is returned as a warning. The probe itself never throws.
  const unreadableReports = await probeStatementReportReadability({
    fetchImpl: guardedErpFetch(binding.site_url),
    creds: { apiKey, apiSecret },
    siteUrl: binding.site_url,
  });

  // 11. FR-EAC-106/107 — ONE statement: version + company + Company account defaults + the set-once
  // stamp. Replaces the direct PATCH so activation cannot land partially.
  const { data: activatedAt, error: activateError } = await serviceClient.rpc('activate_external_binding_audited', {
    p_org_id: profile.org_id,
    p_external_tier: 'erpnext',
    p_version_major: versionMajor,
    p_company: companyId,
    p_config_patch: companyDefaultsFromDoc(companyDoc, companyId),
    p_actor_id: userId,
  });
  if (activateError) {
    console.error('activate_external_binding failed', activateError);
    return errorResponse('Failed to activate the ERPNext connection', 'INTERNAL', 500);
  }

  // 12. The audit event is written by the RPC in the same transaction as the activation.

  // 13. Return success
  const responseBody: SetCompanyResponse = { ok: true, companyId, versionMajor, activatedAt: activatedAt ?? null };
  if (unreadableReports.length > 0) {
    responseBody.warnings = [{
      code: 'statements-unavailable',
      reports: unreadableReports.map((f) => ({ name: f.name, error: f.error })),
      message: `Connected. Financial statements are unavailable: these are ERPNext reports the integration user cannot read: ` +
        `${unreadableReports.map((f) => f.name).join(', ')}. Grant the user read access to these reports (Report permission) to enable statements.`,
    }];
  }
  return json(responseBody);
}

// Export validation function for testing
export { validateErpNextCompany, isPrivateOrReservedHost };
export type { ErpCompanyDeps };

// Deno.serve entry point (only runs when module is main)
if (import.meta.main) {
  serveWithErrorReporting('external-set-company', handleSetCompanyRequest);
}
