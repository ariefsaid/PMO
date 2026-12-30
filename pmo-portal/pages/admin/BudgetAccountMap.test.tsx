const ledgerMock = vi.hoisted(() => vi.fn().mockResolvedValue([{ external_tier: 'erpnext', status: 'active' }]));
vi.mock('@/src/lib/repositories', () => ({ repositories: { integrations: { listBindings: ledgerMock } } }));
/**
 * AC-BUD-011/012 — pages/admin/BudgetAccountMap.tsx: the Admin CRUD surface for the category↔account
 * BIJECTION (FR-BUD-110..113). Mirrors AdminUsers.test.tsx's "react-query + the repository seam
 * directly" mocking idiom (`@/src/lib/repositories/budgetProjection` is mocked; usePermission reads
 * the real JWT role via the mocked `useEffectiveRole`).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, waitFor, act } from '@testing-library/react';
import { toast as sonnerToast } from 'sonner';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { MemoryRouter, useNavigate } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

const { listMock, catalogueMock, createMock, updateMock, deleteMock, setPushMock } = vi.hoisted(() => ({
  listMock: vi.fn(),
  catalogueMock: vi.fn(),
  createMock: vi.fn(),
  updateMock: vi.fn(),
  deleteMock: vi.fn(),
  setPushMock: vi.fn(),
}));

vi.mock('@/src/lib/repositories/budgetProjection', () => ({
  listBudgetCategoryAccountMap: listMock,
  listBudgetPostingAccountCatalogue: catalogueMock,
  createBudgetCategoryAccountMapRow: createMock,
  updateBudgetCategoryAccountMapRow: updateMock,
  deleteBudgetCategoryAccountMapRow: deleteMock,
  setBudgetPushAccount: setPushMock,
}));

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' } }) }));
vi.mock('@/src/hooks/useErpnextBinding', () => ({ useErpnextBinding: () => ({ data: { status: 'active' }, isError: false }) }));
let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import BudgetAccountMap from './BudgetAccountMap';
import { Constants } from '@/src/lib/supabase/database.types';

// The toast library's store replays still-active toasts into the next provider — clear them.
afterEach(() => {
  act(() => { sonnerToast.dismiss(); });
});


/**
 * Router-driven fragment navigation control (AC-ADMIA-004). The focus/scroll behavior is keyed to
 * the ROUTER hash (the single source of truth), so these tests navigate a MemoryRouter — while the
 * panel stays mounted and loaded — rather than mutating the global `window.location.hash`.
 */
const FragmentNav: React.FC = () => {
  const navigate = useNavigate();
  return (
    <>
      <button
        type="button"
        onClick={() => navigate({ pathname: '/administration/accounting', hash: '#budget-account-map' })}
      >
        go-fragment
      </button>
      <button type="button" onClick={() => navigate({ pathname: '/administration/accounting', hash: '' })}>
        clear-fragment
      </button>
    </>
  );
};

/**
 * jsdom loads no CSS, so user-event's per-event pointer-events probe (`getComputedStyle` up the
 * ancestor chain) proves nothing and costs most of a modal test's time here; `delay: null` drops the
 * timer it inserts between keystrokes to imitate a person typing. Both are the library's own knobs —
 * every dispatched event, focus move and assertion is unchanged.
 */
const setupUser = () => userEvent.setup({ delay: null, pointerEventsCheck: 0 });

const selectCatalogueAccount = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, account: string) => {
  await user.click(within(dialog).getByRole('combobox', { name: /erp account/i }));
  const search = await screen.findByRole('combobox', { name: /^(search|cari) /i });
  // Search by the account CODE, as an operator reads it off the chart ("5400", "TEST-HOTEL"), not by
  // retyping the whole label: jsdom pays ~17 ms per keystroke for the dependent render, and the
  // option the test then picks and saves is still the full account named below.
  await user.type(search, account.split(' - ')[0]);
  await user.click(await screen.findByRole('option', { name: new RegExp(account, 'i') }));
};

const openRowOptions = async (user: ReturnType<typeof userEvent.setup>, category: string) => {
  const row = (await screen.findByText(category)).closest('tr')!;
  await user.click(within(row).getByLabelText('Account options'));
  return row;
};

/**
 * #3380 — why these tests start from a seeded cache, and when they must not.
 *
 * The page reads in three steps: ERP bindings → the map rows → the account chart (#2114 gates the
 * chart on the map, and on the role). In jsdom every landing step commits the whole ~185-node page:
 * this file measured a mount at 28 ms, the map commit at 46–230 ms and the chart commit at 2–40 ms,
 * so "Review 1 proposal" appeared 0.2–1.4 s after `render` — straddling RTL's 1 s `findBy` default.
 * On a loaded box that chain exceeded 1 s in 1–5 tests per run: the reported timeout, still showing
 * "Loading the account chart". Nothing else is slow (no timer, retry, lazy import or chart library
 * in the read): 48 tests summed 38.6 s of jsdom render/act work, and 22 s of one-off module graph.
 *
 * A test that is ABOUT the read — loading, error, "the chart is not requested", read order — passes
 * `'live'` and drives the real repository mocks. Every other test starts where the operator arrives:
 * the page already loaded, in ONE commit, then asserts the same behaviour as before.
 */
interface PageSeeds {
  rows?: unknown[];
  catalogue?: unknown;
  bindings?: unknown[];
}

const ORG_ID = 'org1';
const MAP_KEY = ['budget-category-account-map'];
const BINDINGS_KEY = ['integrations', 'bindings', ORG_ID];
const CHART_KEY = ['uxs11', 'account-catalogue', ORG_ID];

