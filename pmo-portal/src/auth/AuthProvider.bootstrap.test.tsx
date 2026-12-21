import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';

// Startup single read: the signed-in shell's start-up facts arrive in ONE call (`shell_bootstrap`), and every
// query the shell used to fire on its own is already in the cache, so no screen re-requests it.
const state = vi.hoisted(() => ({
  boot: null as unknown,
  bootError: null as unknown,
  from: vi.fn(),
  rpc: vi.fn(),
  sessionUser: '00000000-0000-0000-0000-0000000000a2',
  accessToken: 'session-token',
}));

const USER = '00000000-0000-0000-0000-0000000000a2';
const ORG = '00000000-0000-0000-0000-000000000001';
const PROFILE = { id: USER, org_id: ORG, full_name: 'Ana Engineer', role: 'Engineer', locale: null };

vi.mock('@/src/lib/supabase/client', () => ({
  createSessionReadClient: () => ({ rpc: state.rpc }),
  supabase: {
    auth: {
      getSession: vi.fn(() => Promise.resolve({ data: { session: { user: { id: state.sessionUser }, access_token: state.accessToken } } })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    rpc: state.rpc,
    from: state.from,
  },
}));

import { useAuth } from './useAuth';
import { AuthProvider } from './AuthProvider';
import { queryClient } from '@/src/lib/queryClient';
import { dropEarlyShellBootstrap, startEarlyShellBootstrap } from '@/src/lib/db/shellBootstrap';
import { orgFeatureQueryKey, orgPlanGroupQueryKey } from '@/src/hooks/useOrgFeatures';
import { HIDE_PRICES_ENABLED_KEY, MAY_SEE_PRICES_KEY, useMaySeePrices, usePriceVisibilitySync } from '@/src/hooks/useHidePrices';

function Probe() {
  const { currentUser, profileErrorKind } = useAuth();
  return <div>{currentUser?.full_name ?? ''}|{profileErrorKind ?? ''}</div>;
}

const BOOT = {
  profile: PROFILE,
  org: { default_currency: "IDR", lifecycle_state: "active", leave_requests_enabled: true, leave_approver_role: "Project Manager", module_people_crews: true, default_locale: 'id', default_number_locale: null, default_timezone: 'Asia/Jakarta' },
  safety_records_enabled: true,
  may_order_purchases: false,
  ownership: [],
  project_bindings: [],
  terminology: [{ term_key: 'workOrder', locale: 'en', singular: 'Job Card', plural: 'Job Cards' }],
  role_names: [{ role_key: 'project_manager', locale: 'en', name: 'Field Lead' }],
  stage_names: [{ status: 'Leads', label_en: 'Prospect', label_id: null }],
  features: [{ feature_key: 'crm', enabled: true, display_enabled: true, source: 'plan' }],
  plan: { plan_id: 'enterprise', plan_name: 'Enterprise', seat_limit: null, project_limit: null, ai_monthly_messages: null },
  is_operator: false,
  hide_prices_enabled: true,
  may_see_prices: false,
};

beforeEach(() => {
  queryClient.clear();
  state.from.mockReset();
  state.rpc.mockReset();
  state.rpc.mockImplementation((name: string) =>
    Promise.resolve(name === 'shell_bootstrap' ? { data: state.boot, error: state.bootError } : { data: null, error: null }));
  state.from.mockImplementation(() => ({
    select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: PROFILE, error: null }) }) }),
  }));
  state.boot = BOOT;
  state.bootError = null;
  state.sessionUser = USER;
  state.accessToken = 'session-token';
  dropEarlyShellBootstrap();
});

const seeded = (key: readonly unknown[]) => queryClient.getQueryState(key)?.status === 'success' ? queryClient.getQueryData(key) : 'NOT SEEDED';

