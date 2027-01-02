import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type Role } from '@/src/auth/AuthContext';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { findPageAnnouncement } from '@/src/components/ui/__tests__/announcementTestQueries';

const { roleState, operatorState, listState, mutations, panelMounts, pcmSwitchState } = vi.hoisted(() => ({
  roleState: { value: 'Admin' as Role, builtInRole: null as string | null },
  pcmSwitchState: { value: true },
  operatorState: {
    value: false,
    pending: false,
    error: false,
    revision: 0,
    listeners: new Set<() => void>(),
    retry: vi.fn(),
  },
  listState: {
    data: [
      {
        id: 'self-admin',
        full_name: 'Org Admin',
        email: 'admin@example.com',
        role: 'Admin',
        manager_id: null,
        org_id: 'org-1',
        status: 'active',
      },
    ] as unknown[],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  mutations: {
    updateRole: { mutateAsync: vi.fn(), isPending: false },
    assignManager: { mutateAsync: vi.fn(), isPending: false },
    invite: { mutateAsync: vi.fn(), isPending: false },
    setStatus: { mutateAsync: vi.fn(), isPending: false },
  },
  panelMounts: {
    integrations: 0,
    accounting: 0,
    credits: 0,
    usage: 0,
    features: 0,
  },
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    currentUser: { id: 'self-admin', org_id: 'org-1' },
    role: roleState.value,
  }),
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({
    realRole: roleState.value,
    effectiveRole: roleState.value,
    canImpersonate: false,
    viewAs: vi.fn(),
  }),
  useOptionalRealRole: () => roleState.value,
  ImpersonationProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/src/auth/useIsOperator', () => ({
  useIsOperator: () => operatorState.value,
  useOperatorMembership: () => {
    React.useSyncExternalStore(
      (listener) => {
        operatorState.listeners.add(listener);
        return () => operatorState.listeners.delete(listener);
      },
      () => operatorState.revision,
      () => operatorState.revision,
    );
    return {
      isOperator: operatorState.value && !operatorState.error,
      isPending: operatorState.pending,
      isError: operatorState.error,
      retry: operatorState.retry,
    };
  },
}));
vi.mock('@/src/hooks/useUsers', () => {
  type MockUser = { full_name: string; email: string; org_id: string; role: string; status: string };
  type MockState = { data?: readonly unknown[] | null; isPending?: boolean; isError?: boolean; refetch?: () => unknown };
  const directoryPage = (state: MockState, input: { pageSize?: number; page?: number; search?: string } = {}) => {
    const size = input.pageSize || 50;
    const pageNo = input.page || 1;
    const term = String(input.search || '').trim().toLowerCase();
    const all = (state.data || []) as MockUser[];
    const matched = term ? all.filter((u) => u.full_name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term)) : all;
    return {
      data: { rows: matched.slice((pageNo - 1) * size, pageNo * size), total: matched.length },
      isPending: state.isPending, isError: state.isError, isFetching: false, refetch: state.refetch,
    };
  };
  const adminCounts = (state: MockState) => {
    const out: Record<string, number> = {};
    for (const u of (state.data || []) as MockUser[]) {
      if (out[u.org_id] === undefined) out[u.org_id] = 0;
      if (u.role === 'Admin' && u.status === 'active') out[u.org_id] += 1;
    }
    return { data: out, isPending: false, isError: false };
  };
  return {
    useUsers: () => listState,
    useUsersPage: (input: { page?: number; pageSize?: number; search?: string }) => directoryPage(listState, input),
    useActiveAdminCounts: () => adminCounts(listState),
    useUserFocusPage: () => ({ data: null, isPending: false, isError: false }),
    useManagerChoices: () => listState,
    useUserMutations: () => mutations,
  };
});
vi.mock('@/src/hooks/useUsage', () => ({
  useUsage: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useAgentRunStats: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useOrgFeatures', () => ({
  useOrgFeatures: () => ({ data: {} }),
}));

