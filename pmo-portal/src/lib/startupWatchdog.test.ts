// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// #3258: if a start-up script fails to load, the entry module never runs and no app code can
// recover. The recovery is an inline script in index.html, so the test runs that exact text.
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
const watchdog = html.match(/<script id="startup-watchdog">([\s\S]*?)<\/script>/);
const feedbackCopy = html.match(/<script id="startup-feedback-copy">([\s\S]*?)<\/script>/);
const initialDocument = new DOMParser().parseFromString(html, 'text/html');
const startupScreen = initialDocument.querySelector('#startup-screen');
const startupCue = initialDocument.querySelector('#startup-feedback');
const startupRecovery = initialDocument.querySelector('#startup-recovery');

describe('#3258 start-up watchdog in index.html', () => {
  let reload: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    localStorage.clear();
    document.documentElement.lang = 'en';
    delete document.documentElement.dataset.startupLoadingDelay;
    delete document.documentElement.dataset.startupRecoveryFailed;
    const root = document.createElement('div');
    root.id = 'root';
    if (startupScreen) root.appendChild(document.importNode(startupScreen, true));
    document.body.replaceChildren(root);
    reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const install = () => {
    new Function(watchdog![1])();
    new Function(feedbackCopy![1])();
  };

  it('exists as an inline script', () => {
    expect(watchdog).not.toBeNull();
    expect(feedbackCopy).not.toBeNull();
  });

  it('puts a localized status in the initial document without loading a separate startup asset', () => {
    expect(initialDocument.documentElement.lang).toBe('en');
    expect(startupCue).not.toBeNull();
    expect(startupCue?.getAttribute('data-loading-feedback')).toBe('startup');
    expect(startupCue?.getAttribute('role')).toBe('status');
    expect(startupRecovery).not.toBeNull();
    expect(html).not.toMatch(/(?:src|href)=["'][^"']*startup[^"']*["']/i);
  });

  it('uses an explicit pre-session Indonesian choice before the browser language', () => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['en-US']);
    localStorage.setItem('login.language', 'id');
    install();
    expect(document.documentElement.lang).toBe('en');
    expect(document.querySelector('#startup-feedback')).toHaveAttribute('lang', 'id');
    expect(document.querySelector('#startup-message')).toHaveTextContent('Memuat');
  });

  it('uses the browser language when there is no explicit pre-session choice', () => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['id-ID', 'en-US']);
    install();
    expect(document.documentElement.lang).toBe('en');
    expect(document.querySelector('#startup-feedback')).toHaveAttribute('lang', 'id');
    expect(document.querySelector('#startup-message')).toHaveTextContent('Memuat');
  });

  it('uses the browser language when local storage is denied', () => {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['id-ID']);
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('storage denied'); });
    install();
    expect(document.querySelector('#startup-feedback')).toHaveAttribute('lang', 'id');
    expect(document.querySelector('#startup-message')).toHaveTextContent('Memuat');
  });

  it('does not reload a slow start that has no failed script', () => {
    install();
    vi.advanceTimersByTime(60_000);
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

  it('ignores a script from another site that fails, such as a blocked analytics script', () => {
    install();
    const script = document.createElement('script');
    script.src = 'https://analytics.example.invalid/static/web-vitals.js';
    document.body.appendChild(script);
    script.dispatchEvent(new Event('error'));
    expect(reload).not.toHaveBeenCalled();
  });

  it('offers a manual reload instead of an automatic retry after the first recovery is spent', () => {
    sessionStorage.setItem('pmo_chunk_reloaded', '1');
    document.documentElement.lang = 'id';
    install();
    const script = document.createElement('script');
    script.src = '/assets/app.js';
    document.body.appendChild(script);
    script.dispatchEvent(new Event('error'));
    expect(reload).not.toHaveBeenCalled();
    expect(document.querySelector('#startup-feedback')).toHaveAttribute('data-startup-state', 'failed');
    expect(document.querySelector('#startup-message')).toHaveTextContent('PMO tidak dapat dimulai');
    expect(document.querySelector('#startup-retry')).toBeVisible();
    document.querySelector<HTMLButtonElement>('#startup-retry')?.click();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('offers a manual reload for an entry runtime error before mount without reloading automatically', () => {
    install();
    const entry = new URL('/index.tsx', window.location.href).href;
    const cue = document.querySelector('#startup-feedback');
    expect(cue?.isConnected).toBe(true);
    expect(document.getElementById('startup-screen')?.contains(cue)).toBe(true);
    expect(new URL(entry, window.location.href).origin).toBe(window.location.origin);
    const entryError = new window.ErrorEvent('error', { message: 'entry failed', filename: entry });
    expect(entryError.filename).toBe(entry);
    window.dispatchEvent(entryError);
    window.dispatchEvent(new window.ErrorEvent('error', { message: 'entry failed again', filename: entry }));
    expect(reload).not.toHaveBeenCalled();
    expect(document.querySelector('#startup-feedback')).toHaveAttribute('data-startup-state', 'failed');
    expect(document.querySelector('#startup-retry')).toBeVisible();
    expect(sessionStorage.getItem('pmo_chunk_reloaded')).toBeNull();
    document.querySelector<HTMLButtonElement>('#startup-retry')?.click();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('ignores same-origin runtime errors after the initial cue has been removed', () => {
    install();
    document.querySelector('#startup-feedback')?.remove();
    window.dispatchEvent(new window.ErrorEvent('error', {
      message: 'post-mount failure',
      filename: new URL('/assets/projects-abc.js', window.location.href).href,
    }));
    expect(reload).not.toHaveBeenCalled();
    expect(document.querySelector('#startup-recovery')).not.toBeVisible();
  });

  it('ignores a third-party runtime error before mount', () => {
    install();
    window.dispatchEvent(new window.ErrorEvent('error', {
      message: 'analytics failed',
      filename: 'https://analytics.example.invalid/static/web-vitals.js',
    }));
    expect(reload).not.toHaveBeenCalled();
    expect(document.querySelector('#startup-feedback')).not.toHaveAttribute('data-startup-state', 'failed');
    expect(document.querySelector('#startup-recovery')).not.toBeVisible();
  });
});
