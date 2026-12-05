// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

// Fresh real i18next instance so we exercise the shipped boot + preload + deferred-fallback paths.
vi.mock('i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('i18next')>();
  return { ...actual, default: actual.createInstance({ react: { useSuspense: false } }) };
});

vi.mock('@/src/lib/lazyWithPreload', () => ({
  lazyWithPreload: () => ({ preload: async () => ({}) }),
}));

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

import { I18nProvider } from './I18nProvider';
import { RouteCatalogues } from './RouteCatalogues';
import { i18next, initI18n, resetI18nForTests } from './index';
import { preloadForPath } from '@/App';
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

describe('cold lazy route catalogue readiness', () => {
  // #3392: the fence used react-i18next's suspense promise, and `loadNamespaces` waits for EVERY
  // namespace in i18next's `options.ns` — so one slow shell-only catalogue held the page. The fence
  // must wait for the namespaces it is given, and only those.
  it('renders its page while a boot catalogue it never names is still pending (#3392)', async () => {
    let releaseCommon!: (value: unknown) => void;
    let releaseImprest!: (value: unknown) => void;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/common.json')) return new Promise((resolve) => { releaseCommon = resolve; });
      if (url.endsWith('/imprest.json')) return new Promise((resolve) => { releaseImprest = resolve; });
      return { ok: true, status: 200, json: async () => ({}) };
    }));
    // The shipped boot: init, then the boot wave (`common` + the shell-only `imprest`) in flight.
    void initI18n('en', ['common', 'imprest']);
    await waitFor(() => {
      expect(releaseCommon).toBeTypeOf('function');
      expect(releaseImprest).toBeTypeOf('function');
    });
    render(<React.Suspense fallback={<p>wait</p>}>
      <RouteCatalogues namespaces={['common']}><p>page</p></RouteCatalogues>
    </React.Suspense>);
    try {
      await act(async () => { releaseCommon({ ok: true, status: 200, json: async () => ({ title: 'Ready' }) }); });
      expect(await screen.findByText('page')).toBeVisible();
    } finally {
      await act(async () => { releaseImprest({ ok: true, status: 200, json: async () => ({}) }); });
    }
  });

  it('paints the page on an instance with no catalogue backend, as i18next calls it ready', async () => {
    // i18next's own `hasLoadedNamespace` treats "no backend module" as ready (the English source
    // string is the answer). A fence that waits anyway suspends forever, which is exactly what every
    // suite rendering the real AppRoutes against the shared unit instance (no catalogue backend) hit.
    await i18next.init({ lng: 'en', initImmediate: false });
    render(<React.Suspense fallback={<p>wait</p>}>
      <RouteCatalogues namespaces={['administration']}><p>page</p></RouteCatalogues>
    </React.Suspense>);
    expect(await screen.findByText('page')).toBeVisible();
  });

  it('does not hold a ready Projects route behind an unrelated shell catalogue', async () => {
    authState.loading = false;
    authState.session = { user: { id: 'u1' } };
    authState.currentUser = { id: 'u1', org_id: 'org-1', role: 'Finance', locale: 'en', timezone: 'Asia/Jakarta' };
    let release!: (value: unknown) => void;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/crews.json')) return new Promise((resolve) => { release = resolve; });
      return { ok: true, status: 200, json: async () => ({ title: 'Ready route' }) };
    }));
    const LazyRoute = React.lazy(async () => ({ default: function Projects() {
      const { t } = useTranslation('projects');
      return <h1>{t('title', 'Ready route').toLowerCase()}</h1>;
    } }));
    preloadForPath('/projects');
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider><React.Suspense fallback={<p>Loading route</p>}>
        <RouteCatalogues namespaces={['projects']}><LazyRoute /></RouteCatalogues>
      </React.Suspense></I18nProvider>
    </QueryClientProvider>);
    await waitFor(() => expect(release).toBeTypeOf('function'));
    try {
      expect(await screen.findByRole('heading', { name: 'ready route' })).toBeVisible();
    } finally {
      await act(async () => { release({ ok: true, status: 200, json: async () => ({}) }); });
    }
  });

  it.each([true, false])('holds an already downloaded lazy route until its catalogue attempt settles (success=%s)', async (success) => {
    authState.loading = false;
    authState.session = { user: { id: 'u1' } };
    authState.currentUser = { id: 'u1', org_id: 'org-1', role: 'Finance', locale: 'en', timezone: 'Asia/Jakarta' };
    let release!: (value: unknown) => void;
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      if (url.endsWith('/waitingList.json')) return new Promise((resolve) => { release = resolve; });
      return { ok: true, status: 200, json: async () => ({}) };
    }));
    const renders = vi.fn();
    const downloaded = Promise.resolve({ default: function ReadyRoute() {
      const { t } = useTranslation('waitingList');
      renders();
      return <h1>{t('title', 'Ready route').toLowerCase()}</h1>;
    } });
    const LazyRoute = React.lazy(() => downloaded);
    preloadForPath('/approvals');
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider><React.Suspense fallback={<p>Loading route</p>}>
        <RouteCatalogues namespaces={['waitingList']}><LazyRoute /></RouteCatalogues>
      </React.Suspense></I18nProvider>
    </QueryClientProvider>);
    await waitFor(() => expect(requests.some((url) => url.endsWith('/waitingList.json'))).toBe(true));
    expect(renders).not.toHaveBeenCalled();
    expect(screen.getByText('Loading route')).toBeInTheDocument();
    await act(async () => { release({ ok: success, status: success ? 200 : 503, json: async () => ({ title: 'Ready route' }) }); });
    expect(await screen.findByRole('heading', { name: 'ready route' })).toBeVisible();
  });

  it('a person signing in adds a catalogue without React warning about a changing hook dependency list', async () => {
    authState.loading = false;
    authState.session = { user: { id: 'u1' } };
    authState.currentUser = { id: 'u1', org_id: 'org-1', role: 'Finance', locale: 'en', timezone: 'Asia/Jakarta' };
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })));
    const tree = (namespaces: string[]) => (
      <I18nProvider><React.Suspense fallback={<p>Loading</p>}><RouteCatalogues namespaces={namespaces}><p>Shell</p></RouteCatalogues></React.Suspense></I18nProvider>
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(<QueryClientProvider client={client}>{tree(['common'])}</QueryClientProvider>);
    expect(await screen.findByText('Shell')).toBeVisible();
    view.rerender(<QueryClientProvider client={client}>{tree(['common', 'home'])}</QueryClientProvider>);
    expect(await screen.findByText('Shell')).toBeVisible();
    expect(warn.mock.calls.map((call) => String(call[0]) + String(call[1] ?? '')).filter((text) => /changed size/i.test(text))).toEqual([]);
  });
});
