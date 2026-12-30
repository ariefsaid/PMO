// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FIRST_INSTALL_DELAY_MS, registerServiceWorker } from './pwa';

describe('registerServiceWorker (#2713)', () => {
  const originalNavigator = global.navigator;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(global, 'navigator', {
      value: originalNavigator,
      configurable: true,
      writable: true,
    });
  });

  it('AC-PWA-005: registers /sw.js with scope "/" when document is already loaded', () => {
    const registerMock = vi.fn().mockResolvedValue({} as ServiceWorkerRegistration);
    Object.defineProperty(global, 'navigator', {
      value: {
        serviceWorker: {
          register: registerMock,
          controller: {},
        },
      },
      configurable: true,
      writable: true,
    });

    Object.defineProperty(document, 'readyState', {
      value: 'complete',
      configurable: true,
      writable: true,
    });

    registerServiceWorker();

    expect(registerMock).toHaveBeenCalledTimes(1);
    expect(registerMock).toHaveBeenCalledWith('/sw.js', { scope: '/' });
  });

  it('AC-PWA-005: defers registration to window load event when document is still loading', () => {
    const registerMock = vi.fn().mockResolvedValue({} as ServiceWorkerRegistration);
    Object.defineProperty(global, 'navigator', {
      value: {
        serviceWorker: {
          register: registerMock,
          controller: {},
        },
      },
      configurable: true,
      writable: true,
    });

    Object.defineProperty(document, 'readyState', {
      value: 'loading',
      configurable: true,
      writable: true,
    });

    const addEventListenerSpy = vi.spyOn(window, 'addEventListener');

    registerServiceWorker();

    expect(registerMock).not.toHaveBeenCalled();
    expect(addEventListenerSpy).toHaveBeenCalledWith('load', expect.any(Function));

    // Simulate window load event
    const loadHandler = addEventListenerSpy.mock.calls.find(([event]) => event === 'load')?.[1] as
      | EventListener
      | undefined;
    expect(loadHandler).toBeDefined();
    loadHandler?.(new Event('load'));

    expect(registerMock).toHaveBeenCalledTimes(1);
    expect(registerMock).toHaveBeenCalledWith('/sw.js', { scope: '/' });
  });

  it('a first install waits until the first screen has had its time, so it never competes for files', () => {
    vi.useFakeTimers();
    try {
      const registerMock = vi.fn().mockResolvedValue({} as ServiceWorkerRegistration);
      Object.defineProperty(global, 'navigator', { value: { serviceWorker: { register: registerMock, controller: null } }, configurable: true, writable: true });
      Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true, writable: true });
      registerServiceWorker();
      vi.advanceTimersByTime(FIRST_INSTALL_DELAY_MS - 1);
      expect(registerMock).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(registerMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('AC-PWA-006: swallows registration rejection gracefully without throwing', async () => {
    const registerMock = vi.fn().mockRejectedValue(new Error('Service Worker disabled by security policy'));
    Object.defineProperty(global, 'navigator', {
      value: {
        serviceWorker: {
          register: registerMock,
          controller: {},
        },
      },
      configurable: true,
      writable: true,
    });

    Object.defineProperty(document, 'readyState', {
      value: 'complete',
      configurable: true,
      writable: true,
    });

    expect(() => registerServiceWorker()).not.toThrow();
    expect(registerMock).toHaveBeenCalledWith('/sw.js', { scope: '/' });
  });

  it('AC-PWA-006: no-ops safely when navigator.serviceWorker is not supported', () => {
    Object.defineProperty(global, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });

    expect(() => registerServiceWorker()).not.toThrow();
  });
});

