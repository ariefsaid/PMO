import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';

// ── Mock analyticsClient ─────────────────────────────────────────────────
const analytics = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  identify: vi.fn(),
  register: vi.fn(),
  reset: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock('./client', () => ({
  analyticsClient: analytics,
}));

// ── Mock config (stable reference so useEffect deps don't loop) ──────────
const mockConfig = vi.hoisted(() => ({
  enabled: true,
  demoMode: false,
  replayAndAutocapture: false,
  posthogKey: 'ph_test',
  posthogHost: 'https://us.i.posthog.com',
  appEnv: 'test',
  isProd: false,
  demoAudience: 'internal' as 'prospect' | 'internal',
  demoAccount: 'local',
}));

const mockPersistDemoContext = vi.hoisted(() => vi.fn());
const mockSafeSessionStorage = vi.hoisted(() => vi.fn<() => Pick<Storage, 'getItem' | 'setItem'> | undefined>());

vi.mock('./config', () => ({
  getAnalyticsConfig: () => mockConfig,
  persistDemoContext: mockPersistDemoContext,
  safeSessionStorage: () => mockSafeSessionStorage(),
}));

// Plans S4 (FR-PLN-016): the org-plan group property is its own hook with its own suite
// (src/hooks/useOrgPlanGroup.test.tsx). Stubbed here because this provider test has no
// QueryClientProvider — the hook's plan query would otherwise throw, and its behaviour is not what
// this suite asserts.
vi.mock('@/src/hooks/useOrgPlanGroup', () => ({ useOrgPlanGroup: () => {} }));

// Same reason: no QueryClientProvider here; useRouteFirstData has its own suite.
vi.mock('./useRouteFirstData', () => ({ useRouteFirstData: () => {} }));

// ── Mock useAuth ─────────────────────────────────────────────────────────
import { AuthContext } from '@/src/auth/AuthContext';
import type { AuthContextValue } from '@/src/auth/AuthContext';

import { createJobAttempt, trackJobStarted, trackJobDone } from './jobs';
import { AnalyticsProvider } from './AnalyticsProvider';

beforeEach(() => {
  vi.clearAllMocks();
  // By default the safe accessor resolves to the real jsdom storage, matching production.
  mockSafeSessionStorage.mockReset().mockReturnValue(window.sessionStorage);
});

/** Helper: build a minimal auth context value. */
function makeAuthCtx(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    session: null,
    currentUser: null,
    role: null,
    loading: false,
    profileError: null,
    profileErrorKind: null,
    signInWithPassword: vi.fn(),
    signInWithMagicLink: vi.fn(),
    signInWithMicrosoft: vi.fn(),
    requestPasswordReset: vi.fn(),
    updatePassword: vi.fn(),
    resendEmailConfirmation: vi.fn(),
    signOut: vi.fn(),
    refreshCurrentUser: vi.fn(),
    ...overrides,
  };
}

