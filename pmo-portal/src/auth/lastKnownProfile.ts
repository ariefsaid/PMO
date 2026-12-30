import type { OrgLocaleDefaultsRow } from '@/src/lib/repositories';
import type { Profile } from './AuthContext';

/**
 * #3201: the last profile this device read successfully, so an open with no connection can draw the app frame.
 * Display data only: it grants no right. `offlineFrame` refuses every save until the profile is read again, and
 * the database decides every request. One copy per device, for one user, for 7 days, removed at sign-out.
 */
export const LAST_PROFILE_KEY = 'pmo.last-profile.v1';
export const LAST_PROFILE_MAX_AGE_MS = 7 * 86_400_000;

export interface LastKnownProfile {
  profile: Profile;
  /** The organisation's language and timezone. Without them a form would open on the wrong day (#2914). */
  orgDefaults: OrgLocaleDefaultsRow;
  savedAt: number;
}

export const lastKnownProfile = {
  remove(): void {
    try { window.localStorage.removeItem(LAST_PROFILE_KEY); } catch { /* storage blocked: nothing was kept */ }
  },
  /** Only an active member with a known organisation day is kept. Any other answer removes the older copy. */
  save(profile: Profile, orgDefaults: OrgLocaleDefaultsRow | undefined): void {
    if (profile.status !== 'active' || !profile.org_id || !orgDefaults) return this.remove();
    try {
      window.localStorage.setItem(LAST_PROFILE_KEY, JSON.stringify({ profile, orgDefaults, savedAt: Date.now() } satisfies LastKnownProfile));
    } catch {
      this.remove(); // a full store must not leave an older role behind
    }
  },
  /** The usable copy of exactly this user. A copy that is not usable is removed. */
  read(userId: string): LastKnownProfile | null {
    try {
      const kept = JSON.parse(window.localStorage.getItem(LAST_PROFILE_KEY) ?? 'null') as LastKnownProfile | null;
      const age = Date.now() - (kept?.savedAt ?? NaN);
      if (kept?.profile?.id === userId && kept.profile.status === 'active' && kept.profile.org_id && kept.profile.role
        && kept.orgDefaults && age >= 0 && age < LAST_PROFILE_MAX_AGE_MS) return kept;
    } catch { /* unreadable: treated as no copy */ }
    this.remove();
    return null;
  },
};
