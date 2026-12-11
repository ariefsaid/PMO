/**
 * admin-invite-user — Deno Edge Function entry point (S3, FR-INV-004/005, issuance only).
 *
 * Authorization logic lives in
 * pmo-portal/src/lib/invite/inviteHandler.ts (pure, importable in Vitest — see
 * inviteHandler.test.ts for the 11 authorization cases this wrapper delegates to).
 *
 * Responsibilities of this wrapper:
 *   1. Read the Authorization header; reject with 401 if absent.
 *   2. Verify the JWT using a caller-JWT-scoped client (`auth.getUser()`).
 *   3. Delegate to `authorizeInvite` (the caller-JWT client doubles as the InviteSupabaseLike —
 *      its `.rpc`/`.from` calls run under the CALLER's RLS, never service_role) — an unauthorized
 *      caller is rejected here, BEFORE any service-role call is ever made (FR-INV-004 SHALL: the
 *      service-role key is never exercised for an unauthorized caller).
 *   4. Only on successful authorization: build a service-role client and (a) issue the Supabase
 *      auth invite (`auth.admin.inviteUserByEmail`, with `redirectTo: <origin>/update-password` +
 *      `user_metadata.invite_pending = true` — the cross-issue contract with `auth-production-floor`,
 *      2026-07-04), and (b) insert the `profiles` row (org_id, role, status='active').
 *   5. Boundary: NO email body / SMTP / redirect page — `inviteUserByEmail` uses Supabase's
 *      default invite template; the accept flow (magic-link landing, password set) is the
 *      separate `auth-production-floor` spec.
 */

// Deno-native imports (not in pmo-portal/package.json)
import { createClient } from '@supabase/supabase-js';
import { authorizeInvite, InviteError } from '../../../pmo-portal/src/lib/invite/inviteHandler.ts';
import type { InviteSupabaseLike } from '../../../pmo-portal/src/lib/invite/inviteHandler.ts';
import { logStructuredError } from '../_shared/errorLog.ts';
import { checkRequestRate } from '../_shared/requestRateGuard.ts';
import { serveWithErrorReporting } from '../_shared/serveWithErrorReporting.ts';

/** #3486: the longest name the invite accepts. */
const FULL_NAME_MAX = 200;

