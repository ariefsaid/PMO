import { expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => ({ english: 0, indonesian: 0 }));
vi.mock('date-fns/locale/en-US', () => { loaded.english++; return { enUS: {} }; });
vi.mock('date-fns/locale/id', () => { loaded.indonesian++; return { id: {} }; });
it('resolves the app locale without loading calendar and relative-time dictionaries', async () => {
  vi.resetModules();
  const { getDateLocale, setActiveLocale } = await import('./activeLocale');
  setActiveLocale({ locale: 'id', numberLocale: 'id', timezone: 'UTC' });
  expect(getDateLocale()).toBe('id-ID');
  expect(loaded).toEqual({ english: 0, indonesian: 0 });
});