describe('shell start-up in one read', () => {
  it('signs in with ONE request and seeds every start-up query the shell reads', async () => {
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('Ana Engineer|')).toBeInTheDocument());

    expect(seeded(["fx-context", ORG])).toEqual({ currency: "IDR", timezone: "Asia/Jakarta" });
    expect(seeded(["org-setting", ORG, "safetyRecords"])).toBe(true);
    expect(seeded(["may-order-purchases", ORG])).toBe(false);
    expect(seeded(["external-domain-ownership", ORG])).toEqual([]);
    expect(seeded(["integrations", "project-bindings", ORG])).toEqual([]);
    expect(state.rpc).toHaveBeenCalledTimes(1);
    expect(state.rpc).toHaveBeenCalledWith('shell_bootstrap');
    expect(state.from).not.toHaveBeenCalled();

    expect(seeded(['org-locale-defaults', ORG])).toEqual({ defaultLocale: 'id', defaultNumberLocale: null, defaultTimezone: 'Asia/Jakarta' });
    expect(seeded(['org-terminology', ORG])).toEqual({ en: { workOrder: { singular: 'Job Card', plural: 'Job Cards' } } });
    expect(seeded(['org-role-names', ORG])).toEqual({ en: { project_manager: 'Field Lead' } });
    expect(seeded(['org-stage-names', ORG])).toEqual([{ status: 'Leads', label_en: 'Prospect', label_id: null }]);
    expect(seeded(orgFeatureQueryKey(ORG))).toEqual({
      display: { crm: true },
      states: { crm: { enabled: true, displayEnabled: true, source: 'plan' } },
    });
    expect(seeded(orgPlanGroupQueryKey(ORG))).toMatchObject({ plan_id: 'enterprise' });
    expect(seeded(['operator', 'isOperator'])).toBe(false);
    expect(seeded([HIDE_PRICES_ENABLED_KEY, ORG])).toBe(true);
    expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe(false);
  });

  it('leaves a section the server left out to its own read (price answer while hiding is off; a disabled member\'s features)', async () => {
    state.boot = { ...BOOT, hide_prices_enabled: false, may_see_prices: undefined, features: undefined, plan: undefined };
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('Ana Engineer|')).toBeInTheDocument());
    expect(seeded([HIDE_PRICES_ENABLED_KEY, ORG])).toBe(false);
    expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe('NOT SEEDED');
    expect(seeded(orgFeatureQueryKey(ORG))).toBe('NOT SEEDED');
    expect(seeded(orgPlanGroupQueryKey(ORG))).toBe('NOT SEEDED');
  });

  it('a user with no profile is "not provisioned", as before, and nothing is seeded', async () => {
    state.boot = { profile: null };
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('|not_provisioned')).toBeInTheDocument());
    expect(seeded(['operator', 'isOperator'])).toBe('NOT SEEDED');
  });

  it('falls back to the plain profile read when the one read fails, and seeds nothing', async () => {
    state.bootError = { code: 'PGRST202', message: 'function not found' };
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('Ana Engineer|')).toBeInTheDocument());
    expect(state.from).toHaveBeenCalledWith('profiles');
    expect(seeded(orgFeatureQueryKey(ORG))).toBe('NOT SEEDED');
  });
});

