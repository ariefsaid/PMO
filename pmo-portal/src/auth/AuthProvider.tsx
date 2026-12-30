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
import type { OrgLocaleDefaultsRow } from '@/src/lib/repositories';
import { authStorageKey } from './authStorageKey';
import { LAST_PROFILE_MAX_AGE_MS, lastKnownProfile } from './lastKnownProfile';
import { hasConnection, isDeviceOnline, offlineFrame } from './offlineFrame';
import { pendingSignOut, SIGNED_OUT_KEY } from './pendingSignOut';
import { SERVER_CHECK_MS, serverAnswers } from './serverProbe';
import { clearAllFormDrafts } from '@/src/lib/formDraft/store';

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

const orgDefaultsKey = (orgId: string) => ['org-locale-defaults', orgId] as const;

/** #3201: keep this good answer for an open with no connection. Read after the start-up facts are seeded. */
function rememberProfile(profile: Profile | null): void {
  if (!profile) return lastKnownProfile.remove();
  const orgDefaults = queryClient.getQueryData<OrgLocaleDefaultsRow>(orgDefaultsKey(profile.org_id))
    ?? lastKnownProfile.read(profile.id)?.orgDefaults;
  lastKnownProfile.save(profile, orgDefaults);
}

/** The session the auth client keeps on this device, read without asking the client to renew it. */
function storedSession(): Session | null {
  try {
    const kept = JSON.parse(window.localStorage.getItem(authStorageKey() ?? '') ?? 'null') as Session | null;
    return kept?.user?.id && kept.refresh_token ? kept : null;
  } catch {
    return null;
  }
}