describe('app update path (#3027)', () => {
  type Listener = () => void;
  function installFakeWorker(opts: { waiting: boolean }) {
    const swListeners: Record<string, Listener[]> = {};
    const posted: unknown[] = [];
    const waiting = opts.waiting ? { postMessage: (m: unknown) => posted.push(m) } : null;
    const reg = { waiting, installing: null, addEventListener: vi.fn(), update: vi.fn().mockResolvedValue(undefined) };
    Object.defineProperty(global, 'navigator', {
      value: {
        serviceWorker: {
          register: vi.fn().mockResolvedValue(reg),
          controller: {},
          addEventListener: (t: string, l: Listener) => { (swListeners[t] ||= []).push(l); },
        },
      },
      configurable: true, writable: true,
    });
    Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true, writable: true });
    return { reg, posted, swListeners };
  }
  const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

  beforeEach(async () => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.stubGlobal('__BUILD_TIME__', new Date().toISOString());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ maxAgeDays: 7, minBuiltAt: '' }) }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('AC-PWA-014: a release waiting behind the running one is announced; a tap switches it on once and the tab reloads', async () => {
    const { reg, posted, swListeners } = installFakeWorker({ waiting: true });
    const pwa = await import('./pwa');
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true });
    pwa.registerServiceWorker();
    await flush();
    expect(pwa.getAppUpdateState().status).toBe('ready');
    expect(reg.update).not.toHaveBeenCalled(); // the browser already checks the worker file on open
    expect(pwa.applyAppUpdate()).toBe(true);
    expect(posted).toEqual([{ type: 'SKIP_WAITING' }]);
    expect(reload).not.toHaveBeenCalled();
    swListeners.controllerchange?.forEach((l) => l());
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('AC-PWA-021: a tap during installation waits for the new controller before reloading', async () => {
    const { reg, swListeners } = installFakeWorker({ waiting: false });
    const changes: (() => void)[] = [];
    const posted: unknown[] = [];
    const worker = { state: 'installing', removeEventListener: vi.fn(), postMessage: (m: unknown) => posted.push(m), addEventListener: (_: string, fn: () => void) => changes.push(fn) };
    Object.assign(reg, { installing: worker });
    const pwa = await import('./pwa');
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true });
    pwa.registerServiceWorker();
    await flush();
    expect(pwa.applyAppUpdate()).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    Object.assign(reg, { waiting: worker, installing: null });
    worker.state = 'installed';
    changes.forEach((fn) => fn());
    expect(posted).toContainEqual({ type: 'SKIP_WAITING' });
    swListeners.controllerchange?.forEach((fn) => fn());
    expect(reload).toHaveBeenCalledTimes(1);
  });

  describe('#3423: a tap on a required update while no new worker is known yet', () => {
    /** The server retired this build, and the check that read so could not fetch the worker file. */
    async function requiredWithoutWorker() {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ minBuiltAt: new Date(Date.now() + 60_000).toISOString() }) }));
      const fake = installFakeWorker({ waiting: false });
      const pwa = await import('./pwa');
      const reload = vi.fn();
      Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true });
      pwa.registerServiceWorker();
      await flush();
      fake.reg.update.mockRejectedValueOnce(new Error('worker file not reached'));
      await pwa.checkForAppUpdate(true);
      expect(pwa.getAppUpdateState().status).toBe('required');
      expect([fake.reg.waiting, fake.reg.installing]).toEqual([null, null]);
      fake.reg.update.mockClear();
      return { ...fake, pwa, reload };
    }

    it('looks for the new release and switches to it, instead of reloading onto the kept old page', async () => {
      const { reg, posted, swListeners, pwa, reload } = await requiredWithoutWorker();
      reg.update.mockImplementation(async () => { Object.assign(reg, { waiting: { postMessage: (m: unknown) => posted.push(m) } }); });
      expect(pwa.applyAppUpdate()).toBe(true);
      await flush();
      expect(reload).not.toHaveBeenCalled();
      expect(posted).toEqual([{ type: 'SKIP_WAITING' }]);
      swListeners.controllerchange?.forEach((l) => l());
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('still reloads when the server has no newer release to give', async () => {
      const { reg, posted, pwa, reload } = await requiredWithoutWorker();
      expect(pwa.applyAppUpdate()).toBe(true);
      await flush();
      expect(reg.update).toHaveBeenCalledTimes(1);
      expect(posted).toEqual([]);
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('does not reload under edits that began while it was looking', async () => {
      const { reg, pwa, reload } = await requiredWithoutWorker();
      const unsaved = await import('./unsavedWork');
      const { renderHook } = await import('@testing-library/react');
      let finish = (): void => undefined;
      reg.update.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
      expect(pwa.applyAppUpdate()).toBe(true);
      const form = renderHook(() => unsaved.useRegisterUnsavedWork(true));
      finish();
      await flush();
      expect(reload).not.toHaveBeenCalled();
      expect(pwa.getAppUpdateState().blockedByEdits).toBe(true);
      form.unmount();
    });
  });

  describe('#3423: the notice first shows in the same moment as the switch without a tap', () => {
    // The notice loads its text through the old worker. The browser drops the switch when that request arrives just after SKIP_WAITING.
    const ENTRY = '/assets/index-AbCd1234.js';
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      const script = document.createElement('script');
      script.type = 'module';
      script.setAttribute('src', ENTRY);
      document.head.appendChild(script);
    });
    afterEach(() => { document.head.querySelectorAll('script[type="module"]').forEach((n) => n.remove()); vi.useRealTimers(); });

    /** A just-opened page on A. The test decides when C installs, when C says which build it is, and when the server's answer lands. */
    async function openOnA() {
      let answer = (): void => undefined;
      const required = { ok: true, json: async () => ({ minBuiltAt: new Date(Date.now() + 60_000).toISOString() }) };
      vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { answer = () => resolve(required); })));
      const { reg } = installFakeWorker({ waiting: false });
      const events: string[] = [];
      const asked: MessagePort[] = [];
      const changes: (() => void)[] = [];
      const releaseC = {
        state: 'installing',
        addEventListener: (_: string, l: () => void) => changes.push(l),
        postMessage: (m: { type: string }, ports?: MessagePort[]) => { if (m.type === 'GET_BUILD') asked.push(ports![0]); else events.push(m.type); },
      };
      const pwa = await import('./pwa');
      pwa.subscribeAppUpdate(() => events.push(`notice:${pwa.getAppUpdateState().status}`));
      pwa.registerServiceWorker();
      await flush();
      await vi.advanceTimersByTimeAsync(pwa.INITIAL_CHECK_DELAY_MS);
      Object.assign(reg, { installing: releaseC });
      reg.addEventListener.mock.calls.find(([type]) => type === 'updatefound')?.[1]();
      return {
        pwa, events,
        installed: () => { Object.assign(reg, { installing: null, waiting: releaseC }); releaseC.state = 'installed'; changes.forEach((l) => l()); },
        serverSaysRequired: async () => { answer(); await flush(); },
        releaseReplies: async () => {
          asked.splice(0).forEach((port) => port.postMessage({ build: 'c', files: ['/assets/index-ZZZZ9999.js'] }));
          await new Promise((r) => setImmediate(r)); // a MessagePort delivers outside the fake clock
          await flush();
        },
      };
    }

    it('required lands between the question to C and its reply: switches without showing the notice', async () => {
      const { pwa, events, installed, serverSaysRequired, releaseReplies } = await openOnA();
      installed();
      await serverSaysRequired();
      await releaseReplies();
      expect(events).toContain('SKIP_WAITING');
      expect(events.filter((e) => e !== 'SKIP_WAITING')).toEqual([]);
      expect(pwa.getAppUpdateState().status).toBe('required');
      await vi.advanceTimersByTimeAsync(pwa.LATE_NOTICE_MS); // still here: the person must hear it
      expect(events.at(-1)).toBe('notice:required');
    });

    it('required lands just after the "ready" notice: the switch waits until the notice has settled', async () => {
      const { pwa, events, installed, serverSaysRequired, releaseReplies } = await openOnA();
      installed();
      await releaseReplies();
      expect(events).toEqual(['notice:ready']);
      await serverSaysRequired();
      await releaseReplies();
      expect(events).toEqual(['notice:ready', 'notice:required']);
      await vi.advanceTimersByTimeAsync(pwa.NOTICE_SETTLE_MS);
      await releaseReplies();
      expect(events).toEqual(['notice:ready', 'notice:required', 'SKIP_WAITING']);
    });

    it('C finishes installing just after the "required" notice: the switch waits until the notice has settled', async () => {
      const { pwa, events, installed, serverSaysRequired, releaseReplies } = await openOnA();
      await serverSaysRequired();
      expect(events).toEqual(['notice:required']);
      installed();
      await releaseReplies();
      expect(events).toEqual(['notice:required']);
      await vi.advanceTimersByTimeAsync(pwa.NOTICE_SETTLE_MS);
      await releaseReplies();
      expect(events).toEqual(['notice:required', 'SKIP_WAITING']);
    });

    it('does not switch when typing began while the notice settled', async () => {
      const { pwa, events, installed, serverSaysRequired, releaseReplies } = await openOnA();
      const unsaved = await import('./unsavedWork');
      const { renderHook } = await import('@testing-library/react');
      await serverSaysRequired();
      installed();
      await releaseReplies();
      const form = renderHook(() => unsaved.useRegisterUnsavedWork(true));
      await vi.advanceTimersByTimeAsync(pwa.NOTICE_SETTLE_MS);
      await releaseReplies();
      expect(events).toEqual(['notice:required']);
      form.unmount();
    });
  });

  describe('#3274: the waiting build is the build already running', () => {
    const ENTRY = '/assets/index-AbCd1234.js';
    const answering = (files: string[]) => ({
      postMessage: (_m: unknown, ports?: MessagePort[]) => { ports?.[0].postMessage({ build: 'x', files }); },
    });
    beforeEach(() => {
      const script = document.createElement('script');
      script.type = 'module';
      script.setAttribute('src', ENTRY);
      document.head.appendChild(script);
    });
    afterEach(() => { document.head.querySelectorAll('script[type="module"]').forEach((n) => n.remove()); });

    it('no notice when the waiting worker lists the page\'s own entry file (page shell already refreshed to that build)', async () => {
      const { reg } = installFakeWorker({ waiting: true });
      (reg as unknown as { waiting: unknown }).waiting = answering([ENTRY, '/assets/x-11111111.css']);
      const pwa = await import('./pwa');
      pwa.registerServiceWorker();
      await vi.waitFor(() => expect(reg.update).not.toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 50));
      expect(pwa.getAppUpdateState().status).toBe('none');
    });

    it('notice when the waiting worker is a different build', async () => {
      const { reg } = installFakeWorker({ waiting: true });
      (reg as unknown as { waiting: unknown }).waiting = answering(['/assets/index-ZZZZ9999.js']);
      const pwa = await import('./pwa');
      pwa.registerServiceWorker();
      await vi.waitFor(() => expect(pwa.getAppUpdateState().status).toBe('ready'));
    });

    it('a worker that never replies is treated as newer', async () => {
      const { reg } = installFakeWorker({ waiting: true });
      (reg as unknown as { waiting: unknown }).waiting = { postMessage: () => undefined };
      const pwa = await import('./pwa');
      await expect(pwa.waitingIsNewer((reg as unknown as { waiting: ServiceWorker }).waiting, 20)).resolves.toBe(true);
    });
  });

  it('AC-PWA-014: another open tab is not reloaded when this one is not the tab that tapped', async () => {
    const { swListeners } = installFakeWorker({ waiting: true });
    const pwa = await import('./pwa');
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true });
    pwa.registerServiceWorker();
    await flush();
    swListeners.controllerchange?.forEach((l) => l());
    expect(reload).not.toHaveBeenCalled();
  });

  it('AC-PWA-015: with unsaved edits the tap does nothing but ask the person to save first; after saving it applies', async () => {
    const { posted } = installFakeWorker({ waiting: true });
    const pwa = await import('./pwa');
    const unsaved = await import('./unsavedWork');
    const { renderHook } = await import('@testing-library/react');
    const form = renderHook(() => unsaved.useRegisterUnsavedWork(true));
    pwa.registerServiceWorker();
    await flush();
    expect(pwa.applyAppUpdate()).toBe(false);
    expect(posted).toEqual([]);
    expect(pwa.getAppUpdateState().blockedByEdits).toBe(true);
    form.unmount(); // saved or closed
    expect(pwa.applyAppUpdate()).toBe(true);
    expect(posted).toEqual([{ type: 'SKIP_WAITING' }]);
  });

  it('AC-PWA-016: old-version fixture — a client older than the age limit, or below the server\'s minimum, is too old; a fresh one is not', async () => {
    const { isClientTooOld } = await import('./pwa');
    const now = Date.parse('2026-12-01T00:00:00Z');
    expect(isClientTooOld('2026-11-30T00:00:00Z', now, null)).toBe(false);
    expect(isClientTooOld('2026-11-24T00:00:00Z', now, null)).toBe(false); // 7 days: still allowed
    expect(isClientTooOld('2026-11-23T23:00:00Z', now, null)).toBe(true); // over 7 days
    expect(isClientTooOld('2026-11-30T00:00:00Z', now, { minBuiltAt: '2026-11-30T12:00:00Z' })).toBe(true); // server says too old
    expect(isClientTooOld('2026-11-30T00:00:00Z', now, { minBuiltAt: '2026-11-29T00:00:00Z' })).toBe(false);
    expect(isClientTooOld('2026-11-30T00:00:00Z', now, { maxAgeDays: 0.5 })).toBe(true); // server may shorten the age limit
    expect(isClientTooOld('not a date', now, null)).toBe(false);
  });

  it('AC-PWA-016: an old client with a newer release waiting switches it on at once on open, with no tap and no one mid-entry', async () => {
    vi.stubGlobal('__BUILD_TIME__', new Date(Date.now() - 9 * 86_400_000).toISOString());
    const { posted } = installFakeWorker({ waiting: true });
    const pwa = await import('./pwa');
    pwa.registerServiceWorker();
    await flush();
    expect(pwa.getAppUpdateState().status).toBe('required');
    expect(posted).toEqual([{ type: 'SKIP_WAITING' }]);
  });

  it('AC-PWA-016: the server naming a newer minimum makes the update required even for a young client (read once the opening screen is up)', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ minBuiltAt: new Date(Date.now() + 60_000).toISOString() }) }));
    installFakeWorker({ waiting: true });
    const pwa = await import('./pwa');
    pwa.registerServiceWorker();
    await flush();
    expect(pwa.getAppUpdateState().status).toBe('ready');
    await vi.advanceTimersByTimeAsync(3100);
    expect(pwa.getAppUpdateState().status).toBe('required');
    vi.useRealTimers();
  });

  it('AC-PWA-016: an old client with unsaved edits is NOT switched under them', async () => {
    vi.stubGlobal('__BUILD_TIME__', new Date(Date.now() - 9 * 86_400_000).toISOString());
    const { posted } = installFakeWorker({ waiting: true });
    const pwa = await import('./pwa');
    const unsaved = await import('./unsavedWork');
    const { renderHook } = await import('@testing-library/react');
    renderHook(() => unsaved.useRegisterUnsavedWork(true));
    pwa.registerServiceWorker();
    await flush();
    expect(posted).toEqual([]);
    expect(pwa.getAppUpdateState().status).toBe('required');
  });

  it('AC-PWA-017: returning to the tab and navigating each look for a newer release, spaced apart', async () => {
    const { reg } = installFakeWorker({ waiting: false });
    const pwa = await import('./pwa');
    pwa.registerServiceWorker();
    await flush();
    reg.update.mockClear();
    pwa.noteNavigation(); // inside the spacing window of the open check
    await flush();
    expect(reg.update).not.toHaveBeenCalled();
    await pwa.checkForAppUpdate(true);
    expect(reg.update).toHaveBeenCalledTimes(1);
  });

  it('AC-PWA-018: sign-out leaves only build files on the device', async () => {
    const { FakeCacheStorage } = await import('../../test/support/swHarness');
    const storage = new FakeCacheStorage(window.location.origin);
    const build = await storage.open('pmo-app-b1');
    const ok = () => new Response('x');
    await build.put('/assets/index-AAAAAAAA.js', ok());
    await build.put('/catalogues/0123456789ab/en/common.json', ok());
    await build.put('/index.html', ok());
    await build.put('/rest/v1/projects', ok()); // must never be there; the purge is a backstop
    await build.put('/api/answer', ok());
    await storage.open('stray-data-cache').then((c) => c.put('/rest/v1/x', ok()));
    vi.stubGlobal('caches', storage);
    const { purgeNonBuildCaches } = await import('./pwa');
    await purgeNonBuildCaches();
    expect(await storage.keys()).toEqual(['pmo-app-b1']);
    expect(storage.allKeptPaths().sort()).toEqual(['/assets/index-AAAAAAAA.js', '/catalogues/0123456789ab/en/common.json', '/index.html']);
  });
});
