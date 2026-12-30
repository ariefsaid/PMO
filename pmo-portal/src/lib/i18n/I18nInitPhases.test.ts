import { expect, it, vi } from 'vitest';

it('initializes translation calls before the full shell wave finishes, while preserving the boot completion promise', async () => {
  const actual = await vi.importActual<typeof import('i18next')>('i18next');
  const i18next = actual.createInstance();
  vi.resetModules();
  vi.doMock('i18next', () => ({ ...actual, default: i18next }));
  const { initI18n, preloadNamespaces } = await import('./index');
  let release!: (value: unknown) => void;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith('/crews.json')) return new Promise((resolve) => { release = resolve; });
    return { ok: true, json: async () => ({ title: 'Ready route' }) };
  }));
  let complete = false;
  preloadNamespaces(['projects']);
  const boot = initI18n('en', ['crews']).then(() => { complete = true; });
  try {
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    expect(vi.mocked(fetch).mock.calls.slice(0, 2).map(([url]) => String(url)))
      .toEqual(['/locales/en/common.json', '/locales/en/projects.json']);
    await vi.waitFor(() => expect(i18next.isInitialized).toBe(true));
    expect(i18next.hasLoadedNamespace('projects')).toBe(true);
    expect(complete).toBe(false);
  } finally {
    if (release) release({ ok: true, json: async () => ({}) });
    await boot;
    vi.unstubAllGlobals();
  }
});

it('gives the English default before init, so a page that draws early has its words', async () => {
  const actual = await vi.importActual<typeof import('i18next')>('i18next');
  const i18next = actual.createInstance();
  vi.resetModules();
  vi.doMock('i18next', () => ({ ...actual, default: i18next }));
  await import('./index');
  expect(i18next.isInitialized).toBeFalsy();
  expect(i18next.t('crews.title', { defaultValue: 'Crews' })).toBe('Crews');
  expect(i18next.getFixedT(null, 'crews')('crews.count', '{{total}} crews', { total: 3 })).toBe('3 crews');
  expect(i18next.t('crews.items', { count: 2, defaultValue_other: 'Crew list' })).toBe('Crew list');
  expect(i18next.t('crews.title')).toBe('crews.title');
});