const ACTIVE_BINDING = [{ external_tier: 'erpnext', status: 'active' }];
const DEFAULT_ROWS = [{ id: 'm-labor', category: 'Labor', erpAccount: '5100 - Direct Costs', isPushTarget: true }];
const DEFAULT_CATALOGUE = {
  source: 'mirror',
  accounts: [
    { account: '5100 - Direct Costs', accountName: 'Labor', accountNumber: '5100', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    { account: '5200 - Materials', accountName: 'Materials', accountNumber: '5200', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    { account: '5100 - New Account', accountName: 'Labor', accountNumber: '5101', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    { account: '5400 - Travel Expenses', accountName: 'Travel expenses', accountNumber: '5400', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    { account: '6100 - Office', accountName: 'Office overhead', accountNumber: '6100', parentAccount: 'Operating Expenses', rootType: 'Expense', isGroup: false, disabled: false },
  ],
};

const renderPage = (
  role: Role = 'Admin',
  initial = '/administration/accounting',
  seeds: PageSeeds | 'live' = {},
  section = false,
) => {
  realRole = role;
  // `staleTime: Infinity` keeps seeded data — and a live read that already resolved — from refetching
  // on mount. A mutation still invalidates and refetches (the page's own write path is unchanged).
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (seeds !== 'live') {
    client.setQueryData(MAP_KEY, seeds.rows ?? DEFAULT_ROWS);
    client.setQueryData(BINDINGS_KEY, seeds.bindings ?? ACTIVE_BINDING);
    client.setQueryData(CHART_KEY, seeds.catalogue ?? DEFAULT_CATALOGUE);
  }
  const view = render(
    <MemoryRouter initialEntries={[initial]}>
      <QueryClientProvider client={client}>
        <ToastProvider>
          {section ? <SettingsSaveProvider administration><BudgetAccountMap /><SettingsSaveAction /></SettingsSaveProvider> : <BudgetAccountMap />}
          <FragmentNav />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { ...view, client };
};

beforeEach(() => {
  ledgerMock.mockResolvedValue(ACTIVE_BINDING);
  listMock.mockReset();
  catalogueMock.mockReset();
  createMock.mockReset();
  updateMock.mockReset();
  deleteMock.mockReset();
  setPushMock.mockReset();
  setPushMock.mockResolvedValue(undefined);
  // The live path's repository answers match the seeded fixtures above, so a refetch (a mutation, a
  // retry) lands on the same page state a seeded test starts from.
  listMock.mockResolvedValue(DEFAULT_ROWS);
  catalogueMock.mockResolvedValue(DEFAULT_CATALOGUE);
  createMock.mockResolvedValue({ category: 'Materials', erpAccount: '5200 - Materials' });
  updateMock.mockResolvedValue({ category: 'Labor', erpAccount: '5100 - New Account' });
  deleteMock.mockResolvedValue(undefined);
  realRole = 'Admin';
});

describe('BudgetAccountMap — account proposals (AC-UX-076/077)', () => {
  it('#2114 a viewer who is shown nothing from the chart sends no account catalogue request; a manager sends one', async () => {
    listMock.mockResolvedValue(Constants.public.Enums.budget_category.map((category, index) => ({
      id: `m-${index}`, category, erpAccount: '5100 - Direct Costs', isPushTarget: true,
    })));
    const viewer = renderPage('Engineer', '/administration/accounting', 'live');
    await waitFor(() => expect(listMock).toHaveBeenCalled());
    await screen.findByText('Only an Admin can change this.');
    expect(catalogueMock).not.toHaveBeenCalled();
    viewer.unmount();
    renderPage('Admin', '/administration/accounting', 'live');
    await waitFor(() => expect(catalogueMock).toHaveBeenCalledTimes(1));
  });

  it.each(['Finance', 'Executive'] as const)('#2114 %s: the account chart request starts before the map request resolves', async (role) => {
    let releaseMap!: (rows: unknown[]) => void;
    listMock.mockReturnValue(new Promise((r) => { releaseMap = r; }));
    catalogueMock.mockReturnValue(new Promise(() => {}));
    renderPage(role, '/administration/accounting', 'live');
    await waitFor(() => expect(listMock).toHaveBeenCalled());
    // map still unresolved: the chart read must already be in flight
    await waitFor(() => expect(catalogueMock).toHaveBeenCalledTimes(1));
    await act(async () => { releaseMap([]); });
    expect(await screen.findByText('Loading the account chart…')).toBeInTheDocument();
  });

  it('retains the mapped category and proposes only the unmatched direct-cost category', async () => {
    renderPage();
    expect(await screen.findByRole('button', { name: 'Review 1 proposal' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Suggested posting accounts' })).toBeInTheDocument();
    expect(screen.queryByText('6100 - Office')).not.toBeInTheDocument();
  });

  it('confirms proposed choices once before saving them', async () => {
    const user = setupUser();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Review 1 proposal' }));
    const confirm = await screen.findByRole('dialog', { name: 'Confirm proposed posting accounts?' });
    expect(within(confirm).getByText(/Materials → 5200 - Materials/)).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Confirm proposals' }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Materials', '5200 - Materials', true, expect.any(String)));
  });

  it('hides the proposal panel when every budget category already has a posting account', async () => {
    const everyCategoryMapped = Constants.public.Enums.budget_category.map((category, index) => ({
      id: `mapped-${index}`, category, erpAccount: `Account ${index}`, isPushTarget: true,
    }));
    listMock.mockResolvedValue(everyCategoryMapped);
    renderPage('Admin', '/administration/accounting', { rows: everyCategoryMapped });
    expect(await screen.findByText('Budget account map')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Suggested posting accounts' })).not.toBeInTheDocument();
    expect(screen.queryByText(/no clear direct-cost match/i)).not.toBeInTheDocument();
  });

  it('shows partial-save feedback when one proposal fails to persist', async () => {
    const user = setupUser();
    createMock.mockRejectedValue(new Error('save failed'));
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Review 1 proposal' }));
    const confirm = await screen.findByRole('dialog', { name: 'Confirm proposed posting accounts?' });
    await user.click(within(confirm).getByRole('button', { name: 'Confirm proposals' }));
    expect(await screen.findByText(/Some proposals were not saved \(Materials\)/)).toHaveAttribute('role', 'alert');
  });

  it('C1: a failed proposal write keeps its confirm dialog open with the error beside Confirm', async () => {
    createMock.mockRejectedValueOnce(new Error('offline'));
    const user = setupUser();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Review 1 proposal' }));
    let confirm = await screen.findByRole('dialog', { name: 'Confirm proposed posting accounts?' });
    await user.click(within(confirm).getByRole('button', { name: 'Confirm proposals' }));

    confirm = await screen.findByRole('dialog', { name: 'Confirm proposed posting accounts?' });
    expect(within(confirm).getByRole('alert')).toHaveTextContent(/Some proposals were not saved/);
    expect(within(confirm).getByRole('button', { name: 'Confirm proposals' })).toBeEnabled();
    await user.click(within(confirm).getByRole('button', { name: 'Confirm proposals' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Confirm proposed posting accounts?' })).not.toBeInTheDocument());
  });

  it('C1: a failed proposal save carries its own retry once the confirm dialog is closed', async () => {
    createMock.mockRejectedValueOnce(new Error('offline'));
    const user = setupUser();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Review 1 proposal' }));
    const confirm = await screen.findByRole('dialog', { name: 'Confirm proposed posting accounts?' });
    await user.click(within(confirm).getByRole('button', { name: 'Confirm proposals' }));
    expect(await screen.findByText(/Some proposals were not saved \(Materials\)/)).toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    // The sentence naming the failed categories stays, and it is no longer a dead end: it retries
    // the same loop in place (the Review control alone read as if nothing had been attempted).
    const sentence = await screen.findByText(/Some proposals were not saved \(Materials\)/);
    expect(sentence).toHaveAttribute('role', 'alert');
    createMock.mockResolvedValue({ category: 'Materials', erpAccount: '5200 - Materials' });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(2));
  });

  it('C1: a read-only viewer is told that only an Admin can change the budget account map', async () => {
    renderPage('Engineer');
    expect(await screen.findByText('Budget account map')).toBeInTheDocument();
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
  });

  it('#3409 the map waits for the accounting-system read, so the page paints once and a native org never flashes the map', async () => {
    let releaseBindings!: (rows: unknown[]) => void;
    ledgerMock.mockReturnValue(new Promise((r) => { releaseBindings = r; }));
    renderPage('Admin', '/administration/accounting', 'live');
    await waitFor(() => expect(listMock).toHaveBeenCalled());
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); }); // the map rows land; bindings still in flight
    expect(screen.getByTestId('budget-account-map-loading')).toBeInTheDocument();
    expect(screen.queryByText('Budget account map')).not.toBeInTheDocument();
    await act(async () => { releaseBindings([]); });
    expect(await screen.findByText('Native equipment costing')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(catalogueMock).not.toHaveBeenCalled();
  });

  it('keeps the account chart loading state distinct from a loaded empty proposal set', async () => {
    catalogueMock.mockReturnValue(new Promise(() => {}));
    renderPage('Admin', '/administration/accounting', 'live');
    expect(await screen.findByText('Loading the account chart…')).toBeInTheDocument();
    expect(screen.queryByText(/no clear direct-cost match/i)).not.toBeInTheDocument();
  });

  it('clearly labels the live-chart fallback when the mirrored chart is empty', async () => {
    const emptyMirror = { source: 'erp-fallback', accounts: [] };
    catalogueMock.mockResolvedValue(emptyMirror);
    renderPage('Admin', '/administration/accounting', { catalogue: emptyMirror });
    expect(await screen.findByText(/saved account chart is empty/i)).toBeInTheDocument();
    expect(screen.getByText(/no clear direct-cost match/i)).toBeInTheDocument();
  });

  it.each(['Finance', 'Executive'] as const)('a %s viewer keeps both account-chart notes', async (role) => {
    const emptyMirror = { source: 'erp-fallback', accounts: [] };
    catalogueMock.mockResolvedValue(emptyMirror);
    renderPage(role, '/administration/accounting', { catalogue: emptyMirror });
    expect(await screen.findByText(/saved account chart is empty/i)).toBeInTheDocument();
    expect(screen.getByText(/no clear direct-cost match/i)).toBeInTheDocument();
  });

  it('an Admin whose chart cannot be read gets the failure from the page status line, not a second copy here', async () => {
    catalogueMock.mockRejectedValue(new Error('no active binding'));
    renderPage('Admin', '/administration/accounting', 'live');
    await waitFor(() => expect(catalogueMock).toHaveBeenCalled());
    expect(screen.queryByText('The account chart is unavailable.')).not.toBeInTheDocument();
  });

  it('a viewer with every category mapped sees nothing from the chart, so the chart is not requested', async () => {
    listMock.mockResolvedValue(Constants.public.Enums.budget_category.map((category, index) => ({
      id: `m-${index}`, category, erpAccount: '5100 - Direct Costs', isPushTarget: true,
    })));
    renderPage('Engineer', '/administration/accounting', 'live');
    expect(await screen.findByText('Only an Admin can change this.')).toBeInTheDocument();
    expect(catalogueMock).not.toHaveBeenCalled();
  });

  it('leaves categories for operator resolution rather than substituting an overhead account', async () => {
    const overheadOnly = { source: 'mirror', accounts: [
      { account: '6100 - Office', accountName: 'Office', accountNumber: '6100', parentAccount: 'Operating Expenses', rootType: 'Expense', isGroup: false, disabled: false },
    ] };
    catalogueMock.mockResolvedValue(overheadOnly);
    renderPage('Admin', '/administration/accounting', { catalogue: overheadOnly });
    expect(await screen.findByText(/No clear direct-cost match/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /review .*proposals/i })).not.toBeInTheDocument();
  });
});

describe('BudgetAccountMap — all categories always present (AC-BUD-010/011/012)', () => {
  it('AC-CAT-004 / AC-TVC-002: renders all ten categories with mapped accounts and actionable unmapped states', async () => {
    renderPage();
    for (const cat of ['Labor', 'Materials', 'Subcontractors', 'Equipment', 'Permits & Fees', 'Overheads', 'Contingency', 'Special expenses',
      'Travel & accommodation', 'Vehicle']) {
      expect(await screen.findByText(cat)).toBeInTheDocument();
    }
    expect(screen.getByText('5100 - Direct Costs')).toBeInTheDocument();
    expect(screen.getAllByText(/^Not mapped/)).toHaveLength(9);
  });

  it('shows a loading state while the map is fetching', () => {
    listMock.mockReturnValue(new Promise(() => {})); // never resolves
    renderPage('Admin', '/administration/accounting', 'live');
    expect(screen.getByTestId('budget-account-map-loading')).toBeInTheDocument();
  });

  it('shows an error state with retry on a failed fetch', async () => {
    listMock.mockRejectedValue(new Error('boom'));
    renderPage('Admin', '/administration/accounting', 'live');
    expect(await screen.findByText(/couldn.t load|could not be loaded/i)).toBeInTheDocument();
  });
});

describe('BudgetAccountMap — Admin-only affordances (FR-BUD-112)', () => {
  it('Admin reaches rare row actions through the account-options disclosure', async () => {
    const user = setupUser();
    renderPage('Admin');
    const labor = await openRowOptions(user, 'Labor');
    expect(within(labor).getByRole('button', { name: 'Edit 5100 - Direct Costs' })).toBeInTheDocument();
    expect(within(labor).getByRole('button', { name: 'Remove 5100 - Direct Costs' })).toBeInTheDocument();
    expect(within(labor).getByRole('button', { name: 'Add account to Labor' })).toBeInTheDocument();
    const materials = (await screen.findByText('Materials')).closest('tr')!;
    expect(materials.querySelector('details')).not.toHaveAttribute('open');
  });

  it('a non-Admin (Engineer) sees the same rows read-only — no write affordances', async () => {
    renderPage('Engineer');
    expect(await screen.findByText('5100 - Direct Costs')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit 5100 - Direct Costs' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /map materials/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove 5100 - Direct Costs' })).not.toBeInTheDocument();
  });
});

describe('BudgetAccountMap — CRUD (AC-BUD-010/011/012)', () => {
  it('AC-CAT-004: maps Special expenses through the existing repository with its canonical value', async () => {
    const user = setupUser();
    renderPage();
    const special = await openRowOptions(user, 'Special expenses');
    await user.click(within(special).getByRole('button', { name: 'Map Special expenses' }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, '5400 - Travel Expenses');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Special expenses', '5400 - Travel Expenses', true, expect.any(String)));
  });

  const PROJECT_ACCOUNTS = { source: 'mirror' as const, accounts: [
    { account: 'TEST-HOTEL - Project hotel', accountName: 'Project hotel', accountNumber: 'TEST-HOTEL', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    { account: 'TEST-TRAVEL - Project transport and travel', accountName: 'Project transport and travel', accountNumber: 'TEST-TRAVEL', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    { account: 'TEST-VEHICLE - Project vehicle rental', accountName: 'Project vehicle rental', accountNumber: 'TEST-VEHICLE', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
  ] };

  it('AC-TVC-002: maps Travel & accommodation to its push account', async () => {
    const user = setupUser();
    catalogueMock.mockResolvedValue(PROJECT_ACCOUNTS);
    renderPage('Admin', '/administration/accounting', { catalogue: PROJECT_ACCOUNTS });
    const travel = await openRowOptions(user, 'Travel & accommodation');
    await user.click(within(travel).getByRole('button', { name: 'Map Travel & accommodation' }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, 'TEST-HOTEL - Project hotel');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Travel & accommodation', 'TEST-HOTEL - Project hotel', true, expect.any(String)));
  });

  it('AC-TVC-002: adds a second, actuals-only account to Travel & accommodation', async () => {
    const user = setupUser();
    catalogueMock.mockResolvedValue(PROJECT_ACCOUNTS);
    const hotelRow = [
      { id: 'm-hotel', category: 'Travel & accommodation', erpAccount: 'TEST-HOTEL - Project hotel', isPushTarget: true },
    ];
    listMock.mockResolvedValue(hotelRow);
    renderPage('Admin', '/administration/accounting', { rows: hotelRow, catalogue: PROJECT_ACCOUNTS });
    const travel = await openRowOptions(user, 'Travel & accommodation');
    await user.click(within(travel).getByRole('button', { name: 'Add account to Travel & accommodation' }));
    const modal = await screen.findByRole('dialog', { name: 'Add account to Travel & accommodation' });
    await selectCatalogueAccount(user, modal, 'TEST-TRAVEL - Project transport and travel');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Travel & accommodation', 'TEST-TRAVEL - Project transport and travel', false, expect.any(String)));
  });

  it('AC-TVC-002: maps Vehicle to the vehicle rental account', async () => {
    const user = setupUser();
    catalogueMock.mockResolvedValue(PROJECT_ACCOUNTS);
    renderPage('Admin', '/administration/accounting', { catalogue: PROJECT_ACCOUNTS });
    const vehicle = await openRowOptions(user, 'Vehicle');
    await user.click(within(vehicle).getByRole('button', { name: 'Map Vehicle' }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, 'TEST-VEHICLE - Project vehicle rental');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Vehicle', 'TEST-VEHICLE - Project vehicle rental', true, expect.any(String)));
  });

  it('sends the category observed when the form opened with the write', async () => {
    const user = setupUser();
    renderPage();
    const materials = await openRowOptions(user, 'Materials');
    await user.click(within(materials).getByRole('button', { name: /map materials/i }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, '5200 - Materials');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Materials', '5200 - Materials', true, '[]'));
  });

  it('keeps a standalone edit visible and prevents retry after a concurrent change', async () => {
    const user = setupUser();
    renderPage();
    const labor = await openRowOptions(user, 'Labor');
    await user.click(within(labor).getByRole('button', { name: 'Edit 5100 - Direct Costs' }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, '5100 - New Account');
    updateMock.mockRejectedValueOnce({ code: '40001', message: 'changed' });
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    expect(await within(modal).findByText(/This row changed/)).toBeInTheDocument();
    expect(within(modal).getByRole('button', { name: /save/i })).toBeDisabled();
    expect(modal).toHaveTextContent('5100 - New Account');
    expect(listMock).toHaveBeenCalled();
    expect(updateMock).toHaveBeenCalledWith('m-labor', '5100 - New Account', 'Labor', JSON.stringify([['m-labor', '5100 - Direct Costs', true]]));
    expect(updateMock).toHaveBeenCalledTimes(1);
  });

  it('maps a previously-unmapped category (create)', async () => {
    const user = setupUser();
    renderPage();
    const materials = await openRowOptions(user, 'Materials');
    await user.click(within(materials).getByRole('button', { name: /map materials/i }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, '5200 - Materials');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Materials', '5200 - Materials', true, expect.any(String)));
  });

  it('#1507: an Odoo account, known by its code alone, is offered with its name and saved by its code', async () => {
    const user = setupUser();
    const odooChart = { source: 'mirror', accounts: [
      { account: '5200', accountName: 'Material costs', accountNumber: '5200', parentAccount: 'Direct cost', rootType: 'Expense', isGroup: false, disabled: false },
    ] };
    catalogueMock.mockResolvedValue(odooChart);
    renderPage('Admin', '/administration/accounting', { catalogue: odooChart });
    const materials = await openRowOptions(user, 'Materials');
    await user.click(within(materials).getByRole('button', { name: /map materials/i }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, '5200 - Material costs');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Materials', '5200', true, expect.any(String)));
  });

  it('repoints an already-mapped category (update)', async () => {
    const user = setupUser();
    renderPage();
    const labor = await openRowOptions(user, 'Labor');
    await user.click(within(labor).getByRole('button', { name: 'Edit 5100 - Direct Costs' }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, '5100 - New Account');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith('m-labor', '5100 - New Account', 'Labor', expect.any(String)));
    expect(setPushMock).not.toHaveBeenCalled();
  });

  it('⚑ the BIJECTION: mapping an account already used by ANOTHER category is blocked client-side, naming the conflict', async () => {
    const user = setupUser();
    renderPage();
    const materials = await openRowOptions(user, 'Materials');
    await user.click(within(materials).getByRole('button', { name: /map materials/i }));
    const modal = await screen.findByRole('dialog');
    await user.click(within(modal).getByRole('combobox', { name: /erp account/i }));
    const search = await screen.findByRole('combobox', { name: /^(search|cari) /i });
    await user.type(search, '5100 - Direct Costs');
    expect(screen.queryByRole('option', { name: /5100 - Direct Costs/i })).not.toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('unmaps a category with a confirm dialog', async () => {
    const user = setupUser();
    renderPage();
    const labor = await openRowOptions(user, 'Labor');
    await user.click(within(labor).getByRole('button', { name: 'Remove 5100 - Direct Costs' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: /unmap/i }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('m-labor', 'Labor', expect.any(String)));
  });
});

/**
 * ⚑ I-8 (rendered Discover pass, 2026-07-22) — the budget banner now LINKS here, so this page has to
 * be (a) reachable by that link and (b) able to answer the question the operator arrives with:
 * "which of these is blocking my push?"
 */
describe('BudgetAccountMap — I-8: reachable, and it marks what is blocking', () => {
  it('I-8 the section carries the anchor the budget banner links to', async () => {
    renderPage('Admin');
    await screen.findByText('Labor');
    expect(document.getElementById('budget-account-map')).not.toBeNull();
  });

  // ── AC-ADMIA-004 (fragment deep-link): the canonical accounting link ships with
  //    `#budget-account-map`, and the shell preserves that fragment across the redirect.
  //
  //    A reference click on an in-page anchor makes the browser scroll; a route navigation that
  //    lands on the fragment (History API replace + async panel mount) does NOT auto-scroll. The
  //    route-mounted panel must scroll/focus its own deep-link target once mounted, without
  //    trapping focus or adding a new visual token.
  //
  //    ⚑ The ROUTER hash (useLocation) is the source of truth, so these tests drive the fragment
  //    through MemoryRouter navigation — never `window.location.hash`.
  it('AC-ADMIA-004 deep-links via #budget-account-map: the map scrolls into view and receives focus', async () => {
    const scrollSpy = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
    renderPage('Admin', '/administration/accounting#budget-account-map');
    await screen.findByText('Labor');
    const section = document.getElementById('budget-account-map')!;
    await waitFor(() => expect(document.activeElement).toBe(section));
    expect(scrollSpy).toHaveBeenCalled();
    scrollSpy.mockRestore();
  });

  it('AC-ADMIA-004: a MemoryRouter fragment navigation while the panel is mounted+loaded focuses the map', async () => {
    const user = setupUser();
    const scrollSpy = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
    renderPage('Admin', '/administration/accounting'); // no fragment — panel mounts + loads
    await screen.findByText('Labor');
    const section = document.getElementById('budget-account-map')!;
    // No fragment yet → no focus steal.
    expect(document.activeElement).not.toBe(section);

    // Change the fragment via the router while the panel remains mounted and loaded.
    await user.click(screen.getByRole('button', { name: 'go-fragment' }));
    await waitFor(() => expect(document.activeElement).toBe(section));
    expect(scrollSpy).toHaveBeenCalled();

    // Clearing the fragment again must not steal focus a second time.
    await user.click(screen.getByRole('button', { name: 'clear-fragment' }));
    expect(document.activeElement).not.toBe(section);
    scrollSpy.mockRestore();
  });

  it('AC-ADMIA-004 without the fragment, the map does not steal focus', async () => {
    renderPage('Admin');
    await screen.findByText('Labor');
    expect(document.activeElement).not.toBe(document.getElementById('budget-account-map'));
  });

  it('I-8 an UNMAPPED category is marked "Not mapped" (the push-blocking rule is in the page help)', async () => {
    renderPage('Admin');
    await screen.findByText('Labor');
    const row = screen.getByText('Contingency').closest('tr')!;
    expect(within(row).getByText('Not mapped')).toBeInTheDocument();
  });

  it('I-8 a MAPPED category is not marked as blocking', async () => {
    renderPage('Admin');
    const row = (await screen.findByText('Labor')).closest('tr')!;
    expect(within(row).queryByText('Not mapped')).not.toBeInTheDocument();
  });
});

const MULTI = [
  { id: 'm-sal', category: 'Labor', erpAccount: 'Salary - PSC', isPushTarget: true },
  { id: 'm-all', category: 'Labor', erpAccount: 'Allowances - PSC', isPushTarget: false },
  { id: 'm-mat', category: 'Materials', erpAccount: 'COGS - PSC', isPushTarget: false },
];

describe('BudgetAccountMap — several accounts per category (#768)', () => {
  it('AC-BAM-008 lists every account of a category and marks the one budget push account', async () => {
    listMock.mockResolvedValue(MULTI);
    renderPage('Engineer', '/administration/accounting', { rows: MULTI });
    const labor = (await screen.findByText('Labor')).closest('tr')!;
    const salary = within(labor).getByText('Salary - PSC').parentElement!;
    expect(within(salary).getByText('Budget push')).toBeInTheDocument();
    await userEvent.click(within(labor).getByText(/more, actuals only/i));
    expect(within(labor).getByText('Allowances - PSC')).toBeInTheDocument();
    expect(within(labor).getAllByText('Budget push')).toHaveLength(1);
    expect(within(labor).queryByText('No push account')).not.toBeInTheDocument();
    expect(within(labor).queryByRole('button')).not.toBeInTheDocument();
  });

  it('AC-BAM-008 a category with accounts but no push account is marked as blocking every push', async () => {
    listMock.mockResolvedValue(MULTI);
    renderPage('Admin', '/administration/accounting', { rows: MULTI });
    const materials = (await screen.findByText('Materials')).closest('tr')!;
    expect(within(materials).getByText('No push account')).toBeInTheDocument();
  });

  it('AC-BAM-009 an account added to a category that has a push account is added read-only', async () => {
    listMock.mockResolvedValue(MULTI);
    const withSocialSecurity = { source: 'mirror', accounts: [
      ...MULTI.map((row) => ({ account: row.erpAccount, accountName: row.erpAccount, accountNumber: '5100', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false })),
      { account: 'Social Security - PSC', accountName: 'Social Security', accountNumber: '5103', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    ] };
    catalogueMock.mockResolvedValue(withSocialSecurity);
    const user = setupUser();
    renderPage('Admin', '/administration/accounting', { rows: MULTI, catalogue: withSocialSecurity });
    const labor = await openRowOptions(user, 'Labor');
    await user.click(within(labor).getByRole('button', { name: 'Add account to Labor' }));
    const modal = await screen.findByRole('dialog', { name: 'Add account to Labor' });
    await selectCatalogueAccount(user, modal, 'Social Security - PSC');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Labor', 'Social Security - PSC', false, expect.any(String)));
  });

  it('AC-BAM-009 an account added to a category with no push account becomes its push account', async () => {
    listMock.mockResolvedValue(MULTI);
    const withRawMaterials = { source: 'mirror', accounts: [
      ...MULTI.map((row) => ({ account: row.erpAccount, accountName: row.erpAccount, accountNumber: '5100', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false })),
      { account: 'Raw Materials - PSC', accountName: 'Raw Materials', accountNumber: '5201', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    ] };
    catalogueMock.mockResolvedValue(withRawMaterials);
    const user = setupUser();
    renderPage('Admin', '/administration/accounting', { rows: MULTI, catalogue: withRawMaterials });
    const materials = await openRowOptions(user, 'Materials');
    await user.click(within(materials).getByRole('button', { name: 'Add account to Materials' }));
    const modal = await screen.findByRole('dialog', { name: 'Add account to Materials' });
    await selectCatalogueAccount(user, modal, 'Raw Materials - PSC');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Materials', 'Raw Materials - PSC', true, expect.any(String)));
  });

  it('AC-BAM-009 an account already under another category is not selectable', async () => {
    listMock.mockResolvedValue(MULTI);
    const multiCatalogue = { source: 'mirror', accounts: MULTI.map((row) => ({
      account: row.erpAccount, accountName: row.erpAccount, accountNumber: '5100', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false,
    })) };
    catalogueMock.mockResolvedValue(multiCatalogue);
    const user = setupUser();
    renderPage('Admin', '/administration/accounting', { rows: MULTI, catalogue: multiCatalogue });
    const materials = await openRowOptions(user, 'Materials');
    await user.click(within(materials).getByRole('button', { name: 'Add account to Materials' }));
    const modal = await screen.findByRole('dialog', { name: 'Add account to Materials' });
    await user.click(within(modal).getByRole('combobox', { name: /erp account/i }));
    const search = await screen.findByRole('combobox', { name: /^(search|cari) /i });
    await user.type(search, 'Allowances - PSC');
    expect(screen.queryByRole('option', { name: /Allowances - PSC/i })).not.toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('AC-BAM-010 choosing a new push account confirms first, says it applies from the next push, then moves it', async () => {
    listMock.mockResolvedValue(MULTI);
    const user = setupUser();
    renderPage('Admin', '/administration/accounting', { rows: MULTI });
    await user.click(await screen.findByRole('button', { name: 'Use Allowances - PSC for budget push' }));
    const confirm = await screen.findByRole('dialog', { name: 'Push Labor to Allowances - PSC?' });
    expect(within(confirm).getByText(/keeps its current account until it is pushed again/i)).toBeInTheDocument();
    expect(setPushMock).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Use for push' }));
    await waitFor(() => expect(setPushMock).toHaveBeenCalledWith('m-all', 'Labor', expect.any(String)));
  });

  it('AC-BAM-011 the push account cannot be removed while its category has other accounts', async () => {
    listMock.mockResolvedValue(MULTI);
    renderPage('Admin', '/administration/accounting', { rows: MULTI });
    const labor = (await screen.findByText('Labor')).closest('tr')!;
    expect(within(labor).queryByRole('button', { name: 'Remove Salary - PSC' })).not.toBeInTheDocument();
    expect(within(labor).getByText('Make another account the push account to remove this one.')).toBeInTheDocument();
  });

  it('AC-BAM-011 removing a read-only account confirms, says its actuals stop counting, and deletes that row only', async () => {
    listMock.mockResolvedValue(MULTI);
    const user = setupUser();
    renderPage('Admin', '/administration/accounting', { rows: MULTI });
    await user.click(await screen.findByRole('button', { name: 'Remove Allowances - PSC' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Remove Allowances - PSC?' });
    expect(within(confirm).getByText(/stop counting toward this category/i)).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('m-all', 'Labor', expect.any(String)));
  });
});

describe('BudgetAccountMap T5 DataTable adoption', () => {
  it('lists every category in the shared DataTable with Category / ERP account / Actions headers for an Admin', async () => {
    renderPage('Admin');
    await screen.findByText('Labor');
    expect(screen.getByTestId('dt-table-branch')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Category', 'ERP account', 'Actions']);
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('a non-Admin sees no Actions column', async () => {
    renderPage('Finance');
    await screen.findByText('Labor');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Category', 'ERP account']);
  });

  it('on a phone each category is a stacked card with its account still visible', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
      renderPage('Admin');
      await screen.findByText('Labor');
      expect(screen.getByTestId('dt-card-branch')).toBeInTheDocument();
      expect(screen.getByText('5100 - Direct Costs')).toBeInTheDocument();
    } finally {
      window.matchMedia = original;
    }
  });
});

it('AC-NATIVE-EQU-003 native costing needs no accounting catalogue', async () => {
  ledgerMock.mockResolvedValue([]);
  renderPage('Admin', '/administration/accounting', 'live');
  expect(await screen.findByText(/Equipment hire uses native rates/)).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Suggested posting accounts' })).not.toBeInTheDocument();
  expect(catalogueMock).not.toHaveBeenCalled();
});

describe('Administration budget mapping drafts', () => {
  it('stages proposals and removals and retries only the refused removal', async () => {
    const user = setupUser();
    renderPage('Admin', '/administration/accounting', {}, true);
    deleteMock.mockRejectedValueOnce(new Error('refused'));
    await user.click(await screen.findByRole('button', { name: 'Review 1 proposal' }));
    await user.click(screen.getByRole('button', { name: 'Confirm proposals' }));
    const labor = await openRowOptions(user, 'Labor');
    await user.click(within(labor).getByRole('button', { name: 'Remove 5100 - Direct Costs' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /unmap/i }));
    expect(createMock).not.toHaveBeenCalled();
    expect(deleteMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('m-labor', 'Labor', expect.any(String)));
    expect(createMock).toHaveBeenCalledWith('Materials', '5200 - Materials', true, expect.any(String));
    await user.click(await screen.findByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledTimes(2));
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('refreshes on a concurrent write and holds the staged draft until reviewed again', async () => {
    const user = setupUser();
    renderPage('Admin', '/administration/accounting', {}, true);
    const labor = await openRowOptions(user, 'Labor');
    await user.click(within(labor).getByRole('button', { name: 'Edit 5100 - Direct Costs' }));
    await selectCatalogueAccount(user, await screen.findByRole('dialog'), '5100 - New Account');
    await user.click(screen.getByRole('button', { name: 'Apply account' }));
    updateMock.mockRejectedValueOnce({ code: '40001', message: 'changed' });
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/This row changed/)).toBeInTheDocument();
    expect(listMock).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Labor · 5100 - New Account/)).toBeInTheDocument();
  });

  it('refuses a reviewed proposal when a fresh chart makes the match ambiguous', async () => {
    const user = setupUser();
    renderPage('Admin', '/administration/accounting', {}, true);
    await user.click(await screen.findByRole('button', { name: 'Review 1 proposal' }));
    await user.click(screen.getByRole('button', { name: 'Confirm proposals' }));
    catalogueMock.mockResolvedValue({ ...DEFAULT_CATALOGUE, accounts: [...DEFAULT_CATALOGUE.accounts, {
      ...DEFAULT_CATALOGUE.accounts[1], account: '5201 - Materials', accountNumber: '5201',
    }] });
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/proposal is no longer current/i)).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
    expect(screen.getByText(/5200 - Materials/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
  });

  it.each(['map', 'binding', 'chart read'] as const)('retains a reviewed proposal when the fresh %s is invalid', async (changed) => {
    const user = setupUser();
    renderPage('Admin', '/administration/accounting', {}, true);
    await user.click(await screen.findByRole('button', { name: 'Review 1 proposal' }));
    await user.click(screen.getByRole('button', { name: 'Confirm proposals' }));
    if (changed === 'map') listMock.mockResolvedValue([...DEFAULT_ROWS, { id: 'remote', category: 'Materials', erpAccount: '5200 - Materials', isPushTarget: true }]);
    if (changed === 'binding') ledgerMock.mockResolvedValue([]);
    if (changed === 'chart read') catalogueMock.mockRejectedValue(new Error('offline'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/proposal is no longer current/i)).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
  });

  it('blocks a push switch when the category changes during confirmation', async () => {
    const user = setupUser();
    listMock.mockResolvedValue(MULTI);
    const { client: sectionClient } = renderPage('Admin', '/administration/accounting', { rows: MULTI }, true);
    await user.click(await screen.findByRole('button', { name: 'Use Allowances - PSC for budget push' }));
    const confirm = await screen.findByRole('dialog', { name: 'Push Labor to Allowances - PSC?' });
    act(() => { sectionClient.setQueryData(MAP_KEY, MULTI.map(row => row.id === 'm-sal' ? { ...row, erpAccount: 'Updated' } : row)); });
    await screen.findByText('Updated');
    await user.click(within(confirm).getByRole('button', { name: 'Use for push' }));
    expect(setPushMock).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });

  it('stages a manual change and does not write before the section save', async () => {
    const user = setupUser();
    renderPage('Admin', '/administration/accounting', {}, true);
    const labor = await openRowOptions(user, 'Labor');
    await user.click(within(labor).getByRole('button', { name: 'Edit 5100 - Direct Costs' }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, '5100 - New Account');
    await user.click(within(modal).getByRole('button', { name: 'Apply account' }));
    expect(updateMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith('m-labor', '5100 - New Account', 'Labor', expect.any(String)));
  });
});

describe('Budget mapping review boundaries', () => {
  it('never substitutes a refreshed proposal in an open confirmation', async () => {
    const user = setupUser();
    const { client } = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Review 1 proposal' }));
    const replacement = { ...DEFAULT_CATALOGUE, accounts: DEFAULT_CATALOGUE.accounts.map(a =>
      a.accountNumber === '5200' ? { ...a, account: '5201 - Materials' } : a) };
    catalogueMock.mockResolvedValue(replacement);
    await act(async () => { await client.refetchQueries({ queryKey: CHART_KEY }); });
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('5200 - Materials');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm proposals' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Materials');
    expect(createMock).not.toHaveBeenCalled();
  });

  it('retries only refused proposals even when a successful write is not yet visible', async () => {
    const user = setupUser();
    const catalogue = { ...DEFAULT_CATALOGUE, accounts: [...DEFAULT_CATALOGUE.accounts, {
      account: '5300 - Equipment', accountName: 'Equipment', accountNumber: '5300',
      parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false,
    }] };
    catalogueMock.mockResolvedValue(catalogue);
    createMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('refused'));
    renderPage('Admin', '/administration/accounting', { catalogue });
    await user.click(await screen.findByRole('button', { name: 'Review 2 proposals' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm proposals' }));
    await within(dialog).findByRole('alert');
    expect(createMock).toHaveBeenCalledTimes(2);
    await user.click(within(dialog).getByRole('button', { name: 'Confirm proposals' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(createMock).toHaveBeenCalledTimes(3);
    expect(createMock.mock.calls[2]).toEqual(createMock.mock.calls[1]);
  });

  it('restores an unsaved editor after a failed refresh and a successful retry', async () => {
    const user = setupUser();
    const { client } = renderPage('Admin', '/administration/accounting', {}, true);
    const labor = await openRowOptions(user, 'Labor');
    await user.click(within(labor).getByRole('button', { name: 'Edit 5100 - Direct Costs' }));
    await selectCatalogueAccount(user, await screen.findByRole('dialog'), '5100 - New Account');
    listMock.mockRejectedValueOnce(new Error('offline'));
    await act(async () => { await client.refetchQueries({ queryKey: MAP_KEY }); });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByRole('button', { name: 'Apply account' })).not.toBeInTheDocument();
    expect(updateMock).not.toHaveBeenCalled();
    await user.click(retry);
    await user.click(await screen.findByRole('button', { name: 'Apply account' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith('m-labor', '5100 - New Account', 'Labor', expect.any(String)));
  });

  it('hides an open editor on loss of access and retains its selected account', async () => {
    const user = setupUser();
    const { client } = renderPage('Admin', '/administration/accounting', {}, true);
    const labor = await openRowOptions(user, 'Labor');
    await user.click(within(labor).getByRole('button', { name: 'Edit 5100 - Direct Costs' }));
    await selectCatalogueAccount(user, await screen.findByRole('dialog'), '5100 - New Account');
    realRole = 'Engineer';
    act(() => { client.setQueryData(MAP_KEY, [...DEFAULT_ROWS, { ...DEFAULT_ROWS[0], category: 'Materials', id: 'm2' }]); });
    await screen.findByText('Only an Admin can change this.');
    expect(screen.queryByRole('button', { name: 'Apply account' })).not.toBeInTheDocument();
    expect(screen.getByText(/Your draft is kept/)).toHaveAttribute('role', 'alert');
    realRole = 'Admin';
    act(() => { client.setQueryData(MAP_KEY, DEFAULT_ROWS); });
    await user.click(await screen.findByRole('button', { name: 'Apply account' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith('m-labor', '5100 - New Account', 'Labor', expect.any(String)));
  });
});
