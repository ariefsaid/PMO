/**
 * #3388 — the inline boot watchdog in index.html. Evaluates the shipped script (not a copy) against a fake
 * location/storage, so the test fails if the real block changes behaviour.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
const code = /<script id="boot-watchdog">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';

function run(opts: { guard?: boolean; booted?: boolean; content?: boolean; lang?: string | null; nav?: string } = {}) {
  document.documentElement.removeAttribute('data-booted');
  document.body.innerHTML = '<div id="root"></div>';
  if (opts.booted) document.documentElement.setAttribute('data-booted', '1');
  if (opts.content) document.getElementById('root')!.innerHTML = '<main>app</main>';
  const store = new Map<string, string>();
  if (opts.guard) store.set('pmo_boot_reload', '1');
  const reload = vi.fn();
  const local = { getItem: () => opts.lang ?? null };
  const session = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  new Function('document', 'location', 'localStorage', 'sessionStorage', 'navigator', 'setTimeout', code)(
    document, { reload }, local, session, { language: opts.nav ?? 'en-US' }, setTimeout,
  );
  vi.advanceTimersByTime(6000);
  return { reload, store };
}

describe('AC-BOOT-001 boot watchdog (#3388)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('has the inline script', () => expect(code).toContain('pmo_boot_reload'));

  it('empty root, no boot mark: reloads once and sets the guard', () => {
    const { reload, store } = run();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(store.get('pmo_boot_reload')).toBe('1');
    expect(document.getElementById('boot-recovery')).toBeNull();
  });

  it('guard already set: no reload, shows the English panel with Reload and a sign-in link', () => {
    const { reload } = run({ guard: true });
    expect(reload).not.toHaveBeenCalled();
    const panel = document.getElementById('boot-recovery')!;
    expect(panel.querySelector('[role="alert"]')).not.toBeNull();
    expect(panel.querySelector('button')!.textContent).toBe('Reload');
    expect(panel.querySelector('a')!.getAttribute('href')).toBe('/login');
    panel.querySelector('button')!.click();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('panel follows the saved language, else the browser language', () => {
    run({ guard: true, lang: 'id', nav: 'en-US' });
    expect(document.querySelector('#boot-recovery button')!.textContent).toBe('Muat ulang');
    run({ guard: true, nav: 'id-ID' });
    expect(document.querySelector('#boot-recovery button')!.textContent).toBe('Muat ulang');
    run({ guard: true, lang: 'en', nav: 'id-ID' });
    expect(document.querySelector('#boot-recovery button')!.textContent).toBe('Reload');
  });

  it('a booted app, or a root with content, is left alone', () => {
    for (const opts of [{ booted: true }, { content: true }]) {
      const { reload, store } = run(opts);
      expect(reload).not.toHaveBeenCalled();
      expect(store.size).toBe(0);
      expect(document.getElementById('boot-recovery')).toBeNull();
    }
  });
});
