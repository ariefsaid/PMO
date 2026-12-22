import { describe, it, expect } from 'vitest';
import { preloadAfterShell, SHELL_WAIT_FALLBACK_MS } from './preloadAfterShell';

const makeEnv = (shellPresent = false) => {
  const log: string[] = [];
  let shell = shellPresent;
  let domCb: (() => void) | null = null;
  let frame: (() => void) | null = null;
  let timer: (() => void) | null = null;
  let timerMs = 0;
  return {
    log,
    env: {
      hasShell: () => shell,
      onDomChange: (cb: () => void) => { domCb = cb; return () => { domCb = null; }; },
      nextFrame: (cb: () => void) => { frame = cb; },
      setTimer: (cb: () => void, ms: number) => { timer = cb; timerMs = ms; return () => { timer = null; }; },
    },
    mountShell: () => { shell = true; domCb?.(); },
    flushFrame: () => { const f = frame; frame = null; f?.(); },
    fireTimer: () => timer?.(),
    get timerMs() { return timerMs; },
  };
};

describe('preloadAfterShell', () => {
  it('does not run the page preload before the shell mounts', () => {
    const t = makeEnv();
    let ran = 0;
    preloadAfterShell(() => { ran += 1; }, t.env);
    expect(ran).toBe(0);
  });

  it('runs once, one frame after the shell mounts, not at the mount itself', () => {
    const t = makeEnv();
    let ran = 0;
    preloadAfterShell(() => { ran += 1; }, t.env);
    t.mountShell();
    expect(ran).toBe(0);
    t.flushFrame();
    expect(ran).toBe(1);
    t.fireTimer();
    expect(ran).toBe(1);
  });

  it('waits one frame even when the shell is already there', () => {
    const t = makeEnv(true);
    let ran = 0;
    preloadAfterShell(() => { ran += 1; }, t.env);
    expect(ran).toBe(0);
    t.flushFrame();
    expect(ran).toBe(1);
  });

  it('still runs after the fallback delay on a screen that has no shell', () => {
    const t = makeEnv();
    let ran = 0;
    preloadAfterShell(() => { ran += 1; }, t.env);
    expect(t.timerMs).toBe(SHELL_WAIT_FALLBACK_MS);
    t.fireTimer();
    expect(ran).toBe(1);
  });
});