describe('F4a: the read the entry code started', () => {
  const OTHER = '00000000-0000-0000-0000-0000000000b9';

  it('does not wait for slow early labels or let them replace the fresh result', async () => {
    let finishEarly!: (value: unknown) => void;
    state.rpc.mockImplementationOnce(() => new Promise((resolve) => { finishEarly = resolve; }));
    startEarlyShellBootstrap();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(1));
    render(<AuthProvider><Probe /></AuthProvider>);
    await screen.findByText('Ana Engineer|');
    expect(state.rpc).toHaveBeenCalledTimes(2);
    const freshTerms = seeded(['org-terminology', ORG]);
    expect(freshTerms).not.toBe('NOT SEEDED');
    await act(async () => finishEarly({ data: { ...BOOT, terminology: [], stage_names: [], may_see_prices: true }, error: null }));
    expect(seeded(['org-terminology', ORG])).toEqual(freshTerms);
    expect(seeded(['org-stage-names', ORG])).toEqual(BOOT.stage_names);
    expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe(false);
  });

  it('ignores malformed optional labels while the fresh profile loads', async () => {
    state.rpc.mockResolvedValueOnce({ data: { ...BOOT, terminology: [null] }, error: null });
    startEarlyShellBootstrap();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(1));
    render(<AuthProvider><Probe /></AuthProvider>);
    await screen.findByText('Ana Engineer|');
    expect(seeded(['org-terminology', ORG])).not.toBe('NOT SEEDED');
    expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe(false);
  });

  it('clears early labels when the profile fallback has an empty error message', async () => {
    state.rpc.mockResolvedValueOnce({ data: BOOT, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    state.from.mockReturnValue({ select: () => ({ eq: () => ({
      single: async () => ({ data: null, error: { code: 'PGRST116', message: '' } }),
    }) }) });
    startEarlyShellBootstrap();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(1));
    render(<AuthProvider><Probe /></AuthProvider>);
    await screen.findByText('|not_provisioned');
    expect(seeded(['org-terminology', ORG])).toBe('NOT SEEDED');
    expect(seeded(['org-stage-names', ORG])).toBe('NOT SEEDED');
  });

  it('rejects a thrown profile fallback and ignores early labels arriving afterwards', async () => {
    let finishEarly!: (value: unknown) => void;
    state.rpc.mockImplementationOnce(() => new Promise((resolve) => { finishEarly = resolve; }))
      .mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    state.from.mockReturnValue({ select: () => ({ eq: () => ({
      single: async () => { throw new Error('offline'); },
    }) }) });
    startEarlyShellBootstrap();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(1));
    render(<AuthProvider><Probe /></AuthProvider>);
    await screen.findByText('|load_error');
    await act(async () => finishEarly({ data: BOOT, error: null }));
    expect(seeded(['org-terminology', ORG])).toBe('NOT SEEDED');
    expect(seeded(['org-stage-names', ORG])).toBe('NOT SEEDED');
  });

  it('drops pending labels and the fresh answer after unmount', async () => {
    let finishEarly!: (value: unknown) => void;
    let finishFresh!: (value: unknown) => void;
    state.rpc.mockImplementationOnce(() => new Promise((resolve) => { finishEarly = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishFresh = resolve; }));
    startEarlyShellBootstrap();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(1));
    const { unmount } = render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(2));
    unmount();
    await act(async () => finishEarly({ data: BOOT, error: null }));
    await act(async () => finishFresh({ data: BOOT, error: null }));
    expect(seeded(['org-terminology', ORG])).toBe('NOT SEEDED');
    expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe('NOT SEEDED');
  });

  it('keeps authorisation and prices unavailable while the fresh read is pending', async () => {
    let finishFresh: (value: unknown) => void = () => {};
    state.rpc.mockImplementationOnce(() => Promise.resolve({ data: { ...BOOT, may_see_prices: true }, error: null }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishFresh = resolve; }));
    startEarlyShellBootstrap();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(1));
    function AccessProbe() {
      const { currentUser, role, loading } = useAuth();
      usePriceVisibilitySync();
      const maySeePrices = useMaySeePrices();
      return <div>{loading ? 'loading' : 'ready'}|{currentUser?.org_id ?? 'no-org'}|{role ?? 'no-role'}|{maySeePrices ? 'prices-shown' : 'prices-hidden'}</div>;
    }
    render(<QueryClientProvider client={queryClient}><AuthProvider><AccessProbe /></AuthProvider></QueryClientProvider>);
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(2));
    expect(screen.getByText('loading|no-org|no-role|prices-hidden')).toBeInTheDocument();
    expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe('NOT SEEDED');
    await act(async () => finishFresh({ data: { ...BOOT, may_see_prices: false }, error: null }));
    await waitFor(() => expect(screen.getByText(`ready|${ORG}|Engineer|prices-hidden`)).toBeInTheDocument());
    expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe(false);
  });

  it('shows the normal error when a failing refresh supersedes the initial fresh read', async () => {
    let finishFresh: (value: unknown) => void = () => {};
    state.rpc.mockImplementationOnce(() => Promise.resolve({ data: { ...BOOT, may_see_prices: true }, error: null }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishFresh = resolve; }))
      .mockImplementationOnce(() => Promise.resolve({ data: null, error: { message: 'offline' } }));
    state.from.mockImplementation(() => ({ select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: { code: 'PGRST116', message: 'missing profile' } }) }) }) }));
    startEarlyShellBootstrap();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(1));
    let refresh: () => Promise<unknown> = async () => undefined;
    function AccessProbe() {
      const auth = useAuth();
      refresh = auth.refreshCurrentUser;
      return <div>{auth.loading ? 'loading' : 'ready'}|{auth.currentUser?.org_id ?? 'no-org'}|{auth.role ?? 'no-role'}|{auth.profileErrorKind ?? 'no-error'}</div>;
    }
    render(<AuthProvider><AccessProbe /></AuthProvider>);
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(2));
    await act(async () => { await refresh(); });
    expect(screen.getByText('ready|no-org|no-role|not_provisioned')).toBeInTheDocument();
    expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe('NOT SEEDED');
    await act(async () => finishFresh({ data: BOOT, error: null }));
    expect(screen.getByText('ready|no-org|no-role|not_provisioned')).toBeInTheDocument();
  });

  it('uses the fresh revoked price permission before showing the shell', async () => {
    let finishFresh: (value: unknown) => void = () => {};
    state.boot = { ...BOOT, may_see_prices: true };
    state.rpc.mockImplementationOnce(() => Promise.resolve({ data: state.boot, error: null }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishFresh = resolve; }));
    startEarlyShellBootstrap();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(1));
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Ana Engineer|')).not.toBeInTheDocument();
    expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe('NOT SEEDED');
    await act(async () => finishFresh({ data: { ...BOOT, may_see_prices: false }, error: null }));
    await waitFor(() => expect(screen.getByText('Ana Engineer|')).toBeInTheDocument());
    await waitFor(() => expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe(false));
  });

  it('uses the fresh organisation and discards early labels for a different organisation', async () => {
    const nextOrg = '00000000-0000-0000-0000-000000000002';
    let finishFresh: (value: unknown) => void = () => {};
    state.rpc.mockImplementationOnce(() => Promise.resolve({ data: BOOT, error: null }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishFresh = resolve; }));
    startEarlyShellBootstrap();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(1));
    function OrgProbe() { return <div>{useAuth().currentUser?.org_id}</div>; }
    render(<AuthProvider><OrgProbe /></AuthProvider>);
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(ORG)).not.toBeInTheDocument();
    expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe('NOT SEEDED');
    expect(seeded(['org-terminology', ORG])).not.toBe('NOT SEEDED');
    await act(async () => finishFresh({ data: { ...BOOT, profile: { ...PROFILE, org_id: nextOrg }, may_see_prices: true }, error: null }));
    await waitFor(() => expect(screen.getByText(nextOrg)).toBeInTheDocument());
    expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe('NOT SEEDED');
    expect(seeded(['org-terminology', ORG])).toBe('NOT SEEDED');
    expect(seeded([MAY_SEE_PRICES_KEY, nextOrg, USER])).toBe(true);
  });

  it('uses the early read and follows it with a fresh shell_bootstrap', async () => {
    startEarlyShellBootstrap();
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('Ana Engineer|')).toBeInTheDocument());
    expect(state.rpc).toHaveBeenCalledTimes(2);
    expect(state.rpc).toHaveBeenCalledWith('shell_bootstrap');
    expect(seeded(['operator', 'isOperator'])).toBe(false);
  });

  it('E01-REQ-03: when the early read fails, the provider reads again as today', async () => {
    state.rpc.mockImplementationOnce(() => Promise.resolve({ data: null, error: { code: '500', message: 'boom' } }));
    startEarlyShellBootstrap();
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('Ana Engineer|')).toBeInTheDocument());
    expect(state.rpc).toHaveBeenCalledTimes(2);
    expect(state.from).not.toHaveBeenCalled();
  });

  it('reads fresh permissions when the same user has a new access token', async () => {
    state.boot = { ...BOOT, may_see_prices: true };
    startEarlyShellBootstrap();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(1));
    state.accessToken = 'new-session-token';
    state.boot = { ...BOOT, may_see_prices: false };
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('Ana Engineer|')).toBeInTheDocument());
    expect(state.rpc).toHaveBeenCalledTimes(2);
    expect(seeded([MAY_SEE_PRICES_KEY, ORG, USER])).toBe(false);
  });

  it('E01-REQ-03: an early read for another person is discarded and never shows', async () => {
    const OTHER_PROFILE = { ...PROFILE, id: OTHER, full_name: 'Budi Other' };
    state.rpc.mockImplementationOnce(() => Promise.resolve({ data: { ...BOOT, profile: PROFILE }, error: null }));
    startEarlyShellBootstrap();
    // The person changes before the provider applies the session (sign out, sign in as someone else in this tab).
    state.sessionUser = OTHER;
    state.boot = { ...BOOT, profile: OTHER_PROFILE };
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('Budi Other|')).toBeInTheDocument());
    expect(screen.queryByText(/Ana Engineer/)).toBeNull();
    expect(state.rpc).toHaveBeenCalledTimes(2);
  });

  it('a later profile refresh never reuses the early read', async () => {
    startEarlyShellBootstrap();
    let refresh: () => Promise<unknown> = async () => undefined;
    function Refresher() { refresh = useAuth().refreshCurrentUser; return null; }
    render(<AuthProvider><Probe /><Refresher /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('Ana Engineer|')).toBeInTheDocument());
    await act(async () => { await refresh(); });
    expect(state.rpc).toHaveBeenCalledTimes(3);
  });

  it('the early read is taken once: a superseded first load leaves nothing for the next load', async () => {
    let release: (v: unknown) => void = () => {};
    state.rpc.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    startEarlyShellBootstrap();
    const { earlyShellBootstrap } = await import('@/src/lib/db/shellBootstrap');
    const taken = earlyShellBootstrap(USER, 'session-token');
    expect(await earlyShellBootstrap(USER, 'session-token')).toBeNull();
    release({ data: BOOT, error: null });
    expect((await taken)?.profile?.id).toBe(USER);
  });
});