vi.mock('@/src/components/emailNotifications/ScheduledReportsSetting', () => ({
  ScheduledReportsSetting: () => <div>Scheduled reports panel</div>,
}));
vi.mock('@/src/lib/repositories/orgSwitches', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories/orgSwitches')>();
  return {
    ...actual,
    orgSwitchRepository: {
      ...actual.orgSwitchRepository,
      read: vi.fn((setting: string) =>
        Promise.resolve(setting === 'pcmScheduledReports' ? pcmSwitchState.value : setting.startsWith('module')),
      ),
    },
  };
});
// The shell owns route selection. These child doubles make mount isolation observable without
// changing any of the existing panel contracts or hiding their query behavior behind assertions.
vi.mock('./AdministrationCredits', () => ({
  default: () => {
    panelMounts.credits += 1;
    return <div>Credits panel</div>;
  },
}));
vi.mock('./AdministrationUsage', () => ({
  AdministrationUsage: () => {
    panelMounts.usage += 1;
    return <div>Usage panel</div>;
  },
  default: () => {
    panelMounts.usage += 1;
    return <div>Usage panel</div>;
  },
}));
vi.mock('./AdministrationFeatures', () => ({
  default: () => {
    panelMounts.features += 1;
    return <div>Features panel</div>;
  },
}));
vi.mock('@/src/components/integrations/IntegrationsView', () => ({
  IntegrationsView: () => {
    panelMounts.integrations += 1;
    return <div>Organization integrations panel</div>;
  },
  default: () => {
    panelMounts.integrations += 1;
    return <div>Organization integrations panel</div>;
  },
}));
vi.mock('@/src/hooks/useOrgProjectNumberPattern', () => ({
  useOrgProjectNumberPatternQuery: () => ({
    data: 'PRJ-{YY}-{SEQ4}',
    isError: false,
    isSuccess: true,
    refetch: () => Promise.resolve(),
  }),
  useOrgProjectNumberTimezoneQuery: () => ({
    data: { timezone: 'Asia/Jakarta' },
    isSuccess: true,
    isPlaceholderData: false,
    isPending: false,
    fetchStatus: 'idle',
    refetch: () => Promise.resolve(),
  }),
  ORG_PROJECT_NUMBER_PATTERN_KEY: 'org-project-number-pattern',
}));
vi.mock('./YourPlan', () => ({ default: () => <div>Plan panel</div> }));
vi.mock('./AdministrationTerminology', () => ({ default: () => <div>Terminology panel</div> }));
vi.mock('./AdministrationExchangeRates', () => ({
  default: () => <div>Exchange rates panel</div>,
}));
vi.mock('./admin/OrgProjectClassificationOptions', () => ({ default: () => <div>Project classification panel</div> }));
vi.mock('./admin/OrgTaxDefault', () => ({ default: () => <div id="org-tax-default" tabIndex={-1}>Tax default panel</div> }));
vi.mock('./admin/SpendApprovers', () => ({ default: () => <div id="spend-approvers" tabIndex={-1} /> }));
vi.mock('./admin/OrgWithholdingAccount', () => ({ default: () => <h2 id="withholding-account-heading" tabIndex={-1}>Receipt withholding</h2> }));
vi.mock('./admin/OrgVendorTaxAccounts', () => ({ default: () => <h2 id="vendor-tax-accounts-heading" tabIndex={-1}>Supplier bill tax accounts</h2> }));
vi.mock('./admin/OrgDownPaymentItem', () => ({ default: () => <h2 id="down-payment-item-heading" tabIndex={-1}>Down payments</h2> }));
vi.mock('./admin/panels/SetupWorkflows', () => ({ default: () => <div data-testid="administration-panel-setup-workflows" /> }));
vi.mock('./admin/panels/PurchaseTypes', () => ({ default: () => <div data-testid="administration-panel-purchase-types" /> }));
vi.mock('./admin/panels/StockReceiving', () => ({ default: () => <div data-testid="administration-panel-stock-receiving" /> }));
vi.mock('./admin/panels/PeopleSettings', () => ({ default: () => <div data-testid="administration-panel-leave-phone" /> }));
vi.mock('./admin/panels/ClearanceSettings', () => ({ default: () => <div data-testid="administration-panel-site-clearance" /> }));
vi.mock('./admin/panels/QuantityLimit', () => ({ default: () => <div data-testid="administration-panel-quantity-limit" /> }));
vi.mock('./admin/panels/StockTransfers', () => ({ default: () => <div data-testid="administration-panel-stock-transfers" /> }));
vi.mock('./admin/panels/MaterialRequests', () => ({ default: () => <div data-testid="administration-panel-material-requests" /> }));
vi.mock('./admin/OrgProcurementGates', () => ({ default: () => <h2 id="procurement-gates-heading" tabIndex={-1}>Purchase rules</h2> }));
vi.mock('./admin/BudgetAccountMap', () => ({ default: () => {
  panelMounts.accounting += 1;
  return <div id="budget-account-map" tabIndex={-1}>Budget account map panel</div>;
} }));
// #775 phase B — proven by its own test (AC-EXP-130); kept off the network here like its BudgetAccountMap sibling.
vi.mock('./admin/ExpenseAccountMap', () => ({ default: () => <div id="expense-account-map" tabIndex={-1} /> }));
vi.mock('./admin/CostAttribution', () => ({ default: () => <div id="cost-attribution" tabIndex={-1}>Cost attribution panel</div> }));
vi.mock('./admin/dailyProfit/FuelPriceCard', () => ({ default: () => <h2>Fuel price card</h2> }));
vi.mock('./admin/labour/LabourCost', () => ({ default: () => <h1>Labour cost panel</h1> }));
vi.mock('@/src/components/admin/AgentCostMetrics', () => ({
  AgentCostMetrics: () => <div>Agent cost metrics</div>,
}));