/** Render the provider tree with a MemoryRouter and optional initial URL. */
function renderTree(
  authCtx: AuthContextValue,
  initialEntries: string[] = ['/projects'],
) {
  return render(
    <AuthContext.Provider value={authCtx}>
      <MemoryRouter initialEntries={initialEntries}>
        <AnalyticsProvider>
          <Routes>
            <Route path="*" element={<div data-testid="page">ok</div>} />
          </Routes>
        </AnalyticsProvider>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('AnalyticsProvider', () => {
  it('AC-PH-002: inits analyticsClient on mount', () => {
    renderTree(makeAuthCtx());
    expect(analytics.init).toHaveBeenCalledWith(mockConfig, { defer: true });
  });

  it('AC-PH-002: registers environment context on mount (non-demo)', () => {
    renderTree(makeAuthCtx());
    expect(analytics.register).toHaveBeenCalledWith(
      expect.objectContaining({
        environment: 'test',
        demo_audience: undefined,
        demo_account: undefined,
      }),
    );
  });

  it('AC-PH-002: registers demo context when demoMode is on', () => {
    // Override config to simulate demo mode
    const originalDemoMode = mockConfig.demoMode;
    const originalAudience = mockConfig.demoAudience;
    const originalAccount = mockConfig.demoAccount;
    mockConfig.demoMode = true;
    mockConfig.demoAudience = 'prospect';
    mockConfig.demoAccount = 'comp1';

    renderTree(makeAuthCtx());
    expect(analytics.register).toHaveBeenCalledWith(
      expect.objectContaining({
        environment: 'test',
        demo_audience: 'prospect',
        demo_account: 'comp1',
      }),
    );

    // Restore
    mockConfig.demoMode = originalDemoMode;
    mockConfig.demoAudience = originalAudience;
    mockConfig.demoAccount = originalAccount;
  });

  it('persists demo context when demoMode is on', () => {
    const originalDemoMode = mockConfig.demoMode;
    const originalAudience = mockConfig.demoAudience;
    const originalAccount = mockConfig.demoAccount;
    mockConfig.demoMode = true;
    mockConfig.demoAudience = 'prospect';
    mockConfig.demoAccount = 'comp1';

    renderTree(makeAuthCtx());
    expect(mockPersistDemoContext).toHaveBeenCalledWith(mockConfig, window.sessionStorage);

    // Restore
    mockConfig.demoMode = originalDemoMode;
    mockConfig.demoAudience = originalAudience;
    mockConfig.demoAccount = originalAccount;
  });

  // A browser that blocks storage access throws the moment `window.sessionStorage` is
  // touched. The provider must hand persistence the SAFE accessor's result — never
  // evaluate the raw global — so a blocked storage cannot crash the mount.
  it('persists via the safe storage accessor, tolerating a blocked storage', () => {
    const blockedStorage = {
      getItem: () => {
        throw new DOMException('Access is denied for this document', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('Access is denied for this document', 'SecurityError');
      },
    };
    mockSafeSessionStorage.mockReturnValue(blockedStorage);
    const originalDemoMode = mockConfig.demoMode;
    mockConfig.demoMode = true;
    try {
      expect(() => renderTree(makeAuthCtx())).not.toThrow();
      expect(mockPersistDemoContext).toHaveBeenCalledWith(mockConfig, blockedStorage);
    } finally {
      mockConfig.demoMode = originalDemoMode;
    }
  });

  it('does NOT persist demo context when demoMode is off', () => {
    renderTree(makeAuthCtx());
    expect(mockPersistDemoContext).not.toHaveBeenCalled();
  });

  it('AC-PH-011: initial /projects/<uuid>?x=y captures app_route_viewed with route "/projects/:projectId"', () => {
    renderTree(makeAuthCtx(), ['/projects/d0000000-0000-0000-0000-000000000001?x=y']);
    expect(analytics.capture).toHaveBeenCalledWith(
      'app_route_viewed',
      expect.objectContaining({
        route: '/projects/:projectId',
        module: 'projects',
      }),
    );
    // Ensure no raw UUID or query string leaks
    const calls = analytics.capture.mock.calls.filter(
      (c: unknown[]) => c[0] === 'app_route_viewed',
    );
    for (const call of calls) {
      const props = call[1] as Record<string, unknown>;
      expect(JSON.stringify(props)).not.toContain('d0000000');
      expect(JSON.stringify(props)).not.toContain('x=y');
    }
  });

  it('AC-PH-009: currentUser triggers identify with userId/role/orgId, no PII', async () => {
    const authCtx = makeAuthCtx({
      currentUser: {
        id: 'u1',
        full_name: 'Alice Manager',
        email: 'alice@acme.test',
        role: 'Project Manager',
        org_id: 'o1',
        company_id: null,
        avatar_url: null,
        title: null,
        location: null,
        manager_id: null,
        built_in_role: null,
        skills: [],
        utilization: null,
        status: 'active',
        created_at: '',
        updated_at: '',
        // #468: nullable preference columns (0198) — a profile that has stated none.
        locale: null, number_locale: null, timezone: null,
      },
      role: 'Project Manager',
    });

    renderTree(authCtx);

    await waitFor(() => {
      expect(analytics.identify).toHaveBeenCalledWith({
        userId: 'u1',
        role: 'Project Manager',
        orgId: 'o1',
      });
    });

    // Verify no email/name in identify calls
    const identifyCalls = analytics.identify.mock.calls;
    for (const call of identifyCalls) {
      const arg = call[0] as Record<string, unknown>;
      expect(arg).not.toHaveProperty('email');
      expect(arg).not.toHaveProperty('full_name');
    }
  });

  it('AC-PH-010: transition from user to null calls reset() then re-registers base context', async () => {
    const profile = {
      id: 'u1',
      full_name: 'Alice Manager',
      email: 'alice@acme.test',
      role: 'Project Manager' as const,
      org_id: 'o1',
      company_id: null,
      avatar_url: null,
      title: null,
      location: null,
      manager_id: null,
      built_in_role: null,
      skills: [] as string[],
      utilization: null,
      status: 'active' as const,
      created_at: '',
      updated_at: '',
      // #468: nullable preference columns (0198) — a profile that has stated none.
      locale: null, number_locale: null, timezone: null,
    };

    const { rerender } = render(
      <AuthContext.Provider
        value={makeAuthCtx({ currentUser: profile, role: 'Project Manager' })}
      >
        <MemoryRouter>
          <AnalyticsProvider>
            <div />
          </AnalyticsProvider>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    // Should have identified the user
    await waitFor(() => {
      expect(analytics.identify).toHaveBeenCalled();
    });

    analytics.reset.mockClear();
    analytics.register.mockClear();

    const attempt = createJobAttempt('CF-HR-5');
    attempt.start();
    trackJobStarted('AR-4');
    // Transition to signed-out
    rerender(
      <AuthContext.Provider value={makeAuthCtx()}>
        <MemoryRouter>
          <AnalyticsProvider>
            <div />
          </AnalyticsProvider>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    await waitFor(() => {
      expect(analytics.reset).toHaveBeenCalledTimes(1);
    });

    attempt.done();
    trackJobDone('AR-4');
    expect(analytics.capture).not.toHaveBeenCalledWith('user_job_done', expect.anything());
    // After reset, base context must be re-registered
    expect(analytics.register).toHaveBeenCalledWith({
      environment: 'test',
      demo_audience: undefined,
      demo_account: undefined,
    });

    // Verify order: reset was called before the final register
    const resetOrder = Math.max(...analytics.reset.mock.invocationCallOrder);
    const registerOrder = Math.max(...analytics.register.mock.invocationCallOrder);
    expect(resetOrder).toBeLessThan(registerOrder);
  });

  it('does not call reset on mount when no user was previously identified', () => {
    renderTree(makeAuthCtx());
    expect(analytics.reset).not.toHaveBeenCalled();
  });

  it('does not emit duplicate app_route_viewed when role hydrates on the same route', async () => {
    // First render: no user, role=null, route=/projects
    const authCtxNoUser = makeAuthCtx();
    const { rerender } = render(
      <AuthContext.Provider value={authCtxNoUser}>
        <MemoryRouter initialEntries={['/projects']}>
          <AnalyticsProvider>
            <div />
          </AnalyticsProvider>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    // Exactly one app_route_viewed for initial mount
    const routeCallsAfterMount = analytics.capture.mock.calls.filter(
      (c: unknown[]) => c[0] === 'app_route_viewed',
    );
    expect(routeCallsAfterMount).toHaveLength(1);
    expect(routeCallsAfterMount[0][1]).toMatchObject({
      route: '/projects',
      module: 'projects',
    });

    analytics.capture.mockClear();

    // Re-render with role hydrated (same route, different auth state)
    const profile = {
      id: 'u1',
      full_name: 'Alice Manager',
      email: 'alice@acme.test',
      role: 'Project Manager' as const,
      org_id: 'o1',
      company_id: null,
      avatar_url: null,
      title: null,
      location: null,
      manager_id: null,
      built_in_role: null,
      skills: [] as string[],
      utilization: null,
      status: 'active' as const,
      created_at: '',
      updated_at: '',
      // #468: nullable preference columns (0198) — a profile that has stated none.
      locale: null, number_locale: null, timezone: null,
    };
    rerender(
      <AuthContext.Provider value={makeAuthCtx({ currentUser: profile, role: 'Project Manager' })}>
        <MemoryRouter initialEntries={['/projects']}>
          <AnalyticsProvider>
            <div />
          </AnalyticsProvider>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    // Role hydrating on the SAME route must NOT emit another app_route_viewed
    const routeCallsAfterHydrate = analytics.capture.mock.calls.filter(
      (c: unknown[]) => c[0] === 'app_route_viewed',
    );
    expect(routeCallsAfterHydrate).toHaveLength(0);
  });

  it('AC-PH-011: route capture includes role when available', () => {
    renderTree(
      makeAuthCtx({
        currentUser: {
          id: 'u1',
          full_name: 'Alice',
          email: 'alice@acme.test',
          role: 'Project Manager',
          org_id: 'o1',
          company_id: null,
          avatar_url: null,
          title: null,
          location: null,
          manager_id: null,
          built_in_role: null,
          skills: [],
          utilization: null,
          status: 'active',
          created_at: '',
          updated_at: '',
          // #468: nullable preference columns (0198) — a profile that has stated none.
          locale: null, number_locale: null, timezone: null,
        },
        role: 'Project Manager',
      }),
      ['/procurement/60000000-0000-0000-0000-000000000001'],
    );

    expect(analytics.capture).toHaveBeenCalledWith(
      'app_route_viewed',
      expect.objectContaining({
        route: '/procurement/:procurementId',
        module: 'procurement',
        role: 'Project Manager',
      }),
    );
  });

  it('AC-OF-010: a real unhandledrejection event routes through captureException via safeTrack, and an SDK throw does not propagate', () => {
    analytics.captureException.mockImplementationOnce(() => {
      throw new Error('posthog SDK exploded');
    });
    renderTree(makeAuthCtx());

    const rejectionEvent = new PromiseRejectionEvent('unhandledrejection', {
      promise: Promise.reject(new Error('boom')).catch(() => {}),
      reason: new Error('boom'),
    });

    expect(() => window.dispatchEvent(rejectionEvent)).not.toThrow();
    expect(analytics.captureException).toHaveBeenCalledTimes(1);
    expect(analytics.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Error', message: 'boom' }),
    );
  });

  it('2026-07-13 fix: a rejected plain-object reason (Supabase PostgrestError shape, not an Error) captures its real .message, never "[object Object]"', () => {
    renderTree(makeAuthCtx());

    const postgrestError = { message: 'duplicate key value violates unique constraint', code: '23505' };
    const rejectionEvent = new PromiseRejectionEvent('unhandledrejection', {
      promise: Promise.reject(postgrestError).catch(() => {}),
      reason: postgrestError,
    });

    expect(() => window.dispatchEvent(rejectionEvent)).not.toThrow();
    expect(analytics.captureException).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'UnhandledRejection',
        message: expect.stringContaining('duplicate key value'),
      }),
    );
    const call = analytics.captureException.mock.calls.at(-1)![0] as { message: string };
    expect(call.message).not.toBe('[object Object]');
  });

  it('FR-OF-014: disabled analytics registers no error/unhandledrejection listener (no captureException call on a synthetic error)', () => {
    const originalEnabled = mockConfig.enabled;
    mockConfig.enabled = false;
    renderTree(makeAuthCtx());
    // jsdom re-throws an unhandled `error` event as an uncaught exception when nothing
    // calls preventDefault() on it (mirroring a real browser's default handling) — attach
    // a throwaway listener that swallows it so the assertion below is what's under test,
    // not jsdom's own default-action propagation.
    const swallow = (event: ErrorEvent) => event.preventDefault();
    window.addEventListener('error', swallow);
    window.dispatchEvent(new ErrorEvent('error', { message: 'boom', error: new Error('boom') }));
    window.removeEventListener('error', swallow);
    expect(analytics.captureException).not.toHaveBeenCalled();
    mockConfig.enabled = originalEnabled;
  });
});

it('closes an executive queue attempt after navigation to an unrelated page', async () => {
  const { createMemoryRouter, RouterProvider } = await import('react-router');
  const { beginExecutiveDecision } = await import('./jobs/executiveDecision');
  const { __resetJobsForTests, trackJobDone } = await import('./jobs');
  __resetJobsForTests();
  const identity = { userId: 'exec', orgId: 'org', role: 'Executive' };
  const auth = makeAuthCtx({ currentUser: { id: identity.userId, org_id: identity.orgId } as AuthContextValue['currentUser'], role: 'Executive' });
  const router = createMemoryRouter([{ path: '*', element: <AnalyticsProvider><div /></AnalyticsProvider> }], { initialEntries: ['/approvals'] });
  render(<AuthContext.Provider value={auth}><RouterProvider router={router} /></AuthContext.Provider>);
  beginExecutiveDecision(identity);
  await act(async () => { await router.navigate('/projects'); });
  trackJobDone('DIR-2');
  expect(analytics.capture).not.toHaveBeenCalledWith('user_job_done', expect.objectContaining({ job_id: 'DIR-2' }));
});

it('keeps an executive attempt for the selected expense record and closes it on a saved decision', async () => {
  const { createMemoryRouter, RouterProvider } = await import('react-router');
  const { beginExecutiveDecision, allowExecutiveDecisionDestination, syncExecutiveDecision } = await import('./jobs/executiveDecision');
  const { __resetJobsForTests, trackJobDone } = await import('./jobs');
  syncExecutiveDecision('/elsewhere', null);
  __resetJobsForTests();
  const identity = { userId: 'exec', orgId: 'org', role: 'Executive' };
  const auth = makeAuthCtx({ currentUser: { id: identity.userId, org_id: identity.orgId } as AuthContextValue['currentUser'], role: 'Executive' });
  const router = createMemoryRouter([{ path: '*', element: <AnalyticsProvider><div /></AnalyticsProvider> }], { initialEntries: ['/approvals'] });
  render(<AuthContext.Provider value={auth}><RouterProvider router={router} /></AuthContext.Provider>);
  beginExecutiveDecision(identity);
  allowExecutiveDecisionDestination('/expenses/one');
  await act(async () => { await router.navigate('/expenses/one'); });
  trackJobDone('DIR-2');
  expect(analytics.capture).toHaveBeenCalledWith('user_job_done', expect.objectContaining({ job_id: 'DIR-2' }));
});
