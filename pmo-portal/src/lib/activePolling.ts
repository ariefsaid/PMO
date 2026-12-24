/** A signed-in tab nobody touches for this long stops polling; the next touch refreshes what was parked (3069). */
export const IDLE_AFTER_MS = 5 * 60_000;

/** Put on a polled query so its refresh can be started again when the user comes back. */
export const POLLED_META = { polled: true } as const;

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

let lastActivity = Date.now();
let parked = false;
let listening = false;

const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
const idle = () => Date.now() - lastActivity >= IDLE_AFTER_MS;
const active = () => visible() && !idle();

/** The user is back: re-read each polled query that is on screen and was parked, then let its own interval take over. */
function resume() {
  if (!parked || !active()) return;
  parked = false;
  // Loaded on first use: a polled hook must not construct the app's query client just by being imported.
  void import('./queryClient').then(({ queryClient }) => queryClient.refetchQueries({ type: 'active', predicate: (q) => q.meta?.polled === true }));
}

function listen() {
  if (listening || typeof document === 'undefined') return;
  listening = true;
  const touch = () => { lastActivity = Date.now(); resume(); };
  for (const name of ACTIVITY_EVENTS) document.addEventListener(name, touch, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (visible()) touch(); });
}

/**
 * `refetchInterval` for a read that is kept fresh by polling: ticks every `ms` while the tab is visible and the user has used
 * it in the last {@link IDLE_AFTER_MS}; otherwise it stops asking and is restarted by the next touch. Pair with `meta: POLLED_META`.
 */
export function pollWhileActive(ms: number): () => number | false {
  listen();
  return () => {
    if (active()) return ms;
    parked = true;
    return false;
  };
}

/** How often the "may this person act" reads (approval badges, approval routes) re-ask. */
export const ELIGIBILITY_REFRESH_MS = 60_000;

/** Spread into `useQuery` for an eligibility read: the shared 60 s poll, parked while hidden or idle, restarted on return. */
export const pollEligibility = () => ({ refetchInterval: pollWhileActive(ELIGIBILITY_REFRESH_MS), meta: POLLED_META });

/** Test seam: reset the activity clock and the parked flag. */
export function resetActivityForTests(now = Date.now()) {
  lastActivity = now;
  parked = false;
}
