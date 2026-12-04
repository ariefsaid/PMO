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
import { ToastProvider } from '@/src/components/ui';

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

const selectCatalogueAccount = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, account: string) => {
  await user.click(within(dialog).getByRole('combobox', { name: /erp account/i }));
  const search = await screen.findByRole('combobox', { name: /^(search|cari) /i });
  await user.type(search, account);
  await user.click(await screen.findByRole('option', { name: new RegExp(account, 'i') }));
};

const openRowOptions = async (user: ReturnType<typeof userEvent.setup>, category: string) => {
  const row = (await screen.findByText(category)).closest('tr')!;
  await user.click(within(row).getByLabelText('Account options'));
  return row;
};

const renderPage = (role: Role = 'Admin', initial = '/administration/accounting') => {
  realRole = role;
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <BudgetAccountMap />
          <FragmentNav />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
};

beforeEach(() => {
  ledgerMock.mockResolvedValue([{ external_tier: 'erpnext', status: 'active' }]);
  listMock.mockReset();
  catalogueMock.mockReset();
  createMock.mockReset();
  updateMock.mockReset();
  deleteMock.mockReset();
  setPushMock.mockReset();
  setPushMock.mockResolvedValue(undefined);
  listMock.mockResolvedValue([{ id: 'm-labor', category: 'Labor', erpAccount: '5100 - Direct Costs', isPushTarget: true }]);
  catalogueMock.mockResolvedValue({
    source: 'mirror',
    accounts: [
      { account: '5100 - Direct Costs', accountName: 'Labor', accountNumber: '5100', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
      { account: '5200 - Materials', accountName: 'Materials', accountNumber: '5200', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
      { account: '5100 - New Account', accountName: 'Labor', accountNumber: '5101', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
      { account: '5400 - Travel Expenses', accountName: 'Travel expenses', accountNumber: '5400', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
      { account: '6100 - Office', accountName: 'Office overhead', accountNumber: '6100', parentAccount: 'Operating Expenses', rootType: 'Expense', isGroup: false, disabled: false },
    ],
  });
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
    const viewer = renderPage('Engineer');
    await waitFor(() => expect(listMock).toHaveBeenCalled());
    await screen.findByText('Only an Admin can change this.');
    expect(catalogueMock).not.toHaveBeenCalled();
    viewer.unmount();
    renderPage('Admin');
    await waitFor(() => expect(catalogueMock).toHaveBeenCalledTimes(1));
  });

  it.each(['Finance', 'Executive'] as const)('#2114 %s: the account chart request starts before the map request resolves', async (role) => {
    let releaseMap!: (rows: unknown[]) => void;
    listMock.mockReturnValue(new Promise((r) => { releaseMap = r; }));
    catalogueMock.mockReturnValue(new Promise(() => {}));
    renderPage(role);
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
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Review 1 proposal' }));
    const confirm = await screen.findByRole('dialog', { name: 'Confirm proposed posting accounts?' });
    expect(within(confirm).getByText(/Materials → 5200 - Materials/)).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Confirm proposals' }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Materials', '5200 - Materials', true));
  });

  it('hides the proposal panel when every budget category already has a posting account', async () => {
    listMock.mockResolvedValue(Constants.public.Enums.budget_category.map((category, index) => ({
      id: `mapped-${index}`, category, erpAccount: `Account ${index}`, isPushTarget: true,
    })));
    renderPage();
    expect(await screen.findByText('Budget account map')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Suggested posting accounts' })).not.toBeInTheDocument();
    expect(screen.queryByText(/no clear direct-cost match/i)).not.toBeInTheDocument();
  });

  it('shows partial-save feedback when one proposal fails to persist', async () => {
    const user = userEvent.setup();
    createMock.mockRejectedValue(new Error('save failed'));
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Review 1 proposal' }));
    const confirm = await screen.findByRole('dialog', { name: 'Confirm proposed posting accounts?' });
    await user.click(within(confirm).getByRole('button', { name: 'Confirm proposals' }));
    expect(await screen.findByText(/Some proposals were not saved \(Materials\)/)).toHaveAttribute('role', 'alert');
  });

  it('C1: a failed proposal write keeps its confirm dialog open with the error beside Confirm', async () => {
    createMock.mockRejectedValueOnce(new Error('offline'));
    const user = userEvent.setup();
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
    const user = userEvent.setup();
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

  it('keeps the account chart loading state distinct from a loaded empty proposal set', async () => {
    catalogueMock.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(await screen.findByText('Loading the account chart…')).toBeInTheDocument();
    expect(screen.queryByText(/no clear direct-cost match/i)).not.toBeInTheDocument();
  });

  it('clearly labels the live-chart fallback when the mirrored chart is empty', async () => {
    catalogueMock.mockResolvedValue({ source: 'erp-fallback', accounts: [] });
    renderPage();
    expect(await screen.findByText(/saved account chart is empty/i)).toBeInTheDocument();
    expect(screen.getByText(/no clear direct-cost match/i)).toBeInTheDocument();
  });

  it.each(['Finance', 'Executive'] as const)('a %s viewer keeps both account-chart notes', async (role) => {
    catalogueMock.mockResolvedValue({ source: 'erp-fallback', accounts: [] });
    renderPage(role);
    expect(await screen.findByText(/saved account chart is empty/i)).toBeInTheDocument();
    expect(screen.getByText(/no clear direct-cost match/i)).toBeInTheDocument();
  });

  it('an Admin whose chart cannot be read gets the failure from the page status line, not a second copy here', async () => {
    catalogueMock.mockRejectedValue(new Error('no active binding'));
    renderPage('Admin');
    await waitFor(() => expect(catalogueMock).toHaveBeenCalled());
    expect(screen.queryByText('The account chart is unavailable.')).not.toBeInTheDocument();
  });

  it('a viewer with every category mapped sees nothing from the chart, so the chart is not requested', async () => {
    listMock.mockResolvedValue(Constants.public.Enums.budget_category.map((category, index) => ({
      id: `m-${index}`, category, erpAccount: '5100 - Direct Costs', isPushTarget: true,
    })));
    renderPage('Engineer');
    expect(await screen.findByText('Only an Admin can change this.')).toBeInTheDocument();
    expect(catalogueMock).not.toHaveBeenCalled();
  });

  it('leaves categories for operator resolution rather than substituting an overhead account', async () => {
    catalogueMock.mockResolvedValue({ source: 'mirror', accounts: [
      { account: '6100 - Office', accountName: 'Office', accountNumber: '6100', parentAccount: 'Operating Expenses', rootType: 'Expense', isGroup: false, disabled: false },
    ] });
    renderPage();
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
    renderPage();
    expect(screen.getByTestId('budget-account-map-loading')).toBeInTheDocument();
  });

  it('shows an error state with retry on a failed fetch', async () => {
    listMock.mockRejectedValue(new Error('boom'));
    renderPage();
    expect(await screen.findByText(/couldn.t load/i)).toBeInTheDocument();
  });
});

describe('BudgetAccountMap — Admin-only affordances (FR-BUD-112)', () => {
  it('Admin reaches rare row actions through the account-options disclosure', async () => {
    const user = userEvent.setup();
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
    const user = userEvent.setup();
    renderPage();
    const special = await openRowOptions(user, 'Special expenses');
    await user.click(within(special).getByRole('button', { name: 'Map Special expenses' }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, '5400 - Travel Expenses');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Special expenses', '5400 - Travel Expenses', true));
  });

  const PROJECT_ACCOUNTS = { source: 'mirror' as const, accounts: [
    { account: 'TEST-HOTEL - Project hotel', accountName: 'Project hotel', accountNumber: 'TEST-HOTEL', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    { account: 'TEST-TRAVEL - Project transport and travel', accountName: 'Project transport and travel', accountNumber: 'TEST-TRAVEL', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    { account: 'TEST-VEHICLE - Project vehicle rental', accountName: 'Project vehicle rental', accountNumber: 'TEST-VEHICLE', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
  ] };

  it('AC-TVC-002: maps Travel & accommodation to its push account', async () => {
    const user = userEvent.setup();
    catalogueMock.mockResolvedValue(PROJECT_ACCOUNTS);
    renderPage();
    const travel = await openRowOptions(user, 'Travel & accommodation');
    await user.click(within(travel).getByRole('button', { name: 'Map Travel & accommodation' }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, 'TEST-HOTEL - Project hotel');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Travel & accommodation', 'TEST-HOTEL - Project hotel', true));
  });

  it('AC-TVC-002: adds a second, actuals-only account to Travel & accommodation', async () => {
    const user = userEvent.setup();
    catalogueMock.mockResolvedValue(PROJECT_ACCOUNTS);
    listMock.mockResolvedValue([
      { id: 'm-hotel', category: 'Travel & accommodation', erpAccount: 'TEST-HOTEL - Project hotel', isPushTarget: true },
    ]);
    renderPage();
    const travel = await openRowOptions(user, 'Travel & accommodation');
    await user.click(within(travel).getByRole('button', { name: 'Add account to Travel & accommodation' }));
    const modal = await screen.findByRole('dialog', { name: 'Add account to Travel & accommodation' });
    await selectCatalogueAccount(user, modal, 'TEST-TRAVEL - Project transport and travel');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Travel & accommodation', 'TEST-TRAVEL - Project transport and travel', false));
  });

  it('AC-TVC-002: maps Vehicle to the vehicle rental account', async () => {
    const user = userEvent.setup();
    catalogueMock.mockResolvedValue(PROJECT_ACCOUNTS);
    renderPage();
    const vehicle = await openRowOptions(user, 'Vehicle');
    await user.click(within(vehicle).getByRole('button', { name: 'Map Vehicle' }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, 'TEST-VEHICLE - Project vehicle rental');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Vehicle', 'TEST-VEHICLE - Project vehicle rental', true));
  });

  it('maps a previously-unmapped category (create)', async () => {
    const user = userEvent.setup();
    renderPage();
    const materials = await openRowOptions(user, 'Materials');
    await user.click(within(materials).getByRole('button', { name: /map materials/i }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, '5200 - Materials');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Materials', '5200 - Materials', true));
  });

  it('repoints an already-mapped category (update)', async () => {
    const user = userEvent.setup();
    renderPage();
    const labor = await openRowOptions(user, 'Labor');
    await user.click(within(labor).getByRole('button', { name: 'Edit 5100 - Direct Costs' }));
    const modal = await screen.findByRole('dialog');
    await selectCatalogueAccount(user, modal, '5100 - New Account');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith('m-labor', '5100 - New Account'));
    expect(setPushMock).not.toHaveBeenCalled();
  });

  it('⚑ the BIJECTION: mapping an account already used by ANOTHER category is blocked client-side, naming the conflict', async () => {
    const user = userEvent.setup();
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
    const user = userEvent.setup();
    renderPage();
    const labor = await openRowOptions(user, 'Labor');
    await user.click(within(labor).getByRole('button', { name: 'Remove 5100 - Direct Costs' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: /unmap/i }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('m-labor'));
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
    const user = userEvent.setup();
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
    renderPage('Engineer');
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
    renderPage('Admin');
    const materials = (await screen.findByText('Materials')).closest('tr')!;
    expect(within(materials).getByText('No push account')).toBeInTheDocument();
  });

  it('AC-BAM-009 an account added to a category that has a push account is added read-only', async () => {
    listMock.mockResolvedValue(MULTI);
    catalogueMock.mockResolvedValue({ source: 'mirror', accounts: [
      ...MULTI.map((row) => ({ account: row.erpAccount, accountName: row.erpAccount, accountNumber: '5100', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false })),
      { account: 'Social Security - PSC', accountName: 'Social Security', accountNumber: '5103', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    ] });
    const user = userEvent.setup();
    renderPage('Admin');
    const labor = await openRowOptions(user, 'Labor');
    await user.click(within(labor).getByRole('button', { name: 'Add account to Labor' }));
    const modal = await screen.findByRole('dialog', { name: 'Add account to Labor' });
    await selectCatalogueAccount(user, modal, 'Social Security - PSC');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Labor', 'Social Security - PSC', false));
  });

  it('AC-BAM-009 an account added to a category with no push account becomes its push account', async () => {
    listMock.mockResolvedValue(MULTI);
    catalogueMock.mockResolvedValue({ source: 'mirror', accounts: [
      ...MULTI.map((row) => ({ account: row.erpAccount, accountName: row.erpAccount, accountNumber: '5100', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false })),
      { account: 'Raw Materials - PSC', accountName: 'Raw Materials', accountNumber: '5201', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    ] });
    const user = userEvent.setup();
    renderPage('Admin');
    const materials = await openRowOptions(user, 'Materials');
    await user.click(within(materials).getByRole('button', { name: 'Add account to Materials' }));
    const modal = await screen.findByRole('dialog', { name: 'Add account to Materials' });
    await selectCatalogueAccount(user, modal, 'Raw Materials - PSC');
    await user.click(within(modal).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('Materials', 'Raw Materials - PSC', true));
  });

  it('AC-BAM-009 an account already under another category is not selectable', async () => {
    listMock.mockResolvedValue(MULTI);
    catalogueMock.mockResolvedValue({ source: 'mirror', accounts: MULTI.map((row) => ({
      account: row.erpAccount, accountName: row.erpAccount, accountNumber: '5100', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false,
    })) });
    const user = userEvent.setup();
    renderPage('Admin');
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
    const user = userEvent.setup();
    renderPage('Admin');
    await user.click(await screen.findByRole('button', { name: 'Use Allowances - PSC for budget push' }));
    const confirm = await screen.findByRole('dialog', { name: 'Push Labor to Allowances - PSC?' });
    expect(within(confirm).getByText(/keeps its current account until it is pushed again/i)).toBeInTheDocument();
    expect(setPushMock).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Use for push' }));
    await waitFor(() => expect(setPushMock).toHaveBeenCalledWith('m-all'));
  });

  it('AC-BAM-011 the push account cannot be removed while its category has other accounts', async () => {
    listMock.mockResolvedValue(MULTI);
    renderPage('Admin');
    const labor = (await screen.findByText('Labor')).closest('tr')!;
    expect(within(labor).queryByRole('button', { name: 'Remove Salary - PSC' })).not.toBeInTheDocument();
    expect(within(labor).getByText('Make another account the push account to remove this one.')).toBeInTheDocument();
  });

  it('AC-BAM-011 removing a read-only account confirms, says its actuals stop counting, and deletes that row only', async () => {
    listMock.mockResolvedValue(MULTI);
    const user = userEvent.setup();
    renderPage('Admin');
    await user.click(await screen.findByRole('button', { name: 'Remove Allowances - PSC' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Remove Allowances - PSC?' });
    expect(within(confirm).getByText(/stop counting toward this category/i)).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('m-all'));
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
  renderPage('Admin');
  expect(await screen.findByText(/Equipment hire uses native rates/)).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Suggested posting accounts' })).not.toBeInTheDocument();
  expect(catalogueMock).not.toHaveBeenCalled();
});