function json(body: unknown, status: number, corsHeaders: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** The trimmed address as an exact, case-insensitive `ilike` pattern (wildcards escaped). */
function likePattern(email: string): string {
  return email.trim().replace(/[\\%_]/g, '\\$&');
}

/**
 * How long an invite link stays valid. The auth service checks the link against the user's
 * `confirmation_sent_at` plus its email OTP expiry (`[auth.email] otp_expiry` in supabase/config.toml);
 * the function cannot read that setting, so it mirrors it here. ponytail: a value shorter than the real
 * expiry only re-sends early (harmless); keep INVITE_LINK_EXPIRY_SECS equal to the hosted setting.
 */
function inviteLinkTtlMs(): number {
  return (Number(Deno.env.get('INVITE_LINK_EXPIRY_SECS')) || 3600) * 1000;
}

/**
 * Classify a repeat invite for an existing member of the target org: 'none' when the role differs (the
 * caller gets DUPLICATE_EMAIL), 'valid' when the member accepted or their link is still live, 'expired'
 * when they are still pending and the link has run out.
 */
// deno-lint-ignore no-explicit-any
async function identicalRepeat(service: any, orgId: string, email: string, role: string): Promise<'none' | 'valid' | 'expired'> {
  const { data: member } = await service
    .from('profiles').select('id,role').eq('org_id', orgId).ilike('email', likePattern(email)).limit(1);
  if (!member?.[0] || member[0].role !== role) return 'none';
  const { data } = await service.auth.admin.getUserById(member[0].id);
  const user = data?.user as { email_confirmed_at?: string | null; confirmation_sent_at?: string; invited_at?: string } | undefined;
  // An unreadable account or an accepted invite sends nothing.
  if (!user || user.email_confirmed_at) return 'valid';
  const sentAt = Date.parse(user.confirmation_sent_at ?? user.invited_at ?? '');
  return Date.now() - sentAt > inviteLinkTtlMs() ? 'expired' : 'valid';
}

/** Auth-service codes meaning the address already belongs to an account. */
const ADDRESS_IN_USE_CODES = new Set(['email_exists', 'user_already_exists']);

/** The one defined outcome for an address that cannot be added (shape is identical for every reason). */
function notAddable(corsHeaders: Record<string, string>): Response {
  logStructuredError({ fn: 'admin-invite-user', errorCode: 'INVITE_NOT_ADDABLE' });
  return json({ error: 'INVITE_NOT_ADDABLE' }, 409, corsHeaders);
}

serveWithErrorReporting('admin-invite-user', async (req: Request): Promise<Response> => {
  const corsHeaders = {
    // L5 (security review): fail-closed to SITE_URL when AGENT_ALLOWED_ORIGIN is unset (the loose
    // `*` default let a misconfigured prod silently accept any origin). Auth is Bearer-token so
    // browsers can't combine `*` with credentialed requests, but the explicit default is safer.
    'Access-Control-Allow-Origin': Deno.env.get('AGENT_ALLOWED_ORIGIN') ?? Deno.env.get('SITE_URL') ?? '',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  // ── 1. Read and validate the Authorization header ──────────────────────────
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return json({ error: 'UNAUTHORIZED' }, 401, corsHeaders);
  }
  const jwt = authHeader.slice(7); // strip "Bearer "

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    logStructuredError({ fn: 'admin-invite-user', errorCode: 'MISCONFIGURED' });
    return json({ error: 'MISCONFIGURED' }, 500, corsHeaders);
  }

  // ── 2. Caller-JWT-scoped client (deputy auth) — verify + authorize under it. ──
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  const { data: userData, error: userError } = await callerClient.auth.getUser(jwt);
  const uid = userData?.user?.id;
  if (userError || !uid) {
    return json({ error: 'UNAUTHORIZED' }, 401, corsHeaders);
  }

  let body: { email?: string; role?: string; p_org_id?: string | null; full_name?: unknown };
  try {
    body = (await req.json()) as { email?: string; role?: string; p_org_id?: string | null; full_name?: unknown };
  } catch {
    return json({ error: 'BAD_BODY' }, 400, corsHeaders);
  }
  // #3486: the person's name is saved on the new profile, so every user picker can find them by it.
  const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
  // deno-lint-ignore no-control-regex -- refusing control characters is the point of this check.
  if (!fullName || fullName.length > FULL_NAME_MAX || /[\u0000-\u001f\u007f]/.test(fullName)) return json({ error: 'BAD_NAME' }, 400, corsHeaders);

  // ── 3. Authorize (the caller-JWT client's .rpc/.from run under the caller's RLS — the
  // service-role client below is built ONLY after this succeeds). ──
  let authorized: { targetOrgId: string; role: string };
  let resend = false;
  try {
    authorized = await authorizeInvite(callerClient as unknown as InviteSupabaseLike, uid, {
      email: body.email ?? '',
      role: body.role ?? '',
      p_org_id: body.p_org_id ?? null,
    });
  } catch (err) {
    // #2252: an identical repeat (same address, same role, same organization) is idempotent: no second
    // email while the link is valid; a fresh link once it has expired. DUPLICATE_EMAIL is raised only
    // after the caller passed authorization, so the service-role reads are never reached by an
    // unauthorized caller.
    const repeat = err instanceof InviteError && err.code === 'DUPLICATE_EMAIL' && err.targetOrgId
      ? await identicalRepeat(createClient(supabaseUrl, serviceRoleKey), err.targetOrgId, body.email ?? '', body.role ?? '')
      : 'none';
    if (repeat === 'valid') return json({ ok: true, already_invited: true }, 200, corsHeaders);
    if (repeat === 'expired') {
      resend = true;
      authorized = { targetOrgId: (err as InviteError).targetOrgId!, role: body.role ?? '' };
    } else if (err instanceof InviteError) {
      return json({ error: err.code }, err.status, corsHeaders);
    } else {
      logStructuredError({ fn: 'admin-invite-user', errorCode: 'INVITE_AUTHORIZE_FAILED' });
      return json({ error: 'INVITE_FAILED' }, 500, corsHeaders);
    }
  }

  // ── 4. Service-role issuance — ONLY reached for an authorized caller. ──
  const serviceClient = createClient(supabaseUrl, serviceRoleKey);

  // ── 4a. Request-rate throttle (IG-audit 2026-07-10, migration 0091) ──────
  // Placed AFTER authorization (FR-INV-004: service_role is never exercised for an unauthorized
  // caller — an unauthorized caller is already rejected above, before this service client exists).
  // Bounds how many invites one authorized admin may issue per minute — the email-bomb / auth-user
  // pollution defense (each invite sends an email + creates an auth user). Keyed by the admin's uid;
  // service-role RPC (non-bypassable). Fail-open (availability defense — see requestRateGuard.ts).
  // Invites are infrequent, so the default is tighter than the model fns. INVITE_RATE_LIMIT_PER_MIN
  // overrides it.
  const inviteRateLimitPerMin = Number(Deno.env.get('INVITE_RATE_LIMIT_PER_MIN')) || 10;
  const inviteRate = await checkRequestRate(serviceClient as never, {
    key: `admin-invite-user:${uid}`,
    limit: inviteRateLimitPerMin,
    windowSecs: 60,
  });
  if (inviteRate.exceeded) {
    return new Response(
      JSON.stringify({ error: 'RATE_LIMITED' }),
      {
        status: 429,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'Retry-After': String(inviteRate.retryAfterSeconds),
        },
      },
    );
  }

  const email = (body.email ?? '').trim();
  if (!resend) {
    const { data: existingProfiles, error: lookupError } = await serviceClient
      .from('profiles').select('id').ilike('email', likePattern(email)).limit(1);
    if (lookupError) {
      logStructuredError({ fn: 'admin-invite-user', errorCode: 'INVITE_ISSUE_FAILED' });
      return json({ error: 'INVITE_ISSUE_FAILED' }, 502, corsHeaders);
    }
    // An address that already has an account cannot be added here. Same-organization members were
    // answered by authorizeInvite (DUPLICATE_EMAIL); anything left is one neutral outcome, whatever the
    // reason, so the response never says where else the address is in use.
    if (existingProfiles && existingProfiles.length > 0) return notAddable(corsHeaders);
  }
  // M2 (security review): resolve the redirect origin from a SERVER-CONTROLLED source only — the
  // request `Origin` header is attacker-controllable, and redirectTo is a privilege-bearing URL
  // (the invitee sets their password there). Trusting Origin lets a compromised Operator craft an
  // invite whose link points at an attacker domain. SITE_URL is the deploy root; the GoTrue
  // redirect-URL allowlist (Supabase dashboard) is the second defense layer.
  const siteUrl = Deno.env.get('SITE_URL') ?? '';
  if (!siteUrl) {
    logStructuredError({ fn: 'admin-invite-user', errorCode: 'MISCONFIGURED_SITE_URL' });
    return json({ error: 'MISCONFIGURED' }, 500, corsHeaders);
  }

  const { data: invite, error: inviteError } = await serviceClient.auth.admin.inviteUserByEmail(email, {
    // Cross-issue contract (auth-production-floor, 2026-07-04): without redirectTo, GoTrue
    // resolves the invite link to the bare site_url and the invitee never reaches the
    // set-password page.
    redirectTo: `${siteUrl}/update-password`,
    data: { invite_pending: true },
  });
  if (inviteError && ADDRESS_IN_USE_CODES.has((inviteError as { code?: string }).code ?? '')) {
    // A re-send that finds the invitee accepted in the meantime: they are a member, nothing to send.
    if (resend) return json({ ok: true, already_invited: true }, 200, corsHeaders);
    return notAddable(corsHeaders);
  }
  if (inviteError || !invite?.user) {
    logStructuredError({ fn: 'admin-invite-user', errorCode: 'INVITE_ISSUE_FAILED' });
    return json({ error: 'INVITE_ISSUE_FAILED' }, 502, corsHeaders);
  }
  // The member's profile already exists; the auth service re-issued the pending invitee's link.
  if (resend) return json({ ok: true, invite_resent: true }, 200, corsHeaders);

  const { error: profileError } = await serviceClient.from('profiles').insert({
    id: invite.user.id,
    org_id: authorized.targetOrgId,
    role: authorized.role,
    status: 'active',
    email,
    full_name: fullName,
  });
  if (profileError?.code === '23505') {
    // #2252: a concurrent invite for the same address wrote this account's profile first. Nothing
    // half-made is left (the profile is one INSERT), so the caller retries and gets the idempotent answer.
    logStructuredError({ fn: 'admin-invite-user', errorCode: 'INVITE_RETRY' });
    return new Response(JSON.stringify({ error: 'INVITE_RETRY' }), {
      status: 409,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Retry-After': '1' },
    });
  }
  if (profileError) {
    // The plan's seat cap (migration 0535) refuses the profile write with PL001 / 'seat_limit_reached'
    // when another invite landed between authorizeInvite's pre-check and this insert. It is the same
    // refusal the pre-check raises, so it gets the same typed code (the FE localises it) rather than
    // the generic PROFILE_CREATE_FAILED.
    const seatRefused =
      profileError.code === 'PL001' || /seat_limit_reached/.test(profileError.message ?? '');
    logStructuredError({
      fn: 'admin-invite-user',
      errorCode: seatRefused ? 'SEAT_LIMIT_REACHED' : 'PROFILE_CREATE_FAILED',
    });
    if (seatRefused) return json({ error: 'SEAT_LIMIT_REACHED' }, 409, corsHeaders);
    return json({ error: 'PROFILE_CREATE_FAILED' }, 502, corsHeaders);
  }

  return json({ ok: true }, 200, corsHeaders);
});
