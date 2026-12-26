// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

// Fresh real i18next instance so we exercise the shipped boot + preload + deferred-fallback paths.
vi.mock('i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('i18next')>();
  return { ...actual, default: actual.createInstance({ react: { useSuspense: false } }) };
});

const authState = vi.hoisted(() => ({
  loading: true,
  session: null as { user: { id: string } } | null,
  currentUser: null as Record<string, unknown> | null,
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    loading: authState.loading,
    session: authState.session,
    currentUser: authState.currentUser,
    role: authState.currentUser?.role ?? null,
    profileError: null,
    profileErrorKind: null,
    refreshCurrentUser: vi.fn(),
    signOut: vi.fn(),
  }),
}));

vi.mock('@/src/lib/db/orgs', () => ({
  getOrgLocaleDefaults: vi.fn(async () => ({
    defaultLocale: 'en',
    defaultNumberLocale: 'en-US',
    defaultTimezone: 'Asia/Jakarta',
  })),
}));
vi.mock('@/src/hooks/useOrgTerminology', () => ({ useApplyOrgTerminology: () => {} }));
vi.mock('@/src/hooks/useOrgRoleNames', () => ({ useApplyOrgRoleNames: () => {} }));
vi.mock('@/src/hooks/useOrgStageNames', () => ({ useApplyOrgStageNames: () => {} }));

import { getOrgLocaleDefaults } from '@/src/lib/db/orgs';
import { I18nProvider } from './I18nProvider';
import { i18next, resetI18nForTests } from './index';
import { AppRoutes, preloadForPath } from '@/appRoutes';
import { ApprovalsPage } from '@/routePreload';
import { MemoryRouter } from 'react-router';
import { resetActiveLocale } from '@/src/lib/locale/activeLocale';

beforeEach(() => {
  authState.loading = true;
  authState.session = null;
  authState.currentUser = null;
  resetI18nForTests();
  delete i18next.options.resources;
  resetActiveLocale();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetI18nForTests();
  delete i18next.options.resources;
  resetActiveLocale();
});

const renders = vi.hoisted(() => vi.fn());
vi.mock('@/pages/Approvals', () => ({ default: function DownloadedApprovals() {
  const { t } = useTranslation('waitingList');
  renders();
  return <h1>{t('title', 'Approvals ready').toLowerCase()}</h1>;
} }));

it('the shipped AppRoutes shows downloaded Approvals in the fallback language while its namespace loads, then switches to the catalogue', async () => {
  renders.mockClear();
  authState.loading = false;
  authState.session = { user: { id: 'u1' } };
  authState.currentUser = { id: 'u1', org_id: 'org-1', role: 'Project Manager', locale: 'en', timezone: 'Asia/Jakarta' };
  let release!: (value: unknown) => void;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith('/waitingList.json')) return new Promise((resolve) => { release = resolve; });
    return { ok: true, status: 200, json: async () => ({}) };
  }));
  preloadForPath('/approvals');
  await ApprovalsPage.preload();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <I18nProvider><MemoryRouter initialEntries={['/approvals']}><AppRoutes /></MemoryRouter></I18nProvider>
  </QueryClientProvider>);
  await waitFor(() => expect(release).toBeTypeOf('function'));
  try {
    // The route renders at once; its words are the built-in ones until the catalogue arrives.
    expect(await screen.findByRole('heading', { name: 'approvals ready' })).toBeVisible();
    expect(renders).toHaveBeenCalled();
  } finally {
    await act(async () => { release({ ok: true, status: 200, json: async () => ({ title: 'Approvals from the catalogue' }) }); });
  }
  expect(await screen.findByRole('heading', { name: 'approvals from the catalogue' })).toBeVisible();
});

it('shows the English words, not nothing, while a person without a saved language waits for the organisation language', async () => {
  authState.loading = false;
  authState.session = { user: { id: 'u1' } };
  authState.currentUser = { id: 'u1', org_id: 'org-1', role: 'Project Manager', locale: null, timezone: null };
  vi.mocked(getOrgLocaleDefaults).mockReturnValue(new Promise(() => {}));
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })));
  await ApprovalsPage.preload();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <I18nProvider><MemoryRouter initialEntries={['/approvals']}><AppRoutes /></MemoryRouter></I18nProvider>
  </QueryClientProvider>);
  expect(await screen.findByRole('heading', { name: 'approvals ready' })).toBeVisible();
  expect(i18next.isInitialized).toBeFalsy();
});
