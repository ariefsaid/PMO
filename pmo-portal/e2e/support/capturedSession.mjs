// A captured sign-in (e2e/.auth/<email>.json) holds a Supabase session whose access token expires
// (supabase/config.toml jwt_expiry = 3600 s). Replaying one after expiry makes the app refresh with a
// refresh token another test has already rotated, so the app falls back to /login. signIn() signs in
// again when less than REFRESH_MARGIN_S is left, so a browser run longer than one hour keeps working.
export const REFRESH_MARGIN_S = 15 * 60;

/** Seconds left on the soonest-expiring session in captured localStorage entries, or null when none is found. */
export function sessionSecondsLeft(entries, nowMs = Date.now()) {
  let left = null;
  for (const { value } of entries) {
    let session;
    try { session = JSON.parse(value); } catch { continue; }
    const expiresAt = session?.expires_at ?? session?.currentSession?.expires_at;
    if (typeof expiresAt !== 'number') continue;
    const s = expiresAt - Math.floor(nowMs / 1000);
    left = left === null ? s : Math.min(left, s);
  }
  return left;
}

/** True when a captured session must not be replayed: it expires within the margin. */
export function needsFreshSignIn(entries, nowMs = Date.now(), marginS = REFRESH_MARGIN_S) {
  const left = sessionSecondsLeft(entries, nowMs);
  return left !== null && left < marginS;
}