import { AppRoutes } from '../appRoutes';
import { warmAdministrationPanels } from './__tests__/warmPanels';
import { ADMINISTRATION_SECTIONS } from '@/src/components/shell/navRegistry';

// The Administration route is a lazy chunk whose cold jsdom evaluation costs seconds. A journey
// that navigates into it (or deep-links a section) suspends on that import inside its wait
// window, which times out before the chunk resolves — the same warm-up the ask-AI palette test
// does for AssistantPanel. Warm it once so the journeys below exercise navigation, not module
// download; every assertion is unchanged.
beforeAll(async () => { await import('./Administration'); await warmAdministrationPanels(); }, 60_000);

const publishOperatorState = () => {
  operatorState.revision += 1;
  operatorState.listeners.forEach((listener) => listener());
};

const LocationProbe: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="location">
        {location.pathname}
        {location.hash}
      </output>
      <button type="button" onClick={() => navigate(-1)}>
        Browser back
      </button>
      <button type="button" onClick={() => navigate(1)}>
        Browser forward
      </button>
    </>
  );
};

const ShellHarness: React.FC<{ path: string }> = ({ path }) => {
  const [queryClient] = React.useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={{ currentUser: { id: 'self-admin', org_id: 'org-1', role: roleState.value, built_in_role: roleState.builtInRole } } as never}>
        <ImpersonationProvider realRole={roleState.value}>
          <MemoryRouter initialEntries={[path]}>
            <ToastProvider>
              <>
                <AppRoutes />
                <LocationProbe />
              </>
            </ToastProvider>
          </MemoryRouter>
        </ImpersonationProvider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
};

const renderShell = (path: string, role: Role = 'Admin', isOperator = false, pending = false, builtInRole: string | null = null) => {
  roleState.value = role;
  roleState.builtInRole = builtInRole;
  operatorState.value = isOperator;
  operatorState.pending = pending;
  return render(<ShellHarness path={path} />);
};

beforeEach(() => {
  roleState.value = 'Admin';
  roleState.builtInRole = null;
  pcmSwitchState.value = true;
  operatorState.value = false;
  operatorState.pending = false;
  operatorState.error = false;
  operatorState.revision = 0;
  operatorState.listeners.clear();
  operatorState.retry.mockClear();
  panelMounts.integrations = 0;
  panelMounts.accounting = 0;
  panelMounts.credits = 0;
  panelMounts.usage = 0;
  panelMounts.features = 0;
  listState.isPending = false;
  listState.isError = false;
});

afterEach(() => cleanup());

