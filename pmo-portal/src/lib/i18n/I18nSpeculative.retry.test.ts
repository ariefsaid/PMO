// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

it('retries a failed speculative catalogue when the profile resolves', async () => {
  const actual = await vi.importActual<typeof import('i18next')>('i18next');
  vi.resetModules();
  vi.doMock('i18next', () => ({ ...actual, default: actual.createInstance() }));
  const { initI18n, preloadNamespaces } = await import('./index');
  let projectReads = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    if (String(input) === '/locales/en/projects.json' && ++projectReads === 1) return { ok: false, status: 503 };
    return { ok: true, json: async () => ({ title: 'Projects loaded' }) };
  }));
  try {
    preloadNamespaces(['projects']);
    await vi.waitFor(() => expect(projectReads).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const instance = await initI18n('en');
    expect(instance.t('projects:title')).toBe('Projects loaded');
    expect(projectReads).toBe(2);
  } finally {
    vi.unstubAllGlobals();
    vi.doUnmock('i18next');
  }
});

it('does not serve an early catalogue after the document departs', async () => {
  const actual = await vi.importActual<typeof import('i18next')>('i18next');
  vi.resetModules();
  vi.doMock('i18next', () => ({ ...actual, default: actual.createInstance() }));
  const { catalogueBackend, preloadNamespaces } = await import('./index');
  localStorage.removeItem('pmo:catalogue-locale');
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ title: 'Loaded' }) })));
  try {
    preloadNamespaces(['projects']);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
    const callback = vi.fn();
    catalogueBackend.read!('en', 'projects', callback);
    expect(callback).toHaveBeenCalledWith(expect.any(Error), false);
  } finally {
    window.dispatchEvent(new Event('pageshow'));
    vi.unstubAllGlobals();
    vi.doUnmock('i18next');
  }
});
