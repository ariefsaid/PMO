// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// #3258: if a start-up script fails to load, the entry module never runs and no app code can
// recover. The recovery is an inline script in index.html, so the test runs that exact text.
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
const match = html.match(/<script id="startup-watchdog">([\s\S]*?)<\/script>/);

describe('#3258 start-up watchdog in index.html', () => {
  let reload: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    document.body.innerHTML = '<div id="root"></div>';
    reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const install = () => new Function(match![1])();

  it('exists as an inline script', () => {
    expect(match).not.toBeNull();
  });

  it('reloads once when the app has not mounted after the wait', () => {
    install();
    vi.advanceTimersByTime(20_000);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('pmo_chunk_reloaded')).toBe('1');
  });

  it('does not reload when the app has mounted', () => {
    install();
    document.getElementById('root')!.innerHTML = '<div>app</div>';
    vi.advanceTimersByTime(20_000);
    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads at once when a start-up script fails to load', () => {
    install();
    const script = document.createElement('script');
    script.type = 'module';
    script.src = '/assets/useTranslation-abc.js';
    document.body.appendChild(script);
    script.dispatchEvent(new Event('error'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads a second time in the same tab session', () => {
    sessionStorage.setItem('pmo_chunk_reloaded', '1');
    install();
    vi.advanceTimersByTime(20_000);
    expect(reload).not.toHaveBeenCalled();
  });
});