/** Waits before each try of the session check after a connection returns: the first requests of a new connection often fail. */
const SESSION_CHECK_WAITS_MS = [0, 1_000, 2_000, 4_000];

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
  const roleRef = useRef<Profile['role'] | null>(null);
  const syncRole = useCallback((role: Profile['role']) => {
    if (roleRef.current !== null && roleRef.current !== role) {
      dropIdentityCache();
      invalidateOrgReads();
    }
    roleRef.current = role;
  }, []);
  const mountedRef = useRef(true);
  // #3201, only while `offlineFrame` is active: confirm the session and read the profile again. Resolves the error, or null.
  const confirmStoredFrameRef = useRef<() => Promise<string | null>>(async () => null);
  // #3201: sign out on this device now, and end the session at the server when it answers.
  const signOutHereRef = useRef<() => void>(() => undefined);
  // #3201: ends a session that was signed out with no connection, so that a late end cannot remove a new session.
  const settleSignOutRef = useRef<() => Promise<void>>(async () => undefined);
  const signingInRef = useRef(false);
  const closeStoredFrame = useCallback((reason: string) => {
    lastKnownProfile.remove();
    setCurrentUser(null);
    setProfileError(reason);
    setProfileErrorKind('load_error');
  }, []);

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
        roleRef.current = null;
        invalidateOrgReads();
        setCurrentUser(null);
        setLoading(true);
        dropIdentityCache();
      }
      sessionRef.current = s;
      if (s?.user) signedOutGate.open();
      // Another user, or nobody: the kept copy goes. A session that only could not be renewed is still on the device.
      if (nextId) lastKnownProfile.read(nextId); // removes a copy of another user
      else if (!storedSession()) lastKnownProfile.remove();
      const gen = ++profileGenRef.current;
      setSession(s);
      if (s?.user) {
        const userId = s.user.id;
        const path = window.location.pathname;
        const isCurrent = () => active && gen === profileGenRef.current && identityRef.current === userId && sessionRef.current?.user.id === userId;
        const earlyRead = !profileLoadedRef.current ? startEarlyRouteRead(path, s.access_token, userId, isCurrent) : undefined;
        const publish = (result: ProfileResult) => {
          if (result.error !== null) {
            // The connection went away again: the frame keeps waiting for it.
            if (offlineFrame.isActive() && result.errorKind === 'load_error' && !isDeviceOnline()) return;
            if (result.errorKind === 'not_provisioned') {
              lastKnownProfile.remove();
              offlineFrame.end();
            }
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
            // Without the start-up facts the stored organisation day is still in the cache: read it again.
            if (offlineFrame.isActive() && result.profile && !result.boot) void queryClient.invalidateQueries({ queryKey: orgDefaultsKey(result.profile.org_id) });
            rememberProfile(result.profile);
            profileLoadedRef.current = true;
            setCurrentUser(result.profile);
            setProfileError(null);
            setProfileErrorKind(null);
            offlineFrame.end();
          }
        };
        let result: ProfileResult;
        try {
          // The entry code already asked for this exact user and access token in this page load: that answer IS the
          // profile. Anything else (failed, other user, other token, too old, a later auth event) reads again.
          const earlyBoot = profileLoadedRef.current ? null : await earlyShellBootstrap(userId, s.access_token);
          if (!isCurrent()) return;
          result = earlyBoot
            ? { profile: earlyBoot.profile as unknown as Profile, error: null, errorKind: null, boot: earlyBoot }
            : await loadProfile(userId);
        } catch {
          result = { profile: null, error: 'Profile unavailable', errorKind: 'load_error' };
        }
        if (!isCurrent()) return;
        dropEarlyShellBootstrap();
        publish(result);
      } else {
        dropEarlyShellBootstrap();
        syncOrgScope(orgIdRef, null);
        offlineFrame.end();
        setCurrentUser(null);
        setProfileError(null);
        setProfileErrorKind(null);
      }
      if (active) setLoading(false);
    };
    // #3201: no connection, a session on this device and the last profile of the same user: draw the frame now.
    // The tokens stay out of the context, so nothing reads with them before the session is confirmed.
    let expiry: ReturnType<typeof setTimeout> | undefined;
    // A link that signs a person in brings a new session: wait for it. Otherwise the marked session stays signed out.
    const signedOutOnOpen = pendingSignOut.covers(storedSession()) && !window.location.hash.includes('access_token=');
    const openStoredFrame = () => {
      const kept = isDeviceOnline() || signedOutOnOpen ? null : storedSession();
      const last = kept && lastKnownProfile.read(kept.user.id);
      if (!last) return;
      dropEarlyShellBootstrap();
      offlineFrame.start();
      initialized = true;
      const shown = { ...kept, access_token: '', refresh_token: '' };
      identityRef.current = kept.user.id;
      sessionRef.current = shown;
      orgIdRef.current = last.profile.org_id;
      roleRef.current = last.profile.role;
      queryClient.setQueryData(orgDefaultsKey(last.profile.org_id), last.orgDefaults);
      setSession(shown);
      setCurrentUser(last.profile);
      setLoading(false);
      expiry = setTimeout(() => {
        if (offlineFrame.isActive()) closeStoredFrame('The stored profile expired');
      }, last.savedAt + LAST_PROFILE_MAX_AGE_MS - Date.now());
    };
    const failed = 'Profile unavailable';
    const confirmSession = async (): Promise<string | null> => {
      const waiting = () => active && offlineFrame.isActive() && hasConnection();
      if (!waiting()) return failed;
      for (const wait of SESSION_CHECK_WAITS_MS) {
        if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
        if (!waiting()) return failed;
        const { data } = await supabase.auth.getSession();
        if (!data.session) continue; // not renewed yet; a refused renewal arrives as SIGNED_OUT
        const { error } = await supabase.auth.getUser();
        if (!waiting()) return failed;
        if (!error) {
          await apply(data.session);
          return offlineFrame.isActive() ? failed : null;
        }
        if (error.status === 401 || error.status === 403) {
          // The server ended this session or blocked the account. The frame closes first, so a failed sign-out cannot keep it open.
          signOutHere('local');
          await endSession();
          return error.message;
        }
      }
      // While the browser reports no connection the frame keeps waiting for the next answer.
      if (waiting() && isDeviceOnline()) {
        setCurrentUser(null);
        setProfileError(failed);
        setProfileErrorKind('load_error');
      }
      return failed;
    };
    let confirming: Promise<string | null> | null = null;
    let returnedAgain = false;
    const confirmStoredFrame = (): Promise<string | null> => confirming ??= confirmSession()
      .catch(() => failed)
      .finally(() => {
        confirming = null;
        if (offlineFrame.isActive()) offlineFrame.serverLost();
        if (returnedAgain) { returnedAgain = false; void confirmStoredFrame(); }
      });
    let ending: Promise<void> | null = null;
    const endSession = (): Promise<void> => ending ??= (async () => {
      const { data, error } = await supabase.auth.getSession();
      if (!data.session && !error && !storedSession()) pendingSignOut.clear();
      if (!pendingSignOut.covers(data.session)) return; // not renewed yet, already ended, or a new sign-in
      const scope = pendingSignOut.read()?.scope;
      const ended = await supabase.auth.signOut({ scope }); // SIGNED_OUT removes the mark
      if (!ended.error && scope === 'global') trackAuthLogoutSucceeded();
    })().catch(() => undefined).finally(() => { ending = null; });
    const waitsForServer = () => active && !signingInRef.current && (offlineFrame.isActive() || pendingSignOut.read() !== null);
    let checking: Promise<void> | null = null;
    const checkServer = (): Promise<void> => checking ??= (async () => {
      if (!waitsForServer()) return;
      const answers = await serverAnswers();
      if (!waitsForServer()) return;
      if (!answers) return offlineFrame.serverLost();
      offlineFrame.serverAnswered();
      if (!offlineFrame.isActive()) await endSession();
      else if (!confirming) void confirmStoredFrame();
    })().finally(() => { checking = null; });
    const onCheck = () => { void checkServer(); };
    // A check that already runs was sent before this moment, so its answer can be old.
    const checkAfresh = async () => { await checking; await checkServer(); };
    let checks: ReturnType<typeof setInterval> | undefined;
    const stopChecks = () => {
      clearInterval(checks);
      window.removeEventListener('focus', onCheck);
      document.removeEventListener('visibilitychange', onCheck);
    };
    // Runs only while the app waits for the server, so a person who is online sends nothing.
    const startChecks = () => {
      stopChecks();
      checks = setInterval(() => {
        if (offlineFrame.isActive() || pendingSignOut.read()) onCheck();
        else stopChecks();
      }, SERVER_CHECK_MS);
      window.addEventListener('focus', onCheck);
      document.addEventListener('visibilitychange', onCheck);
      void checkAfresh();
    };
    confirmStoredFrameRef.current = async () => {
      if (!hasConnection()) await checkServer();
      return confirmStoredFrame();
    };
    settleSignOutRef.current = async () => { await checkServer(); await ending; };
    const cleanUpDevice = () => {
      // A screen still mounted for a moment must not start a new read.
      signedOutGate.close();
      dropEarlyShellBootstrap();
      void purgeNonBuildCaches();
      lastKnownProfile.remove();
    };
    const showSignedOut = () => {
      authEventReceived = true;
      cleanUpDevice();
      clearAllFormDrafts(); // otherwise this waits for SIGNED_OUT, which comes only when the session has ended
      void apply(null);
      startChecks();
    };
    const signOutHere = (scope: 'global' | 'local') => {
      const kept = storedSession();
      if (kept) pendingSignOut.mark(kept, scope);
      showSignedOut();
    };
    signOutHereRef.current = () => signOutHere('global');
    const onConnection = () => {
      if (!offlineFrame.isActive()) return void checkAfresh();
      if (confirming) returnedAgain = true;
      else void confirmStoredFrame();
    };
    window.addEventListener('online', onConnection);
    if (signedOutOnOpen) showSignedOut();
    openStoredFrame();
    if (offlineFrame.isActive()) startChecks();
    // AUDIT-M11 (2026-07-04 audit): a rejected getSession() must not strand the app on the
    // loading screen forever — treat it as signed-out and let the login flow take over.
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (authEventReceived || offlineFrame.isActive()) return;
        if (pendingSignOut.covers(data.session)) showSignedOut(); // the sign-in link brought no new session
        else void apply(data.session);
      })
      .catch(() => { if (!authEventReceived && !offlineFrame.isActive()) void apply(null); });
    const onAuthEvent = (e: AuthChangeEvent, s: Session | null) => {
      // #3027: nothing but build files may stay on the device after sign-out or an account switch.
      if (e === 'SIGNED_OUT') {
        cleanUpDevice();
        pendingSignOut.clear();
      }
      const wasSignedOut = pendingSignOut.read() !== null;
      if (pendingSignOut.covers(s)) return; // the client still renews and reports the session that was signed out
      if (wasSignedOut && s) offlineFrame.serverAnswered(); // a new sign-in is an answer, whatever the browser reports
      authEventReceived = true;
      // The frame from the stored copy ends through its own check. "No session" here only means that it could not be renewed.
      if (offlineFrame.isActive() && e !== 'SIGNED_OUT' && (!s || s.user.id === identityRef.current)) {
        if (s) void confirmStoredFrame();
        return;
      }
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
      // Another tab signed out with no connection. The session is still on the device, so only the mark tells.
      if (e.key === SIGNED_OUT_KEY && pendingSignOut.covers(storedSession())) return showSignedOut();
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
      clearTimeout(expiry);
      stopChecks();
      window.removeEventListener('online', onConnection);
      offlineFrame.end();
      window.removeEventListener('storage', onStorage);
      sub.subscription.unsubscribe();
    };
  }, [syncRole, closeStoredFrame]);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    if (pendingSignOut.read()) await settleSignOutRef.current();
    signingInRef.current = true;
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      return { error: error?.message ?? null };
    } finally {
      signingInRef.current = false;
    }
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
    lastKnownProfile.remove();
    // The server cannot be told now, or the frame still waits for it: do not wait for the auth client either.
    if (offlineFrame.isActive() || !isDeviceOnline()) return signOutHereRef.current();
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
    if (offlineFrame.isActive()) return { error: await confirmStoredFrameRef.current() };
    const gen = ++profileGenRef.current;
    manualRefreshesRef.current += 1;
    dropEarlyShellBootstrap();
    try {
      const result = await loadProfile(userId);
      if (!mountedRef.current || gen !== profileGenRef.current) {
        return { error: 'Profile refresh was superseded' };
      }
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
      rememberProfile(result.profile);
      profileLoadedRef.current = true;
      setCurrentUser(result.profile);
      setProfileError(null);
      setProfileErrorKind(null);
      setLoading(false);
      return { error: null };
    } catch (e) {
      if (!mountedRef.current || gen !== profileGenRef.current) return { error: 'Profile refresh was superseded' };
      if (!profileLoadedRef.current) {
        setCurrentUser(null);
        setProfileError(e instanceof Error ? e.message : 'Profile refresh failed');
        setProfileErrorKind('load_error');
        setLoading(false);
      }
      return { error: e instanceof Error ? e.message : 'Profile refresh failed' };
    } finally {
      manualRefreshesRef.current -= 1;
    }
  }, [profileError, syncRole]);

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
