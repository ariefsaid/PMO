/**
 * Reading the phone's position, ONCE (#2705). The only callers of the browser geolocation API are the clock-in section and the check-in area form: each reads on a
 * tap, never watches, never stores the permission state. Position is used by the database to decide inside / outside the work-order area.
 */
export interface Fix { lat: number; lng: number; accuracy: number }
export type PositionFailure = 'denied' | 'unavailable' | 'timeout';
export class PositionError extends Error {
  constructor(readonly reason: PositionFailure) { super(`position ${reason}`); this.name = 'PositionError'; }
}

/** One `getCurrentPosition` call. Rejects with a PositionError. */
export function readPositionOnce(timeoutMs = 15000): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) { reject(new PositionError('unavailable')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new PositionError(e.code === 1 ? 'denied' : e.code === 3 ? 'timeout' : 'unavailable')),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

interface PolicyLike { allowsFeature?: (feature: string) => boolean }
/**
 * Does THIS document's permissions policy allow geolocation? The policy is per response: a client-side navigation into `/my` keeps
 * the policy of the page that was loaded first. Where the browser cannot say, assume yes (the call itself will then fail visibly).
 */
export function documentAllowsGeolocation(doc: Document = document): boolean {
  const d = doc as Document & { permissionsPolicy?: PolicyLike; featurePolicy?: PolicyLike };
  const policy = d.permissionsPolicy ?? d.featurePolicy;
  if (policy && typeof policy.allowsFeature === 'function') return policy.allowsFeature('geolocation');
  return true;
}

const RESUME_KEY = 'pmo.clockin.resumed';
/** Where to go to get a document that allows geolocation, at most once per work order per tab (no loop). */
export function hardNavigateForGeolocation(workOrderId: string, nav: { assign: (url: string) => void } = window.location, url = `/my?clockin=${encodeURIComponent(workOrderId)}`): boolean {
  try {
    if (window.sessionStorage.getItem(RESUME_KEY) === workOrderId) return false;
    window.sessionStorage.setItem(RESUME_KEY, workOrderId);
  } catch { return false; }
  nav.assign(url);
  return true;
}
export function clearResumeGuard(): void { try { window.sessionStorage.removeItem(RESUME_KEY); } catch { /* storage unavailable */ } }

/**
 * Does THIS document's permissions policy allow the camera (#3237)? Same rule as geolocation: the policy is per loaded document, so a
 * page loaded before the camera was allowed has to be loaded afresh once. Where the browser cannot say, assume yes.
 */
export function documentAllowsCamera(doc: Document = document): boolean {
  const d = doc as Document & { permissionsPolicy?: PolicyLike; featurePolicy?: PolicyLike };
  const policy = d.permissionsPolicy ?? d.featurePolicy;
  if (policy && typeof policy.allowsFeature === 'function') return policy.allowsFeature('camera');
  return true;
}

/**
 * Metres between two points, the same formula as the database's `geo_distance_m` (haversine, earth radius 6371008.8 m), so the figure the
 * phone shows is the one the database returns. The database still decides inside or outside (outside only when distance > radius).
 */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * How far outside the area a position is, for the person's words: the distance from the centre minus the radius, rounded, at least 1.
 * The database stores and returns the distance from the centre; only the wording changes. Null when the radius is not known (the
 * words then say "outside the area" with no number).
 */
export function metresOutside(distanceFromCentre: number | null | undefined, radius: number | null | undefined): number | null {
  if (distanceFromCentre == null || radius == null || !Number.isFinite(distanceFromCentre) || !Number.isFinite(radius)) return null;
  return Math.max(1, Math.round(distanceFromCentre - radius));
}