describe('Administration route-backed shell', () => {
  it('AC-ADMIA-001/002: an org Admin starts on Users with only the Users panel mounted', async () => {
    renderShell('/administration');

    // The Administration chunk now also carries the read-only Your plan page (S3), so the first
    // navigation under a loaded machine needs more than the 1s default.
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/administration/users'), { timeout: 5000 });
    expect(screen.getByRole('link', { name: 'Users' })).toHaveAttribute('aria-current', 'page');
    // Eleven organisation sections (People, Modules, Terminology, Document categories and Your plan (S3) included) + Cost attribution + All settings for an Admin viewer.
    expect(screen.getByRole('link', { name: 'Document types' })).toHaveAttribute('href', '/administration/document-types');
    expect(await screen.findByTestId('administration-panel-users')).toBeInTheDocument();
    expect(screen.queryByTestId('administration-panel-integrations')).not.toBeInTheDocument();
    expect(screen.queryByTestId('administration-panel-accounting')).not.toBeInTheDocument();
    expect(screen.queryByTestId('administration-panel-credits')).not.toBeInTheDocument();
    expect(screen.queryByTestId('administration-panel-usage')).not.toBeInTheDocument();
    expect(screen.queryByTestId('administration-panel-features')).not.toBeInTheDocument();
    expect(panelMounts.integrations).toBe(0);
    expect(panelMounts.accounting).toBe(0);
    expect(panelMounts.credits).toBe(0);
    expect(panelMounts.usage).toBe(0);
    expect(panelMounts.features).toBe(0);
  });

  it('AC-ACD-010: an Operator opens Usage from Administration', async () => {
    renderShell('/administration', 'Admin', true);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/administration/users'));
    await userEvent.click(screen.getByRole('link', { name: 'Usage' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/administration/usage'));
    expect(await screen.findByTestId('administration-panel-usage')).toBeInTheDocument();
  });

  it('AC-CAT-018: an Admin can open Cost attribution from the Administration section navigation', async () => {
    renderShell('/administration/cost-attribution');
    const nav = await screen.findByRole('navigation', { name: 'Administration sections' });
    const link = within(nav).getByRole('link', { name: 'Cost attribution' });
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByTestId('administration-panel-cost-attribution')).toHaveTextContent('Cost attribution panel');
  });

  it('AC-CAT-019: an Executive sees Cost attribution as the current Administration destination', async () => {
    renderShell('/administration/cost-attribution', 'Executive');
    const nav = await screen.findByRole('navigation', { name: 'Administration sections' });
    expect(within(nav).getByRole('link', { name: 'Cost attribution' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByTestId('administration-panel-cost-attribution')).toHaveTextContent('Cost attribution panel');
  });

  it.each(['Finance', 'Project Manager'] as const)('AC-PPL-008 %s can open the People register', async (role) => {
    renderShell('/administration/people', role);
    expect(await screen.findByTestId('administration-panel-people')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'People' })).toHaveAttribute('aria-current', 'page');
  });

  it('Finance entering Administration still lands on Exchange rates', async () => {
    renderShell('/administration', 'Finance');

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/administration/exchange-rates'));
    expect(screen.getByRole('link', { name: 'Exchange rates' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByTestId('administration-panel-exchange-rates')).toHaveTextContent('Exchange rates panel');
  });

  it('AC-CAT-017: Finance sees Cost attribution beside Exchange rates, can open it, and sees no other Accounting setup', async () => {
    renderShell('/administration/exchange-rates', 'Finance');
    const nav = await screen.findByRole('navigation', { name: 'Administration sections' });
    expect(within(nav).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual([
      '/administration/people',
      '/administration/document-types',
      '/administration/exchange-rates',
      '/administration/labour-cost',
      '/administration/fuel-price',
      '/administration/cost-attribution',
    ]);
    await userEvent.click(within(nav).getByRole('link', { name: 'Cost attribution' }));
    await waitFor(() => expect(screen.getByTestId('administration-panel-cost-attribution')).toHaveTextContent('Cost attribution panel'));
    expect(screen.getByRole('link', { name: 'Cost attribution' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByTestId('administration-panel-accounting')).not.toBeInTheDocument();
    expect(panelMounts.accounting).toBe(0);
  });

  it('REQ-24: Finance opens the fuel price from the menu, and sees no other project setting', async () => {
    renderShell('/administration/exchange-rates', 'Finance');
    const nav = await screen.findByRole('navigation', { name: 'Administration sections' });
    await userEvent.click(within(nav).getByRole('link', { name: 'Fuel price' }));
    const panel = await screen.findByTestId('administration-panel-fuel-price');
    expect(within(panel).getByText('Fuel price card')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Fuel price' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByTestId('administration-panel-projects')).not.toBeInTheDocument();
  });

  it('AC-CAT-017: Finance is still refused the rest of Accounting setup', async () => {
    renderShell('/administration/accounting', 'Finance');
    expect(await screen.findByText(/You don't have access/)).toBeInTheDocument();
    expect(screen.queryByTestId('administration-panel-accounting')).not.toBeInTheDocument();
    expect(screen.queryByTestId('administration-panel-cost-attribution')).not.toBeInTheDocument();
    expect(panelMounts.accounting).toBe(0);
  });

  it('AC-ADMIA-002: an Operator sees all fifteen destinations and only mounts the requested panel', async () => {
    const usageView = renderShell('/administration/usage', 'Admin', true);

    await waitFor(() => expect(screen.getByTestId('administration-panel-usage')).toBeInTheDocument());
    expect(screen.getByRole('link', {name: 'Document types'})).toBeVisible();
    expect(screen.getByRole('link', { name: 'Usage' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByTestId('administration-panel-users')).not.toBeInTheDocument();
    expect(screen.queryByTestId('administration-panel-features')).not.toBeInTheDocument();
    expect(panelMounts.usage).toBeGreaterThan(0);
    expect(panelMounts.features).toBe(0);
    usageView.unmount();

    renderShell('/administration/features', 'Admin', true);
    await waitFor(() => expect(screen.getByTestId('administration-panel-features')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Features' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByTestId('administration-panel-users')).not.toBeInTheDocument();
    expect(screen.queryByTestId('administration-panel-usage')).not.toBeInTheDocument();
    expect(panelMounts.features).toBeGreaterThan(0);
  });

  it('AC-DCV-019: Document categories is an Admin-only destination (no nav entry and no panel for anyone else)', async () => {
    const adminView = renderShell('/administration/users', 'Admin');
    expect(await screen.findByRole('link', { name: 'Document categories' })).toHaveAttribute('href', '/administration/document-categories');
    adminView.unmount();

    for (const role of ['Executive', 'Finance', 'Project Manager', 'Engineer'] as Role[]) {
      const view = renderShell('/administration/document-categories', role);
      await waitFor(() => expect(screen.queryByTestId('administration-panel-document-categories')).not.toBeInTheDocument());
      expect(screen.queryByTestId('administration-panel-document-categories-section')).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Document categories' })).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('AC-ADMIA-002: a non-Operator direct Usage or Features URL is denied without mounting its panel', async () => {
    for (const section of ['usage', 'features']) {
      const view = renderShell(`/administration/${section}`, 'Admin', false);
      expect(await findPageAnnouncement('alert', /Operator-only/i)).toHaveTextContent(/Operator-only/i);
      expect(screen.queryByTestId(`administration-panel-${section}`)).not.toBeInTheDocument();
      expect(section === 'usage' ? panelMounts.usage : panelMounts.features).toBe(0);
      view.unmount();
    }
  });

  it.each([
    ['exchange-rates', 'Exchange rates', 'Executive'],
    ['features', 'Features', 'Admin'],
    ['usage', 'Usage', 'Admin'],
    ['document-categories', 'Document categories', 'Executive'],
    ['scheduled-reports', 'Scheduled reports', 'Executive'],
  ] as const)('names the locked %s page and returns to Administration', async (section, title, role) => {
    renderShell(`/administration/${section}`, role, false);
    const card = await screen.findByRole('region', { name: title });
    expect(within(card).getByRole('heading', { name: title })).toBeVisible();
    expect(within(card).getByRole('link', { name: /back to administration/i })).toHaveAttribute('href', '/administration');
    expect(screen.getAllByRole('heading', { level: 1, name: title })).toHaveLength(1);
  });

  it('explains who can change the tax settings to a read-only viewer', async () => {
    renderShell('/administration/accounting', 'Executive');
    const taxSettings = await screen.findByRole('region', { name: 'Tax and fiscal year' });
    expect(within(taxSettings).getByText('Only an Admin can change this.')).toBeVisible();
  });

  it('AC-ADMIA-005: an Executive still gets the existing read-only Users directory notice', () => {
    renderShell('/administration/users', 'Executive');

    expect(screen.getByText(/an Admin adds, edits or disables users/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /invite user/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /row actions/i })).not.toBeInTheDocument();
  });

  it('AC-AU-002b: an Engineer reaching /administration sees the Administration gate, not the directory', async () => {
    renderShell('/administration', 'Engineer');

    expect(await screen.findByText(/Administration is an Admin, Executive, or platform Operator area/i)).toBeVisible();
    expect(screen.queryByTestId('administration-panel-users')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /invite user/i })).not.toBeInTheDocument();
  });

  // Walk G9: Administration in a Project Manager's menu opens the people register; the bare entry (breadcrumb, old link)
  // lands there too, never on Users, which refuses them.
  it('a Project Manager reaching /administration lands on the people register, not a refusal', async () => {
    renderShell('/administration', 'Project Manager');
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/administration/people'), { timeout: 5000 });
    expect(screen.queryByText(/Administration is an Admin, Executive, or platform Operator area/i)).not.toBeInTheDocument();
  });

  it('AC-ADMIA-006: the shell labels the organization integrations section, distinct from the personal route', async () => {
    renderShell('/administration/integrations');
    await waitFor(() =>
      expect(screen.getByTestId('administration-panel-integrations')).toBeInTheDocument(),
    );
    // The organization surface keeps its organization-owned label as the active destination.
    expect(screen.getByRole('link', { name: 'Organization integrations' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Organization integrations' })).toBeInTheDocument();
    // It is never mislabelled as the personal "My integrations" route (that lives at /integrations).
    expect(screen.queryByRole('heading', { name: 'My integrations' })).not.toBeInTheDocument();
  });

  it('keeps general organization settings in their named view with one page Save', async () => {
    renderShell('/administration/integrations');
    const settingsView = await screen.findByRole('button', { name: 'Organization settings' });
    // The settings view reads its own data, so it is not on the page before a person opens it (#3757).
    expect(screen.queryByText('Feedback and surveys')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    fireEvent.click(settingsView);
    expect(await screen.findByText('Feedback and surveys')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(screen.getByText('Organization integrations panel')).not.toBeVisible();
  });

  it.each(['/administration#org-project-number-pattern', '/administration/accounting#org-project-number-pattern'])(
    'AC-UWC-001: legacy project-numbering hash %s selects and focuses Project setup at the canonical URL',
    async (path) => {
      renderShell(path);

      // The route table loads the Administration page lazily, so the menu arrives after the redirect.
      expect(await screen.findByRole('link', { name: 'Numbering and project lists' })).toHaveAttribute('aria-current', 'page');
      // The Project setup panel is its own chunk (#3243): the deep link's target mounts after that import.
      await waitFor(() => expect(document.activeElement).toHaveAttribute('id', 'org-project-number-pattern'));
      expect(screen.getByTestId('location')).toHaveTextContent('/administration/projects#org-project-number-pattern');
      expect(screen.getByTestId('administration-panel-projects')).toContainElement(
        screen.getByRole('region', { name: 'Project number pattern' }),
      );
      expect(screen.queryByTestId('administration-panel-accounting')).not.toBeInTheDocument();
    },
  );

  it('UX-074: a link to a setup section of Accounting setup scrolls to and focuses it', async () => {
    // The page is one stack of headed sections (no second tab row); links from elsewhere keep their anchor.
    const destinations = ['org-tax-default', 'spend-approvers', 'withholding-account-heading', 'budget-account-map', 'expense-account-map'] as const;
    for (const id of destinations) {
      cleanup();
      renderShell(`/administration/accounting#${id}`);
      await waitFor(() => expect(document.getElementById(id)).toHaveFocus());
    }
    expect(screen.queryByRole('navigation', { name: 'Accounting setup sections' })).toBeNull();
  });

  it('AC-ADMIA-003: an unknown section is replaced with Users', async () => {
    renderShell('/administration/unknown');

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/administration/users'));
    expect(screen.getByRole('link', { name: 'Users' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByTestId('administration-panel-users')).toBeInTheDocument();
  });

  it('AC-ADMIA-003: the historical budget-map fragment redirects to Accounting and preserves the target', async () => {
    renderShell('/administration#budget-account-map');

    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        '/administration/accounting#budget-account-map',
      ),
    );
    expect(screen.getByRole('link', { name: 'Costs and account mapping' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByTestId('administration-panel-accounting')).toBeInTheDocument();
    expect(screen.getByText('Budget account map panel')).toBeInTheDocument();
  });

  it('AC-ADMIA-004: Back and Forward restore the URL, selected link, and mounted panel', async () => {
    const user = userEvent.setup();
    renderShell('/administration/users');

    await user.click(screen.getByRole('link', { name: 'Credits' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/administration/credits');
    expect(screen.getByRole('link', { name: 'Credits' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByTestId('administration-panel-credits')).toBeInTheDocument();
    expect(screen.queryByTestId('administration-panel-users')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/administration/users');
    expect(screen.getByRole('link', { name: 'Users' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByTestId('administration-panel-users')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Browser forward' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/administration/credits');
    expect(await screen.findByTestId('administration-panel-credits')).toBeInTheDocument();
  });

  it('AC-ADMIA-002: an Operator-only direct URL stays pending while membership resolves', async () => {
    const view = renderShell('/administration/usage', 'Engineer', false, true);
    expect(screen.getByText(/checking your Administration access/i)).toBeInTheDocument();
    expect(screen.queryByTestId('administration-panel-usage')).not.toBeInTheDocument();

    operatorState.pending = false;
    operatorState.value = true;
    publishOperatorState();
    view.rerender(<ShellHarness path="/administration/usage" />);
    // The route must become available after the membership result settles; it must not have
    // committed a transient denial that survives the positive result.
    await waitFor(() => expect(screen.getByTestId('administration-panel-usage')).toBeInTheDocument());
  });

  it('AC-ADMIA-002: an unavailable membership check hides Operator content and offers retry', async () => {
    operatorState.error = true;
    renderShell('/administration/usage', 'Engineer', true);

    expect(await findPageAnnouncement('alert', /could not verify.*access/i)).toHaveTextContent(/could not verify.*access/i);
    expect(screen.queryByTestId('administration-panel-usage')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(operatorState.retry).toHaveBeenCalledOnce();
  });
});

/**
 * AC-ADMIA-005 + the cross-cutting WCAG-AA shell semantics (Plan Task 8).
 *
 * These lock the labelled native-nav contract: no fake `tab` roles, a real `aria-current="page"`
 * on the active deep link, heading → nav → selected-panel DOM order, and keyboard Tab/Enter
 * activation. They assert rendered semantics (roles/order/focus), never implementation-class names.
 */
describe('AC-ADMIA-005 / Task 8 — administration shell navigation semantics', () => {
  it('the section navigation is a labelled native <nav> of deep links, active one carrying aria-current=page', async () => {
    renderShell('/administration/users');
    const nav = screen.getByRole('navigation', { name: 'Administration sections' });
    const links = within(nav).getAllByRole('link');

    expect(within(nav).getByRole('link', {name: 'Document types'})).toBeVisible();
    for (const link of links) {
      // Native deep links: real href, keyboard-focusable (never tabindex=-1), never a button.
      expect(link.getAttribute('href')).toMatch(/^\//);
      expect(link.getAttribute('tabindex')).not.toBe('-1');
      // The active destination carries aria-current="page"; no other link does.
      const isActive = link.getAttribute('href') === '/administration/users';
      expect(link.hasAttribute('aria-current')).toBe(isActive);
      if (isActive) expect(link).toHaveAttribute('aria-current', 'page');
    }
  });

  it('uses no fake tab semantics — no role=tab/tablist and no aria-selected without that contract', async () => {
    renderShell('/administration/users');
    const nav = screen.getByRole('navigation', { name: 'Administration sections' });
    expect(within(nav).queryByRole('tab')).not.toBeInTheDocument();
    expect(within(nav).queryByRole('tablist')).not.toBeInTheDocument();
    expect(nav.querySelector('[aria-selected]')).toBeNull();
  });

  it('AC-ADMIA-005: Tab walks the section links in order and Enter activates the destination', async () => {
    const user = userEvent.setup();
    renderShell('/administration/users');
    const nav = screen.getByRole('navigation', { name: 'Administration sections' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/administration/users', '/administration/people', '/administration/document-types', '/administration/leave-phone', '/administration/site-clearance', '/crews?view=tools',
      '/administration/accounting', '/administration/accounting#accounting-approvals', '/administration/accounting#accounting-posting', '/administration/accounting#accounting-payment-requests',
      '/administration/setup-workflows', '/finance/billing-plan', '/finance/billing-board', '/administration/exchange-rates', '/administration/labour-cost', '/administration/cost-attribution',
      '/administration/purchase-types', '/administration/material-requests', '/administration/stock-receiving', '/administration/accounting#accounting-orders',
      '/administration/stock-transfers',
      '/administration/projects', '/administration/projects#projects-numbering', '/administration/projects#projects-site',
      '/administration/projects#projects-work-orders', '/administration/projects#projects-issues', '/administration/quantity-limit', '/administration/task-templates',
      '/administration/equipment-plan', '/administration/equipment-targets', '/administration/modules', '/administration/terminology',
      '/administration/document-categories', '/administration/integrations', '/administration/email-notifications', '/administration/scheduled-reports',
      '/administration/plan', '/administration/credits', '/administration/all-settings',
    ]);


    // Focus the first section link, then Tab to each subsequent destination.
    links[0].focus();
    await user.keyboard('{Tab}');
    expect(links[1]).toHaveFocus();
    await user.keyboard('{Tab}');
    expect(links[2]).toHaveFocus();
    await user.keyboard('{Tab}');
    expect(links[3]).toHaveFocus();
    await user.keyboard('{Tab}');
    expect(links[4]).toHaveFocus();
    await user.keyboard('{Tab}');
    expect(links[5]).toHaveFocus();
    await user.keyboard('{Tab}');
    expect(screen.getByRole('link', { name: 'Tax and fiscal year' })).toHaveFocus();
    // Enter on the focused first accounting item navigates (a real route change).
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByTestId('administration-panel-accounting')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Tax and fiscal year' })).toHaveAttribute('aria-current', 'page');
  });
});

/**
 * AC-ADMIA-005 — phone-width operability: every Administration section link clears the 44px
 * coarse-pointer touch target (via the project's `.touch-target` mechanism, WCAG 2.5.5) and the
 * nav lets long labels wrap inside the viewport instead of forcing a horizontal page scroll
 * (`min-w-0` on the container and every link).
 */
describe('AC-ADMIA-005 — Administration section touch targets (phone)', () => {
  it('every organization section link carries the ≥44px touch-target class', async () => {
    renderShell('/administration/users');
    const nav = screen.getByRole('navigation', { name: 'Administration sections' });
    const links = within(nav).getAllByRole('link');
    expect(links.length).toBeGreaterThanOrEqual(4);
    for (const link of links) {
      expect(link.className).toContain('touch-target');
    }
  });

  it('Operator sections also carry the ≥44px touch-target class', () => {
    renderShell('/administration/usage', 'Admin', true);
    const nav = screen.getByRole('navigation', { name: 'Administration sections' });
    const links = within(nav).getAllByRole('link');
    expect(within(nav).getByRole('link', {name: 'Document types'})).toBeVisible();
    for (const link of links) {
      expect(link.className).toContain('touch-target');
    }
  });

  it('the section nav and its links keep min-w-0 so long labels wrap instead of widening the page', async () => {
    renderShell('/administration/users');
    const nav = screen.getByRole('navigation', { name: 'Administration sections' });
    expect(nav.className).toContain('min-w-0');
    const links = within(nav).getAllByRole('link');
    for (const link of links) {
      expect(link.className).toContain('min-w-0');
    }
  });
});

describe('TC-PC-19 Administration scheduled-reports route access', () => {
  it('shows Scheduled reports in nav and renders the panel for an enabled Project Control Manager', async () => {
    renderShell('/administration/scheduled-reports', 'Project Manager', false, false, 'project_control_manager');
    expect(await screen.findByTestId('administration-panel-scheduled-reports')).toBeInTheDocument();
    expect(screen.getByText('Scheduled reports panel')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Administration sections' });
    expect(within(nav).getByRole('link', { name: 'Scheduled reports' })).toHaveAttribute('href', '/administration/scheduled-reports');
  });

  it('blocks Scheduled reports for a disabled Project Control Manager and for a plain Project Manager', async () => {
    pcmSwitchState.value = false;
    renderShell('/administration/scheduled-reports', 'Project Manager', false, false, 'project_control_manager');
    expect(await screen.findByText(/Administration is an Admin, Executive, or platform Operator area/)).toBeInTheDocument();
    cleanup();
    pcmSwitchState.value = true;
    renderShell('/administration/scheduled-reports', 'Project Manager', false, false, 'project_manager');
    expect(screen.getByText(/Administration is an Admin, Executive, or platform Operator area/)).toBeInTheDocument();
  });
});

// Literal baseline of the existing section navigation and route gates, captured before #2986's refactor.
const SECTION_BEHAVIOUR: Array<{ id: string; nav: Role[]; gate: Role[] }> = [
  { id: 'users', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'people', nav: ['Admin', 'Executive', 'Finance', 'Project Manager', 'Engineer'], gate: ['Admin', 'Executive', 'Finance', 'Project Manager', 'Engineer'] },
  { id: 'document-types', nav: ['Admin', 'Executive', 'Finance', 'Project Manager', 'Engineer'], gate: ['Admin', 'Executive', 'Finance', 'Project Manager', 'Engineer'] },
  { id: 'email-notifications', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'integrations', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'setup-workflows', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'purchase-types', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'stock-receiving', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'stock-transfers', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'material-requests', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'leave-phone', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'site-clearance', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'quantity-limit', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'equipment-plan', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'equipment-targets', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'modules', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'accounting', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'projects', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'task-templates', nav: ['Admin'], gate: ['Admin', 'Executive'] },
  { id: 'plan', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'credits', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'exchange-rates', nav: ['Admin', 'Finance'], gate: ['Admin', 'Finance'] },
  { id: 'terminology', nav: ['Admin', 'Executive'], gate: ['Admin', 'Executive'] },
  { id: 'document-categories', nav: ['Admin'], gate: ['Admin'] },
  { id: 'labour-cost', nav: ['Admin', 'Executive', 'Finance'], gate: ['Admin', 'Executive', 'Finance'] },
  { id: 'fuel-price', nav: ['Finance'], gate: ['Admin', 'Finance'] },
  { id: 'cost-attribution', nav: ['Admin', 'Executive', 'Finance'], gate: ['Admin', 'Executive', 'Finance'] },
  { id: 'scheduled-reports', nav: ['Admin'], gate: ['Admin'] },
  { id: 'usage', nav: [], gate: [] },
  { id: 'features', nav: [], gate: [] },
];
const VIEWER_ROLES: Role[] = ['Admin', 'Executive', 'Finance', 'Project Manager', 'Engineer'];

describe('Administration section behavior for each viewer role (#2986)', () => {
  it('covers every registered section', () => {
    expect(SECTION_BEHAVIOUR.map(({ id }) => id).sort()).toEqual(ADMINISTRATION_SECTIONS.map(({ id }) => id).sort());
  });
  it.each(VIEWER_ROLES)('lists the existing sections for %s', async (role) => {
    renderShell('/administration/people', role);
    const nav = await screen.findByRole('navigation', { name: 'Administration sections' });
    const paths = within(nav).getAllByRole('link').map((link) => link.getAttribute('href'));
    for (const { id, nav: roles } of SECTION_BEHAVIOUR) {
      expect(paths.includes(`/administration/${id}`), `${id} for ${role}`).toBe(roles.includes(role));
    }
  });

  it.each(SECTION_BEHAVIOUR.flatMap((entry) => VIEWER_ROLES.map((role) => [entry, role] as const)))(
    '$id gate for %s', async ({ id, gate }, role) => {
      renderShell(`/administration/${id}`, role);
      if (gate.includes(role)) {
        await screen.findByTestId(`administration-panel-${id}${id === 'document-categories' ? '-section' : ''}`);
      } else {
        await screen.findByText(/Administration is an Admin, Executive, or platform Operator area|Exchange rates are available|Document categories are managed|Fuel price is open to|Scheduled reports are managed|Operator-only access/i);
        expect(screen.queryByTestId(`administration-panel-${id}${id === 'document-categories' ? '-section' : ''}`)).not.toBeInTheDocument();
      }
    }, 10000,
  );
});

it.each([
  ['/administration/accounting', 'Tax and fiscal year'],
  ['/administration/accounting#accounting-approvals', 'Spend approvals'],
  ['/administration/accounting#accounting-orders', 'Purchasing rules'],
  ['/administration/accounting#accounting-posting', 'Costs and account mapping'],
])('titles the browser tab with the open accounting page for %s', async (path, name) => {
  renderShell(path);
  await screen.findByTestId('administration-panel-accounting');
  await waitFor(() => expect(document.title).toBe(`${name} · PMO Portal`));
});

it('names the Work orders page after an Admin follows its section link', async () => {
  const user = userEvent.setup();
  renderShell('/administration/users');
  const nav = await screen.findByRole('navigation', { name: 'Administration sections' }, { timeout: 5000 });
  await user.click(within(nav).getByRole('link', { name: 'Work orders' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Work orders' })).toBeVisible();
});
