/**
 * MP 1.6: the page files for the opening route load after the app shell's first paint, not beside the sign-in read
 * and the shell render. The shell is the `[data-app-shell="root"]` element; one animation frame after it mounts is
 * its first paint. The route table itself still loads at once (the router needs it). A screen without a shell
 * (sign-in, terms) never gets the element, so a timer starts the preload anyway.
 */
export const SHELL_SELECTOR = '[data-app-shell="root"]';
export const SHELL_WAIT_FALLBACK_MS = 3000;

type Env = {
  hasShell: () => boolean;
  onDomChange: (cb: () => void) => () => void;
  nextFrame: (cb: () => void) => void;
  setTimer: (cb: () => void, ms: number) => () => void;
};

const browserEnv = (): Env => ({
  hasShell: () => document.querySelector(SHELL_SELECTOR) !== null,
  onDomChange: (cb) => {
    const observer = new MutationObserver(cb);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    return () => observer.disconnect();
  },
  nextFrame: (cb) => { requestAnimationFrame(() => cb()); },
  setTimer: (cb, ms) => { const id = window.setTimeout(cb, ms); return () => window.clearTimeout(id); },
});

export function preloadAfterShell(run: () => void, env: Env = browserEnv()): void {
  let started = false;
  let stopWatching = () => {};
  let stopTimer = () => {};
  const start = () => {
    if (started) return;
    started = true;
    stopWatching();
    stopTimer();
    run();
  };
  const afterPaint = () => env.nextFrame(start);
  if (env.hasShell()) return afterPaint();
  stopWatching = env.onDomChange(() => {
    if (!env.hasShell()) return;
    stopWatching();
    afterPaint();
  });
  stopTimer = env.setTimer(start, SHELL_WAIT_FALLBACK_MS);
}
