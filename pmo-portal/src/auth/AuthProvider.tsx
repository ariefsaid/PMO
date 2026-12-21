import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { supabase } from '@/src/lib/supabase/client';
import { trackAuthLogoutSucceeded } from '@/src/lib/analytics';
import { queryClient } from '@/src/lib/queryClient';
import { invalidateOrgReads } from '@/src/lib/db/orgSettingsBatch';
import { purgeNonBuildCaches } from '@/src/lib/pwa';
import { signedOutGate } from './signedOutGate';
import { AuthContext, type Profile } from './AuthContext';
import { dropEarlyShellBootstrap, earlyShellBootstrap, readShellBootstrap, seedShellQueries, type ShellBootstrap } from '@/src/lib/db/shellBootstrap';
import { startEarlyRouteRead } from '@/src/lib/earlyRouteRead';
import { authStorageKey } from './authStorageKey';

type ProfileErrorKind = 'not_provisioned' | 'load_error';

type ProfileResult =
  | { profile: Profile; error: null; errorKind: null; boot?: ShellBootstrap }
  | { profile: null; error: string; errorKind: ProfileErrorKind; boot?: undefined };

// PostgREST returns PGRST116 ("Cannot coerce the result to a single JSON object") when
// .single() matches zero (or more than one) rows — here, zero rows means the signed-in
// user has no `profiles` row yet (e.g. SSO sign-in before being invited to an org). That
// is a distinct, non-retryable state from a transient/generic load failure.
function classifyProfileError(error: { code?: string; message?: string | null }): ProfileErrorKind {
  if (error.code === 'PGRST116') return 'not_provisioned';
  if (/coerce the result to a single JSON object|multiple \(or no\) rows/i.test(error.message ?? '')) {
    return 'not_provisioned';
  }
  return 'load_error';
}

async function loadProfile(userId: string): Promise<ProfileResult> {
  // Deliberately NOT a cached query: the profile row IS the identity/organisation signal, and every
  // caller here (an auth event or a manual refresh) must see the current row — a move to another
  // org, a role change or a locale edit arrives exactly that way. A cached read here silently
  // pins the session to the profile that was loaded first.
  // One request for the profile AND the shell's start-up facts (migration 2810); the caller seeds those once the
  // org scope is settled. When it fails, the plain profile read below decides, as it always did.
  const boot = await readShellBootstrap();
  if (boot) {
    if (!boot.profile) return { profile: null, error: 'No profile for this user', errorKind: 'not_provisioned' };
    return { profile: boot.profile as unknown as Profile, error: null, errorKind: null, boot };
  }
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single();
  if (error) {
    const errorKind = classifyProfileError(error);
    // The raw message is for the console/error log ONLY — the screen's recovery copy is fixed and
    // localised (see RequireAuth's ProfileErrorPage). "TypeError: Failed to fetch" is not a sentence
    // a user can act on, and it used to be rendered verbatim in both locales.
    if (errorKind === 'load_error') console.error('[auth] profile read failed', error);
    return { profile: null, error: error.message || 'Profile unavailable', errorKind };
  }
  return { profile: data, error: null, errorKind: null };
}

/** Abort every in-flight query (the ones that consume their signal stop before sending), then empty the cache. */
function dropIdentityCache(): void {
  void queryClient.cancelQueries();
  queryClient.clear();
}

/**
 * Keep identity-scoped caches honest across an ORG change for the SAME auth user.
 *
 * A `profiles` row can be re-read with a different `org_id` (a user is moved between organisations),
 * and the auth user id never changes on that transition — so the identity-change `queryClient.clear()`
 * never runs. Everything cached under the old org (own plan, resolved entitlements, org settings) is
 * wrong in the new context, so treat an org change as an identity change.
 */
