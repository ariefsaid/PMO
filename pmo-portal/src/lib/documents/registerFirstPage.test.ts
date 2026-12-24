import { afterEach, expect, it, vi } from 'vitest';
import { initI18n, resetI18nForTests } from '@/src/lib/i18n';
import { documentRegisterFirstPageQuery } from './registerFirstPage';

// The shared test setup starts the translator without its file loader, so this test needs a new one.
vi.mock('i18next', async (original) => {
  const actual = await original<typeof import('i18next')>();
  return { ...actual, default: actual.createInstance({ react: { useSuspense: false } }) };
});
vi.mock('@/src/lib/repositories', () => ({ repositories: { document: { listRegisterPage: vi.fn() } } }));
afterEach(() => { resetI18nForTests(); vi.unstubAllGlobals(); });

const serve = () => vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL) => {
  const body = { '/locales/id/status.json': { document: { draft: 'Draf' } }, '/locales/id/project.json': { documentCategory: { drawing: 'Gambar' } } }[String(url)] ?? {};
  return { ok: true, status: 200, json: () => Promise.resolve(body) };
}));

it('names the statuses and categories in Indonesian for an Indonesian session, because the names are in the key', async () => {
  serve(); resetI18nForTests();
  const asked = documentRegisterFirstPageQuery('org-1', 'p1'); // the app can ask before the language has started
  await initI18n('id');
  const options = (await asked)!.queryKey[4];
  expect(options.statusLabels?.Draft).toBe('Draf');
  expect(options.categoryLabels?.Drawing).toBe('Gambar');
});
