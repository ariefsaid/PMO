import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import en from '@/public/locales/en/appUpdate.json';
import id from '@/public/locales/id/appUpdate.json';

function installWaitingWorker() {
  const posted: unknown[] = [];
  const reg = { waiting: { postMessage: (m: unknown) => posted.push(m) }, installing: null, addEventListener: vi.fn(), update: vi.fn().mockResolvedValue(undefined) };
  Object.defineProperty(global.navigator, 'serviceWorker', {
    value: { register: vi.fn().mockResolvedValue(reg), controller: {}, addEventListener: vi.fn() },
    configurable: true,
  });
  Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true });
  return posted;
}

describe('AppUpdateNotice (#3027)', () => {
  beforeEach(async () => {
    vi.resetModules();
    i18next.addResourceBundle('en', 'appUpdate', en, true, true);
    i18next.addResourceBundle('id', 'appUpdate', id, true, true);
    vi.stubGlobal('__BUILD_TIME__', new Date().toISOString());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
  });
  afterEach(async () => {
    await i18next.changeLanguage('en');
    vi.unstubAllGlobals();
  });

  async function open() {
    const posted = installWaitingWorker();
    const pwa = await import('@/src/lib/pwa');
    const { AppUpdateNotice } = await import('./AppUpdateNotice');
    pwa.registerServiceWorker();
    render(<AppUpdateNotice />);
    await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
    return { posted, pwa };
  }

  it('AC-PWA-019: says a new version is ready (English) and updates on the tap', async () => {
    const { posted } = await open();
    expect(screen.getByRole('status')).toHaveTextContent('A new version is ready.');
    await userEvent.click(screen.getByRole('button', { name: 'Update' }));
    expect(posted).toEqual([{ type: 'SKIP_WAITING' }]);
  });

  it('AC-PWA-019: says the same in Bahasa Indonesia', async () => {
    await i18next.changeLanguage('id');
    await open();
    expect(screen.getByRole('status')).toHaveTextContent('Versi baru sudah siap.');
    expect(screen.getByRole('button', { name: 'Perbarui' })).toBeInTheDocument();
  });

  it('AC-PWA-015: tapping Update while a form has unsaved edits asks the person to save first and sends nothing', async () => {
    const { renderHook } = await import('@testing-library/react');
    const unsaved = await import('@/src/lib/unsavedWork');
    renderHook(() => unsaved.useRegisterUnsavedWork(true));
    const { posted } = await open();
    await userEvent.click(screen.getByRole('button', { name: 'Update' }));
    expect(posted).toEqual([]);
    expect(screen.getByRole('status')).toHaveTextContent('Save what you are entering first, then update.');
  });

  it('AC-PWA-019: shows nothing when no newer version is waiting', async () => {
    const pwa = await import('@/src/lib/pwa');
    const { AppUpdateNotice } = await import('./AppUpdateNotice');
    pwa.resetAppUpdateForTests();
    const { container } = render(<AppUpdateNotice />);
    expect(container).toBeEmptyDOMElement();
  });

  it('#3274: through the real catalogue loading path, text is never a raw key (namespace not yet loaded, then arrives)', async () => {
    const { createInstance } = await import('i18next');
    const { initReactI18next, I18nextProvider } = await import('react-i18next');
    const { catalogueBackend, i18nInitOptions } = await import('@/src/lib/i18n');
    const bodies: Record<string, object> = {
      '/locales/id/common.json': {}, '/locales/en/common.json': {},
      '/locales/id/appUpdate.json': id, '/locales/en/appUpdate.json': en,
    };
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('appUpdate')) await gate; // the notice renders before its catalogue arrives
      const body = bodies[url];
      return { ok: Boolean(body), status: body ? 200 : 404, json: async () => body ?? {} };
    }));
    const instance = createInstance();
    await instance.use(catalogueBackend).use(initReactI18next).init(i18nInitOptions('en', instance));
    installWaitingWorker();
    const pwa = await import('@/src/lib/pwa');
    const { AppUpdateNotice } = await import('./AppUpdateNotice');
    pwa.registerServiceWorker();
    render(<I18nextProvider i18n={instance}><AppUpdateNotice /></I18nextProvider>);
    await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('A new version is ready.');
    expect(notice).not.toHaveTextContent(/^ready$/);
    expect(screen.getByRole('button', { name: 'Update' })).toBeInTheDocument();
    release();
  });
});