function syncOrgScope(orgIdRef: { current: string | null }, nextOrgId: string | null): void {
  const previous = orgIdRef.current;
  orgIdRef.current = nextOrgId;
  // Leaving a known org (to another, or to none) makes every org-scoped cached read wrong.
  if (previous !== null && previous !== nextOrgId) {
    dropIdentityCache();
    invalidateOrgReads();
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileErrorKind, setProfileErrorKind] = useState<ProfileErrorKind | null>(null);
  const [loading, setLoading] = useState(true);

  // Monotonic profile-request generation (profile language settings slice). Every profile read
  // (auth-event `apply` or a manual `refreshCurrentUser`) captures an incremented generation and
  // applies its result ONLY if that generation is still current — so an older in-flight read can
  // never overwrite a newer locale (or a changed session). A signed-out `apply(null)` also
  // increments, invalidating any in-flight read from the prior user.
  const profileGenRef = useRef(0);
  // Session mirror updated synchronously on every auth event so a refresh callback created before
  // the session landed still resolves the correct (latest) user id.
  const sessionRef = useRef<Session | null>(null);
  const identityRef = useRef<string | null>(null);
  const orgIdRef = useRef<string | null>(null);
  const manualRefreshesRef = useRef(0);
  const profileLoadedRef = useRef(false);
  const earlyLabelsOrgRef = useRef<string | null>(null);
  const reconcileEarlyLabels = useCallback((result: ProfileResult) => {
    const org = earlyLabelsOrgRef.current;
    if (!org) return;
    const sameOrg = result.error === null && result.profile.org_id === org;
    if (!sameOrg || !result.boot?.terminology) queryClient.removeQueries({ queryKey: ['org-terminology', org], exact: true });
    if (!sameOrg || !result.boot?.stage_names) queryClient.removeQueries({ queryKey: ['org-stage-names', org], exact: true });
    earlyLabelsOrgRef.current = null;
  }, []);
  const roleRef = useRef<Profile['role'] | null>(null);
  const syncRole = useCallback((role: Profile['role']) => {
    if (roleRef.current !== null && roleRef.current !== role) {
      dropIdentityCache();
      invalidateOrgReads();
    }
    roleRef.current = role;
  }, []);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    let initialized = false;
    let authEventReceived = false;
    const apply = async (s: Session | null) => {
      if (!active) return;
      const nextId = s?.user?.id ?? null;
      // Token/user metadata events for the SAME identity do not invalidate a manual profile
      // refresh. The profile row is a separate resource and is explicitly refreshed after edits.
      if (initialized && identityRef.current === nextId && manualRefreshesRef.current > 0) {
        sessionRef.current = s;
        setSession(s);
        return;
      }
      initialized = true;
      if (identityRef.current !== nextId) {
        identityRef.current = nextId;
        profileLoadedRef.current = false;
        earlyLabelsOrgRef.current = null;
        roleRef.current = null;
        invalidateOrgReads();
        setCurrentUser(null);
        setLoading(true);
        dropIdentityCache();
      }
      sessionRef.current = s;
      if (s?.user) signedOutGate.open();
      const gen = ++profileGenRef.current;
      setSession(s);
      if (s?.user) {
        const userId = s.user.id;
        const path = window.location.pathname;
        const isCurrent = () => active && gen === profileGenRef.current && identityRef.current === userId && sessionRef.current?.user.id === userId;
        const earlyRead = !profileLoadedRef.current ? startEarlyRouteRead(path, s.access_token, userId, isCurrent) : undefined;
        const publish = (result: ProfileResult) => {
          if (result.error !== null) {
            setCurrentUser(null);
            setProfileError(result.error);
            setProfileErrorKind(result.errorKind);
          } else {
            syncOrgScope(orgIdRef, result.profile?.org_id ?? null);
            if (result.profile) syncRole(result.profile.role);
            if (result.boot) seedShellQueries(queryClient, result.boot);
            if (isCurrent() && result.profile?.id === userId && result.profile.org_id && window.location.pathname === path) {
              earlyRead?.(queryClient, result.profile.org_id);
            }
            profileLoadedRef.current = true;
            setCurrentUser(result.profile);
            setProfileError(null);
            setProfileErrorKind(null);
          }
        };
        // Optional labels must never delay the authoritative profile or overwrite its answer.
        let awaitingProfile = true;
        if (!profileLoadedRef.current) {
          void earlyShellBootstrap(userId, s.access_token).then((earlyBoot) => {
            if (!awaitingProfile || !isCurrent() || !earlyBoot?.profile?.org_id) return;
            seedShellQueries(queryClient, { profile: earlyBoot.profile, terminology: earlyBoot.terminology, stage_names: earlyBoot.stage_names });
            earlyLabelsOrgRef.current = earlyBoot.profile.org_id;
          }).catch(() => {
            // The fresh read supplies labels when the optional response cannot be decoded.
          });
        }
        let result: ProfileResult;
        try {
          result = await loadProfile(userId);
        } catch {
          result = { profile: null, error: 'Profile unavailable', errorKind: 'load_error' };
        } finally {
          awaitingProfile = false;
        }
        if (!isCurrent()) return;
        reconcileEarlyLabels(result);
        publish(result);
      } else {
        dropEarlyShellBootstrap();
        syncOrgScope(orgIdRef, null);
        setCurrentUser(null);
        setProfileError(null);
        setProfileErrorKind(null);
      }
      if (active) setLoading(false);
    };
    // AUDIT-M11 (2026-07-04 audit): a rejected getSession() must not strand the app on the
    // loading screen forever — treat it as signed-out and let the login flow take over.
    supabase.auth
      .getSession()
      .then(({ data }) => { if (!authEventReceived) void apply(data.session); })
      .catch(() => { if (!authEventReceived) void apply(null); });
    const onAuthEvent = (e: AuthChangeEvent, s: Session | null) => {
      // #3027: nothing but build files may stay on the device after sign-out or an account switch.
      if (e === 'SIGNED_OUT') {
        // A screen still mounted for a moment must not start a new read.
        signedOutGate.close();
        dropEarlyShellBootstrap();
        void purgeNonBuildCaches();
      }
      authEventReceived = true;
      // Supabase also emits SIGNED_IN when the existing session is confirmed on focus.
      // It carries no profile change; explicit refresh and USER_UPDATED/TOKEN_REFRESHED still revalidate.
      if (e === 'SIGNED_IN' && s?.user.id === identityRef.current && profileLoadedRef.current) {
        sessionRef.current = s;
        setSession(s);
        return;
      }
      void apply(s);
    };
    const { data: sub } = supabase.auth.onAuthStateChange(onAuthEvent);
    // Another tab clears the session key just before its sign-out broadcast arrives. Treat the cleared key
    // as the sign-out, through the same handler. Act only when the key is still empty when read.
    const onStorage = (e: StorageEvent) => {
      const key = authStorageKey();
      if (e.newValue !== null || !key || e.key !== key) return;
      let stillEmpty = false;
      try { stillEmpty = window.localStorage.getItem(key) === null; } catch { /* storage unreadable: leave to the broadcast */ }
      // The same signed-out path as the broadcast: stop reads and clear the cache.
      if (stillEmpty) onAuthEvent('SIGNED_OUT', null);
    };
    window.addEventListener('storage', onStorage);
    return () => {
      active = false;
      mountedRef.current = false;
      window.removeEventListener('storage', onStorage);
      sub.subscription.unsubscribe();
    };
  }, [reconcileEarlyLabels, syncRole]);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  }, []);

  const signInWithMagicLink = useCallback(async (email: string) => {
    // shouldCreateUser: false — magic links must NOT auto-create accounts for unknown emails.
    // Prod also requires enable_signup=false in the Supabase project auth config (flag only; not set here).
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: window.location.origin,
      },
    });
    return { error: error?.message ?? null };
  }, []);

  const signInWithMicrosoft = useCallback(async () => {
    // Entra ID (work/school) sign-in — Supabase provider name is `azure`. Multi-tenant: the
    // provider's tenant is configured server-side (GoTrue), never in client code. Sign-ups are
    // still gated by the project's signup/invite policy — OAuth is an authentication method,
    // not an enrollment bypass. Origin-rooted redirectTo (D-AUTHF-8; no open redirect).
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'azure',
      options: {
        scopes: 'openid profile email',
        redirectTo: window.location.origin,
      },
    });
    return { error: error?.message ?? null };
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    // FR-AUTHF-015/050: origin-rooted redirectTo (no open redirect; D-AUTHF-8).
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/update-password`,
    });
    return { error: error?.message ?? null };
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    // FR-AUTHF-035: clear invite_pending in the SAME updateUser call (idempotent for the pure-reset
    // case, where the flag was never set). data == user_metadata (supabase-js v2).
    const { error } = await supabase.auth.updateUser({
      password,
      data: { invite_pending: false },
    });
    return { error: error?.message ?? null };
  }, []);

  const resendEmailConfirmation = useCallback(async (email: string) => {
    // FR-AUTHF-041/050: origin-rooted emailRedirectTo (D-AUTHF-8).
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: window.location.origin },
    });
    return { error: error?.message ?? null };
  }, []);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    // auth_logout_succeeded (2026-07-13 wiring plan; FIX 2 — a failed signOut is not a
    // "succeeded" event) — role rides the already-registered super-property (set at
    // `identify()`), so nothing needs to be passed explicitly, and nothing here needs
    // to race the `onAuthStateChange` reset that clears it.
    if (!error) trackAuthLogoutSucceeded();
  }, []);

  const refreshCurrentUser = useCallback(async () => {
    const userId = sessionRef.current?.user?.id;
    if (!userId) return { error: 'Not signed in' };
    const gen = ++profileGenRef.current;
    manualRefreshesRef.current += 1;
    try {
      const result = await loadProfile(userId);
      if (!mountedRef.current || gen !== profileGenRef.current) {
        return { error: 'Profile refresh was superseded' };
      }
      reconcileEarlyLabels(result);
      if (result.error !== null) {
        if (profileError !== null || !profileLoadedRef.current) {
          setProfileError(result.error);
          setProfileErrorKind(result.errorKind);
          if (!profileLoadedRef.current || result.errorKind === 'not_provisioned') setCurrentUser(null);
          if (!profileLoadedRef.current) setLoading(false);
        }
        // An ordinary refresh preserves its usable profile and surfaces the error to its caller.
        return { error: result.error };
      }
      syncOrgScope(orgIdRef, result.profile?.org_id ?? null);
      if (result.profile) syncRole(result.profile.role);
      if (result.boot) seedShellQueries(queryClient, result.boot);
      profileLoadedRef.current = true;
      setCurrentUser(result.profile);
      setProfileError(null);
      setProfileErrorKind(null);
      setLoading(false);
      return { error: null };
    } catch (e) {
      if (!mountedRef.current || gen !== profileGenRef.current) return { error: 'Profile refresh was superseded' };
      if (!profileLoadedRef.current) {
        reconcileEarlyLabels({ profile: null, error: 'Profile refresh failed', errorKind: 'load_error' });
        setCurrentUser(null);
        setProfileError(e instanceof Error ? e.message : 'Profile refresh failed');
        setProfileErrorKind('load_error');
        setLoading(false);
      }
      return { error: e instanceof Error ? e.message : 'Profile refresh failed' };
    } finally {
      manualRefreshesRef.current -= 1;
    }
  }, [profileError, reconcileEarlyLabels, syncRole]);

  const value = useMemo(
    () => ({
      session,
      currentUser,
      role: currentUser?.role ?? null,
      loading,
      profileError,
      profileErrorKind,
      signInWithPassword,
      signInWithMagicLink,
      signInWithMicrosoft,
      requestPasswordReset,
      updatePassword,
      resendEmailConfirmation,
      signOut,
      refreshCurrentUser,
    }),
    [
      session,
      currentUser,
      loading,
      profileError,
      profileErrorKind,
      signInWithPassword,
      signInWithMagicLink,
      signInWithMicrosoft,
      requestPasswordReset,
      updatePassword,
      resendEmailConfirmation,
      signOut,
      refreshCurrentUser,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
