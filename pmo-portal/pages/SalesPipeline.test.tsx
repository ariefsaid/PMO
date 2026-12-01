import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, within, waitFor, act } from '@testing-library/react';
// Harness: the board now mounts DraggableSalesBoard (useQueryClient), so the page renders under a QueryClientProvider (#1637).
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import React from 'react';
import SalesPipeline from './SalesPipeline';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/ui';
import { findPageAnnouncement } from '@/src/components/ui/__tests__/announcementTestQueries';
import { formatCurrency, formatTileMoney } from '@/src/lib/format';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '@/public/locales/en/common.json';
import id from '@/public/locales/id/common.json';
import enSales from '@/public/locales/en/sales.json';
import idSales from '@/public/locales/id/sales.json';

const viewport = vi.hoisted(() => ({ isDesktop: true }));
vi.mock('@/src/components/ui/useIsDesktop', () => ({ useIsDesktop: () => viewport.isDesktop }));

// Oracle stages from spec §3.8 — Won/Lost are NOT in the funnel band.
const seedStages = [
  { status: 'Leads', count: 0, total_value: 0, win_probability: 0.1, weighted_value: 0 },
  { status: 'PQ Submitted', count: 1, total_value: 800000, win_probability: 0.25, weighted_value: 200000 },
  { status: 'Quotation Submitted', count: 0, total_value: 0, win_probability: 0.4, weighted_value: 0 },
  { status: 'Tender Submitted', count: 1, total_value: 1200000, win_probability: 0.5, weighted_value: 600000 },
  { status: 'Negotiation', count: 0, total_value: 0, win_probability: 0.75, weighted_value: 0 },
];
const seedProjects = [
  { id: 'p2', name: 'Northwind ERP Rollout', short_name: null as string | null, client_name: 'Northwind', pmo_project_number: 'PMO-26-7712', code: 'CLIENT-82', status: 'Tender Submitted', contract_value: 1200000, currency: 'USD', go_probability: 0.5, get_probability: 0.25, win_probability: 0.125 },
  { id: 'p10', name: 'Regional Services', short_name: null as string | null, client_name: null, status: 'PQ Submitted', contract_value: 800000, currency: 'USD', win_probability: 0.25 },
  // #530 / FR-L10N-020: mixed-currency pair for the table regression — each row shows its OWN
  // currency, not the USD org default (a single-currency fixture set could hide a hardcoded literal).
  { id: 'idr1', name: 'IDR Deal', short_name: null as string | null, client_name: 'Garuda', status: 'Tender Submitted', contract_value: 1234, currency: 'IDR', win_probability: 0.5 },
  { id: 'usd1', name: 'USD Deal', short_name: null as string | null, client_name: 'Acme Corp', status: 'Tender Submitted', contract_value: 9000, currency: 'USD', win_probability: 0.5 },
];

const pipelineState: {
  data: { stages: typeof seedStages; projects: typeof seedProjects } | undefined;
  isPending: boolean;
  isError: boolean;
  refetch: ReturnType<typeof vi.fn>;
} = { data: { stages: seedStages, projects: seedProjects }, isPending: false, isError: false, refetch: vi.fn() };

const lostState: { data: Array<Record<string, unknown>>; isPending: boolean; isError: boolean } = {
  data: [],
  isPending: false,
  isError: false,
};
const wonState: { data: Array<Record<string, unknown>>; isPending: boolean; isError: boolean } = {
  data: [],
  isPending: false,
  isError: false,
};
// FR-L10N-020: this component reads useOrgCurrency for its ACROSS-record aggregates. Pinned here
// rather than left to a real query. ⚑ At LINE-START on purpose — inserted inside a neighbouring
// vi.mock call it parses as a syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useDashboard', () => ({
  useSalesPipeline: () => pipelineState,
  useLostDeals: () => lostState,
  useWonDeals: () => wonState,
  useDashboard: () => ({ data: undefined, isPending: false, isError: false }),
  useWinRate: () => ({ data: undefined, isPending: false, isError: false }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Executive' }),
}));
// B-3: SalesPipeline now renders a "+ New opportunity" CTA backed by useProjectMutations.
// Stub to avoid the QueryClientProvider requirement (this file tests board rendering, not mutations).
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectMutations: () => ({ create: { mutateAsync: vi.fn(), isPending: false } }),
  useClientCompanies: () => ({ data: [] }),
  useProjectManagers: () => ({ data: [] }),
}));
// list-working-set-return (#682): the page writes URL changes through the real router navigate
// (one replace per event), so tests read the REAL location to assert the URL and the record-open
// return-context `location.state` instead of mocking navigation away.
const LocationProbe: React.FC = () => {
  const location = useLocation();
  return (
    <div
      data-testid="location-probe"
      data-pathname={location.pathname}
      data-search={location.search}
      data-state={JSON.stringify(location.state ?? null)}
    />
  );
};

// The pipeline-board journeys are a manager viewing/forecasting the pipeline; render under a
// PM real role so the A-4 Sales view-gate (Admin·Exec·PM·Finance) shows the board.
// ToastProvider is required because the B-3 CTA uses useToast() on deal creation.
// list-working-set-return (#682): the list-return seam captures context only from the list's own
// canonical index path (`/sales`), so the default entry must be `/sales`, not `/`.
const renderPage = (initialPath = '/sales') =>
  render(
    <ImpersonationProvider realRole="Project Manager">
      <MemoryRouter initialEntries={[initialPath]}>
        <LocationProbe />
        <ToastProvider>
          <SalesPipeline />
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>,
  );

beforeEach(() => {
  viewport.isDesktop = true;
  sessionStorage.clear();
  pipelineState.data = { stages: seedStages, projects: seedProjects };
  pipelineState.isPending = false;
  pipelineState.isError = false;
  lostState.data = [];
  lostState.isPending = false;
  lostState.isError = false;
  wonState.data = [];
  wonState.isPending = false;
  wonState.isError = false;
});

async function chooseScope(scope: 'Won' | 'Lost') {
  const select = screen.queryByRole('combobox', { name: /Project scope|Cakupan proyek/i });
  if (select) await userEvent.selectOptions(select, scope);
  else await userEvent.click(screen.getByRole('tab', { name: scope === 'Won' ? /^Won$|^Menang$/i : /^Lost$|^Kalah$/i }));
}

describe('SalesPipeline header + funnel (AC-SP-202)', () => {
  it('withholds an unknown open value and explains the missing figure', () => {
    pipelineState.data = { stages: seedStages.map((s) => ({ ...s, total_value: null })), projects: seedProjects.filter((p) => p.currency === 'USD') } as never;
    renderPage();
    expect(screen.queryByTestId('pipeline-open-value-figure')).not.toBeInTheDocument();
    expect(screen.getByTestId('figures-hidden')).toHaveTextContent('Not available');
  });
  it('renders on the shared ListPage shell and keeps weighted-forecast help in the page help popover', async () => {
    renderPage();
    expect(screen.getByTestId('list-page-header')).toBeInTheDocument();
    expect(screen.getByTestId('list-page-toolbar')).toBeInTheDocument();
    // the funnel summary band rides in the shell banner, above the toolbar
    expect(screen.getByLabelText('Pipeline summary')).toBeInTheDocument();
    expect(screen.queryByText('Value × chance of winning')).not.toBeInTheDocument();
    const help = screen.getByRole('button', { name: 'About Sales Pipeline' });
    expect(screen.getAllByRole('button', { name: 'About Sales Pipeline' })).toHaveLength(1);
    await userEvent.click(help);
    expect(screen.getByText('Value × chance of winning')).toBeInTheDocument();
    // the view-switcher is right-aligned (Board / Table)
    expect(screen.getByTestId('list-page-view')).toBeInTheDocument();
  });

  // Wave A W6: the board toolbar's left slot holds the chance caption; with no classification the slot
  // carries only that caption (no empty classification control).
  it('keeps search and actions without an empty filter group when no deal has classifications', () => {
    renderPage('/sales?view=kanban');

    const toolbar = screen.getByTestId('list-page-toolbar');
    const filterGroup = within(toolbar).getByTestId('list-page-filter-group');
    expect(filterGroup.children).toHaveLength(1);
    expect(filterGroup.firstElementChild?.tagName).toBe('P');
    expect(filterGroup.textContent).not.toBe('');
    expect(within(toolbar).getByRole('searchbox', { name: 'Search projects' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('tablist', { name: 'Pipeline view' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Export' })).toBeInTheDocument();
  });

  it('AC-SP-202 / C3: renders the page title "Pipeline", the live Export action, and the live "New project" CTA for PM', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Sales Pipeline' })).toBeInTheDocument();
    // C3: the old disabled "New deal" stub is gone; the live "New project" CTA replaced it.
    expect(screen.queryByRole('button', { name: /New deal/i })).toBeNull();
    // PM can create → the live "New project" button is present.
    expect(screen.getByRole('button', { name: /New project/i })).toBeInTheDocument();
    // the live Export outline button is kept.
    expect(screen.getByRole('button', { name: /Export/i })).toBeInTheDocument();
  });

  it('AC-002 #1325: open pipeline cards and table search by both identities while disclosing the contractual title', async () => {
    const contractualName = 'Contractual Regional Development Agreement';
    const shortName = 'North Terminal';
    pipelineState.data = {
      stages: seedStages,
      projects: [{ ...seedProjects[0], name: contractualName, short_name: shortName }],
    };
    renderPage();

    const boardTitle = screen.getByText(shortName).closest('[title]');
    expect(boardTitle).toHaveAttribute('title', contractualName);
    const search = screen.getByRole('searchbox', { name: /search projects/i });
    fireEvent.change(search, { target: { value: contractualName } });
    expect(screen.getByText(shortName)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    expect(screen.getByText(shortName)).toBeInTheDocument();
    fireEvent.change(search, { target: { value: shortName } });
    expect(screen.getByText(shortName)).toBeInTheDocument();
    expect(screen.queryByText('Regional Services')).not.toBeInTheDocument();
  });

  it('AC-CODE-003: searches pipeline deals by PMO Project Number and Client Project Code', async () => {
    const user = userEvent.setup();
    renderPage();
    const search = screen.getByRole('searchbox', { name: /search projects/i });
    await user.type(search, 'PMO-26-7712');
    await waitFor(() => expect(screen.getByText('Northwind ERP Rollout')).toBeInTheDocument());
    expect(screen.queryByText('Regional Services')).not.toBeInTheDocument();
    await user.clear(search);
    await user.type(search, 'CLIENT-82');
    await waitFor(() => expect(screen.getByText('Northwind ERP Rollout')).toBeInTheDocument());
    expect(screen.queryByText('Regional Services')).not.toBeInTheDocument();
  });

  it('AC-SP-202: funnel band shows the five open stages, not Won/Lost', () => {
    renderPage();
    const funnel = screen.getByLabelText('Pipeline summary');
    const f = within(funnel);
    expect(f.getByText('Leads')).toBeInTheDocument();
    expect(f.getByText('Negotiation')).toBeInTheDocument();
    expect(f.queryByText(/Won/)).toBeNull();
  });

  it('AC-1117: the weighted total test id is preserved and sums only the open stages', () => {
    // Single-currency open pipeline (the shared fixture's IDR deal would make it a mixed one).
    pipelineState.data = { stages: seedStages, projects: seedProjects.filter((p) => p.currency === 'USD' && p.id !== 'usd1') };
    renderPage();
    // 200000 + 600000 = 800000
    expect(screen.getByTestId('pipeline-weighted-total')).toHaveTextContent(formatTileMoney(800000, 'USD')!);
  });
});

describe('SalesPipeline phone stage list (AC-S24-001)', () => {
  it('AC-1441: a phone user can switch to Won bids and open the project', async () => {
    const user = userEvent.setup();
    wonState.data = [
      { id: 'won-phone-1', name: 'Won phone project', short_name: null, client_name: 'Acme', status: 'Close Out', contract_value: 400000, currency: 'USD', win_probability: 1 },
    ];
    viewport.isDesktop = false;
    renderPage();

    await chooseScope('Won');
    await waitFor(() => {
      expect(new URLSearchParams(screen.getByTestId('location-probe').getAttribute('data-search') ?? '').get('scope')).toBe('Won');
      expect(within(screen.getByTestId('sales-phone-stage-list')).getByText('Won phone project')).toBeInTheDocument();
    });
    expect(screen.queryByRole('combobox', { name: 'Pipeline stage' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Won phone project/i }));
    await waitFor(() => expect(screen.getByTestId('location-probe')).toHaveAttribute('data-pathname', '/projects/won-phone-1'));
  });

  it('keeps the URL working set, selected stage, compact rows, and Lost scope aligned', async () => {
    const user = userEvent.setup();
    lostState.data = [
      { id: 'lost-phone-1', name: 'Lost Deal Delta', client_name: 'Initech', status: 'Loss Tender', contract_value: 700000, currency: 'USD', win_probability: 0 },
      { id: 'declined-phone-1', name: 'Declined Deal Echo', client_name: 'Echo', status: 'Declined', contract_value: 300000, currency: 'USD', win_probability: 0 },
    ];
    viewport.isDesktop = false;
    renderPage('/sales?view=table&scope=Open&status=Tender%20Submitted');

    const phoneList = screen.getByTestId('sales-phone-stage-list');
    const selection = screen.getByRole('combobox', { name: 'Pipeline stage' });
    expect(selection).toHaveTextContent('Tender submitted');
    expect(within(phoneList).getByText('Northwind ERP Rollout')).toBeInTheDocument();
    expect(within(phoneList).queryByText('Regional Services')).toBeNull();
    expect(screen.getAllByRole('combobox', { name: 'Pipeline stage' })).toHaveLength(1);

    await user.click(selection);
    await user.click(await screen.findByRole('option', { name: /PQ submitted/i }));
    await waitFor(() => {
      const location = screen.getByTestId('location-probe');
      expect(new URLSearchParams(location.getAttribute('data-search') ?? '').get('status')).toBe('PQ Submitted');
      expect(within(screen.getByTestId('sales-phone-stage-list')).getByText('Regional Services')).toBeInTheDocument();
    });
    expect(within(screen.getByTestId('sales-phone-stage-list')).queryByText('Northwind ERP Rollout')).toBeNull();

    await chooseScope('Lost');
    await waitFor(() => {
      const params = new URLSearchParams(screen.getByTestId('location-probe').getAttribute('data-search') ?? '');
      expect(params.get('scope')).toBe('Lost');
      expect(params.get('status')).toBeNull();
      expect(screen.getByText('Lost Deal Delta')).toBeInTheDocument();
    });
    expect(screen.getByText('Declined Deal Echo')).toBeInTheDocument();
    expect(screen.queryByText('Regional Services')).toBeNull();
  });
});

// AC-S24-004 (moved down from the browser): the same synthetic pipeline in both locales. Light/dark
// only changed paint, so it adds no behaviour to prove here.
describe.each(['en', 'id'] as const)('SalesPipeline AC-S24-004 synthetic pipeline in %s', (locale) => {
  const word = locale === 'id'
    ? { stage: 'Tahap pipeline', search: 'Cari proyek', empty: 'Tidak ada proyek pada tahap ini', clear: 'Hapus filter', lost: /Kalah/, summary: /Ringkasan pipeline/i, caption: 'Nilai tidak termasuk PPN · % = peluang menang', chance: /Peluang untuk menang 10%; % Go 10%, % Get 100%/ }
    : { stage: 'Pipeline stage', search: 'Search projects', empty: 'No projects in this stage', clear: 'Clear filters', lost: /Lost/, summary: /Pipeline summary/i, caption: 'Amounts excl. PPN · % = chance to win', chance: /Chance to win 10%; % Go 10%, % Get 100%/ };
  const stages = [
    { status: 'Leads', count: 1, total_value: 1_250_000_000_000, win_probability: 0.1, weighted_value: 125_000_000_000 },
    { status: 'PQ Submitted', count: 1, total_value: 800_000, win_probability: 0.25, weighted_value: 200_000 },
    { status: 'Quotation Submitted', count: 1, total_value: 560_000, win_probability: 0.4, weighted_value: 224_000 },
    { status: 'Tender Submitted', count: 1, total_value: 0, win_probability: 0.5, weighted_value: 0 },
    { status: 'Negotiation', count: 1, total_value: 3_400_000, win_probability: 0.75, weighted_value: 2_550_000 },
  ];
  const open = [
    { id: 'syn-1', name: 'Integrated maintenance planning for regional facilities and remote teams', short_name: null, client_name: 'PT Garuda Regional Infrastructure Services', status: 'Leads', contract_value: 1_250_000_000_000, currency: 'IDR', tax_treatment: 'exclusive', win_probability: 0.1 },
    { id: 'syn-2', name: 'Regional Services Upgrade', short_name: null, client_name: 'Northwind Services', status: 'PQ Submitted', contract_value: 800_000, currency: 'USD', tax_treatment: 'exclusive', win_probability: 0.25 },
    { id: 'syn-3', name: 'Quotation for Fleet Support', short_name: null, client_name: 'Meridian Transport', status: 'Quotation Submitted', contract_value: 560_000, currency: 'USD', tax_treatment: 'exclusive', win_probability: 0.4 },
    { id: 'syn-4', name: 'Tender for Service Coverage', short_name: null, client_name: 'Atlas Contracting', status: 'Tender Submitted', contract_value: 0, currency: 'IDR', tax_treatment: 'exclusive', win_probability: 0.5 },
    { id: 'syn-5', name: 'Negotiation for Network Maintenance', short_name: null, client_name: 'Horizon Network Group', status: 'Negotiation', contract_value: 3_400_000, currency: 'USD', tax_treatment: 'exclusive', win_probability: 0.75 },
  ];

  const renderLocalized = async (initialPath: string) => {
    const i18n = i18next.createInstance();
    await i18n.init({ lng: locale, fallbackLng: 'en', defaultNS: 'common', ns: ['common', 'sales'], resources: { en: { common: en, sales: enSales }, id: { common: id, sales: idSales } } });
    return render(
      <I18nextProvider i18n={i18n}>
        <ImpersonationProvider realRole="Admin">
          <MemoryRouter initialEntries={[initialPath]}>
            <LocationProbe />
            <ToastProvider>
              <SalesPipeline />
            </ToastProvider>
          </MemoryRouter>
        </ImpersonationProvider>
      </I18nextProvider>,
    );
  };
  const search = () => screen.getByTestId('location-probe').getAttribute('data-search');

  it(`AC-S24-004: phone stage, search, and Lost recovery in ${locale}`, async () => {
    const user = userEvent.setup();
    pipelineState.data = { stages, projects: open } as never;
    lostState.data = [
      { id: 'syn-6', name: 'Synthetic Lost Coverage Contract', client_name: 'Example Lost Customer', status: 'Loss Tender', contract_value: 1_600_000, currency: 'USD', win_probability: 0 },
      { id: 'syn-7', name: 'Synthetic Declined Service Bid', client_name: 'Example Declined Customer', status: 'Declined', contract_value: 0, currency: 'IDR', win_probability: 0 },
    ];
    viewport.isDesktop = false;
    await renderLocalized('/sales?view=table&scope=Open');

    const selector = screen.getByRole('combobox', { name: word.stage });
    expect(screen.getAllByRole('combobox', { name: word.stage })).toHaveLength(1);
    const list = () => screen.getByTestId('sales-phone-stage-list');
    expect(within(list()).getAllByRole('listitem')).toHaveLength(open.length);

    await user.click(selector);
    await user.click(await screen.findByRole('option', { name: /Negotiation|Negosiasi/i }));
    await waitFor(() => expect(search()).toMatch(/[?&]status=Negotiation/));
    expect(within(list()).getAllByRole('listitem')).toHaveLength(1);
    expect(within(list()).getByText('Negotiation for Network Maintenance')).toBeInTheDocument();
    expect(within(list()).queryByText(open[0].name)).toBeNull();

    await user.type(screen.getByRole('searchbox', { name: word.search }), 'no synthetic match');
    expect(await screen.findByText(word.empty)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: word.clear }));
    await waitFor(() => expect(search()).toBe(''));
    expect(within(list()).getAllByRole('listitem')).toHaveLength(open.length + lostState.data.length);

    await chooseScope('Lost');
    await waitFor(() => expect(search()).toMatch(/[?&]scope=Lost/));
    expect(search()).toMatch(/[?&]view=table/);
    expect(await screen.findByText('Synthetic Lost Coverage Contract')).toBeInTheDocument();
    expect(screen.getByText('Synthetic Declined Service Bid')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: word.stage })).toBeNull();
  });

  it(`AC-S24-004: desktop funnel and board in ${locale}`, async () => {
    pipelineState.data = { stages, projects: open } as never;
    viewport.isDesktop = true;
    await renderLocalized('/sales?view=kanban');

    expect(screen.getByRole('region', { name: word.summary })).toBeVisible();
    expect(screen.getByTestId('stage-Leads')).toBeInTheDocument();
    expect(screen.getByTestId('stage-Tender Submitted')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: word.stage })).toBeNull();
    expect(within(screen.getByTestId('list-page-toolbar')).getByText(word.caption)).toBeInTheDocument();
    expect(screen.getByLabelText(word.chance)).toBeInTheDocument();
  });
});

describe('SalesPipeline states (AC-SP-203)', () => {
  it('AC-SP-203: loading renders the skeleton ListState (no spinner), aria-busy', () => {
    pipelineState.isPending = true; pipelineState.data = undefined;
    renderPage();
    // funnel band + body both skeleton (no spinner) — every loader is aria-busy.
    const loaders = screen.getAllByTestId('liststate-loading');
    expect(loaders.length).toBeGreaterThan(0);
    loaders.forEach((l) => expect(l).toHaveAttribute('aria-busy', 'true'));
  });

  it('AC-SP-203: error renders an alert + Retry that calls refetch', async () => {
    pipelineState.isError = true; pipelineState.data = undefined;
    renderPage();
    expect(await findPageAnnouncement('alert', /Couldn't load the sales pipeline/i)).toHaveTextContent(/Couldn't load the sales pipeline/i);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(pipelineState.refetch).toHaveBeenCalled();
  });

  it('AC-SP-203 / C3: empty renders the teaching empty state with NO dead CTA', () => {
    pipelineState.data = { stages: [], projects: [] };
    renderPage();
    expect(screen.getByText(/No projects yet/i)).toBeInTheDocument();
    // C3: the empty state teaches via its sub copy — no disabled "New deal" CTA.
    expect(screen.queryByRole('button', { name: /New deal/i })).toBeNull();
  });
});

describe('SalesPipeline view toggle (AC-SP-206) + kanban default (AC-SP-204)', () => {
  it('AC-1441: the Won terminal card is sourced and opens its canonical project route', async () => {
    wonState.data = [
      { id: 'won-route-1', name: 'Won project', short_name: null, client_name: 'Acme', status: 'Ongoing Project', contract_value: 400000, currency: 'USD', win_probability: 1 },
    ];
    renderPage();

    const wonColumn = screen.getByTestId('stage-Won');
    const card = within(wonColumn).getByText('Won project').closest('[role="button"]');
    expect(card).not.toBeNull();
    expect(within(wonColumn).getByText(formatCurrency(400_000, 'USD'))).toBeVisible();
    await userEvent.click(card!);
    await userEvent.click(await screen.findByRole('link', { name: 'Open full page' }));
    await waitFor(() => expect(screen.getByTestId('location-probe')).toHaveAttribute('data-pathname', '/projects/won-route-1'));
  });

  it('AC-SP-204: defaults to the Kanban view with the Tender stage column and its card count', () => {
    renderPage();
    const tender = screen.getByTestId('stage-Tender Submitted');
    expect(within(tender).getByText('Northwind ERP Rollout')).toBeInTheDocument();
    expect(within(tender).getByText('3')).toBeInTheDocument();
  });

  it('AC-1441: selecting Won in the table clears an incompatible open-stage filter', async () => {
    wonState.data = [
      { id: 'won-filter-1', name: 'Won filter project', short_name: null, client_name: 'Acme', status: 'Ongoing Project', contract_value: 400000, currency: 'USD', win_probability: 1 },
    ];
    renderPage('/sales?view=table&status=Leads');

    await chooseScope('Won');
    await waitFor(() => {
      const params = new URLSearchParams(screen.getByTestId('location-probe').getAttribute('data-search') ?? '');
      expect(params.get('scope')).toBe('Won');
      expect(params.get('status')).toBeNull();
      expect(screen.getByText('Won filter project')).toBeInTheDocument();
    });
  });

  it('AC-SP-206: the view toggle is a tablist with Board selected by default', () => {
    renderPage();
    const toggle = screen.getByRole('tablist', { name: /Pipeline view/i });
    const boardTab = within(toggle).getByRole('tab', { name: /^Board$/i });
    expect(boardTab).toHaveAttribute('aria-selected', 'true');
  });

  it('AC-SP-206 / AC-SP-205: switching to Table renders the DataTable with the deal rows', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /Table/i }));
    // table view: opportunity rows present
    expect(screen.getByText('Northwind ERP Rollout')).toBeInTheDocument();
    // win% progressbar with aria-label
    expect(screen.getAllByRole('progressbar').length).toBeGreaterThan(0);
  });

  it('I3: the data-less "Decision" column of em-dashes is omitted from the table', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /Table/i }));
    expect(screen.queryByRole('columnheader', { name: /Decision/i })).toBeNull();
  });

  it('#530 / AC-L10N-020: table rows render each deal in its own currency, not the USD org default', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    // The IDR row renders its own code-style NBSP currency (U+00A0) and NO dollar sign. Assert on
    // RAW node text for the NBSP — the default normalizer collapses it to a space, which a
    // plain-space hardcode could otherwise satisfy.
    const idrRow = screen.getByText('IDR Deal').closest('tr')!;
    const idr = within(idrRow as HTMLElement);
    // SOME element inside the row carries the raw NBSP currency. Presence check (cell + ancestors).
    expect(
      idr.getAllByText((_, node) => node?.textContent?.includes('IDR\u00A01,234') ?? false)
        .length,
    ).toBeGreaterThan(0);
    expect(idr.queryByText(/\$/)).toBeNull();
    // The USD row (same table, same stage column) renders its own dollar value and no IDR.
    const usdRow = screen.getByText('USD Deal').closest('tr')!;
    const usd = within(usdRow as HTMLElement);
    expect(usd.getByText('$9,000')).toBeInTheDocument();
    expect(usd.queryByText(/IDR/)).toBeNull();
  });

  it('AC-SP-206: the chosen view persists to sessionStorage', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /Table/i }));
    expect(sessionStorage.getItem('pmo.workspace.views')).toContain('table');
  });
});

describe('SalesPipeline All scope and result count', () => {
  it('defaults to All, searches across open, won, and lost projects, and keeps Won scoped', async () => {
    const user = userEvent.setup();
    pipelineState.data = {
      stages: seedStages,
      projects: [{ ...seedProjects[0], id: 'open-1', name: 'Open project' }],
    };
    wonState.data = [
      { id: 'won-1', name: 'Won project', short_name: null, client_name: 'Acme', status: 'Ongoing Project', contract_value: 400000, currency: 'USD', win_probability: 1 },
    ];
    lostState.data = [
      { id: 'lost-1', name: 'Lost project', client_name: 'Initech', status: 'Loss Tender', contract_value: 300000, currency: 'USD', win_probability: 0 },
    ];
    renderPage('/sales?view=table');

    expect(screen.getByRole('tab', { name: /^All$/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Open project')).toBeInTheDocument();
    expect(screen.getByText('Won project')).toBeInTheDocument();
    expect(screen.getByText('Lost project')).toBeInTheDocument();
    expect(screen.getByText('3 projects')).toBeInTheDocument();

    const search = screen.getByRole('searchbox', { name: /search projects/i });
    await user.type(search, 'Won project');
    expect(screen.getByText('Showing 1 of 3 projects')).toBeInTheDocument();
    expect(screen.queryByText('Open project')).not.toBeInTheDocument();
    expect(screen.queryByText('Lost project')).not.toBeInTheDocument();

    await user.clear(search);
    await chooseScope('Won');
    expect(screen.getByText('Won project')).toBeInTheDocument();
    expect(screen.queryByText('Open project')).not.toBeInTheDocument();
    expect(screen.queryByText('Lost project')).not.toBeInTheDocument();
    expect(screen.getByText('1 project')).toBeInTheDocument();
  });
});

describe('SalesPipeline drill-down (Model B canonical route)', () => {
  // Model B (ADR-0020): the deal's canonical detail route is /projects/:id (was /sales/:id).
  // Director ruling (2026-09-29): the destination stays canonical `/projects/p2` while the
  // record-open now additionally carries validated Sales list-return context.
  it('AC-IXD-PROJ-001 / AC-LRC-004: clicking a card navigates to the canonical /projects/:id detail route, carrying Sales return context', async () => {
    renderPage();
    fireEvent.click(screen.getByText('Northwind ERP Rollout').closest('[role="button"]')!);
    await userEvent.click(await screen.findByRole('link', { name: 'Open full page' }));
    const probe = screen.getByTestId('location-probe');
    await waitFor(() => expect(probe.dataset.pathname).toBe('/projects/p2'));
    const state = JSON.parse(probe.dataset.state ?? 'null') as Record<string, unknown>;
    expect(state.pmoListReturn).toMatchObject({ list: 'sales' });
  });

  it('AC-IXD-PROJ-001 / AC-LRC-004: a table row click navigates to the canonical /projects/:id detail route, carrying Sales return context', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /Table/i }));
    fireEvent.click(screen.getByText('Northwind ERP Rollout').closest('tr')!);
    await userEvent.click(await screen.findByRole('link', { name: 'Open full page' }));
    const probe = screen.getByTestId('location-probe');
    await waitFor(() => expect(probe.dataset.pathname).toBe('/projects/p2'));
    const state = JSON.parse(probe.dataset.state ?? 'null') as Record<string, unknown>;
    expect(state.pmoListReturn).toMatchObject({ list: 'sales' });
  });
});

// list-working-set-return (#682): AC-LRC-001/002 for Sales — `scope`/`status`/`q`/`view` are
// URL-owned. The owning pure-codec proof lives in src/lib/listWorkingSet.test.ts; here we prove
// the component renders the URL-backed working set and writes ONE replace per event.
describe('SalesPipeline list working set — AC-LRC-001/002', () => {
  it('AC-LRC-001: renders the URL-backed working set (scope + search + view) and refresh/copy reproduces it', () => {
    lostState.data = [
      { id: 'pl', name: 'Coastal Depot Bid', client_name: 'Coastal', status: 'Loss Tender', contract_value: 950000, currency: 'USD', win_probability: 0 },
    ];
    renderPage('/sales?scope=Lost&q=Coastal&view=table');
    // The URL-driven scope segment is selected.
    expect(screen.getByRole('tab', { name: /^Lost$/i })).toHaveAttribute('aria-selected', 'true');
    // The URL-driven search is present in the search box.
    expect(screen.getByLabelText(/Search projects/i)).toHaveValue('Coastal');
    // The URL-driven view renders the table.
    expect(screen.getAllByRole('row').length).toBeGreaterThan(0);
  });

  it('AC-LRC-001: a control change writes ONE replace of the list URL (no history entry per click)', async () => {
    renderPage('/sales?view=table');
    await chooseScope('Lost');
    const toggle = screen.getByRole('tablist', { name: /Project scope/i });
    expect(within(toggle).getByRole('tab', { name: /^Lost$/i })).toHaveAttribute('aria-selected', 'true');
    // View change persists AND writes the URL in one event (board renders). Scope is meaningful
    // only for the table view (#682 Director ruling, 2026-09-29 — see the dedicated describe
    // block below), so it resets to Open on this same switch rather than surviving untouched.
    await userEvent.click(screen.getByRole('tab', { name: /^Board$/i }));
    expect(screen.getByTestId('stage-Tender Submitted')).toBeInTheDocument();
  });
});

// #682 Director ruling (2026-09-29): the Board is the open pipeline by stage and has no scope.
// Switching Table → Board drops any table scope; a direct/copied board URL with a stale scope
// parses to the All default. Switching back to Table then shows All, never the old scope.
describe('SalesPipeline Board has no scope (#682 Director ruling)', () => {
  it('switching Table (Lost) → Board drops scope from the URL; switching back to Table shows All', async () => {
    lostState.data = [
      { id: 'pl', name: 'Coastal Depot Bid', client_name: 'Coastal', status: 'Loss Tender', contract_value: 950000, currency: 'USD', win_probability: 0 },
    ];
    renderPage('/sales?view=table&scope=Lost');
    expect(screen.getByRole('tab', { name: /^Lost$/i })).toHaveAttribute('aria-selected', 'true');

    await userEvent.click(screen.getByRole('tab', { name: /^Board$/i }));
    // The board renders (no scope segmented control at all — it is table-only).
    expect(screen.getByTestId('stage-Tender Submitted')).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: /Project scope/i })).not.toBeInTheDocument();
    // The URL no longer carries the inert scope.
    const probe = screen.getByTestId('location-probe');
    expect(probe.dataset.search).not.toContain('scope=Lost');
    expect(new URLSearchParams(probe.dataset.search).get('scope')).toBeNull();

    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    expect(screen.getByRole('tab', { name: /^All$/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Coastal Depot Bid')).toBeInTheDocument();
  });

  it('a direct/copied `?view=kanban&scope=Lost` URL parses to All scope (Board renders; Table then shows All)', async () => {
    lostState.data = [
      { id: 'pl', name: 'Coastal Depot Bid', client_name: 'Coastal', status: 'Loss Tender', contract_value: 950000, currency: 'USD', win_probability: 0 },
    ];
    renderPage('/sales?view=kanban&scope=Lost');
    expect(screen.getByRole('tab', { name: /^Board$/i })).toHaveAttribute('aria-selected', 'true');
    // The lost deal still appears on the board (its own terminal Lost column) — the stale scope
    // never hid it, because the board never applied it in the first place.
    expect(screen.getByText('Coastal Depot Bid')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    expect(screen.getByRole('tab', { name: /^All$/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Northwind ERP Rollout')).toBeInTheDocument();
    expect(screen.getByText('Coastal Depot Bid')).toBeInTheDocument();
  });
});

describe('SalesPipeline — Lost deals in the Pipeline (AC-IXD-PROJ-007)', () => {
  it('AC-IXD-PROJ-007: a lost deal appears in the terminal "Lost" kanban column', () => {
    lostState.data = [
      { id: 'pl', name: 'Coastal Depot Bid', client_name: 'Coastal', status: 'Loss Tender', contract_value: 950000, currency: 'USD', win_probability: 0 },
    ];
    renderPage();
    const lostColumn = screen.getByTestId('stage-Lost');
    expect(within(lostColumn).getByText('Coastal Depot Bid')).toBeInTheDocument();
  });

  it('AC-IXD-PROJ-007: the "Lost" table filter scopes the table to lost deals', async () => {
    lostState.data = [
      { id: 'pl', name: 'Coastal Depot Bid', client_name: 'Coastal', status: 'Loss Tender', contract_value: 950000, currency: 'USD', win_probability: 0 },
    ];
    renderPage('/sales?view=table&scope=Open');
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    // Explicit Open scope: the open deal shows, the lost deal does not.
    expect(screen.getByText('Northwind ERP Rollout')).toBeInTheDocument();
    expect(screen.queryByText('Coastal Depot Bid')).toBeNull();
    // switch to the Lost scope: the lost deal shows, the open deal does not
    await chooseScope('Lost');
    expect(screen.getByText('Coastal Depot Bid')).toBeInTheDocument();
    expect(screen.queryByText('Northwind ERP Rollout')).toBeNull();
  });
});

// list-working-set-return (#683): a filtered table zero-match offers a Clear filters action
// (scope/stage/search all reset); the genuine empty-collection state above carries none.
// Supporting case; AC-LRC-012's owning proof is pages/__tests__/listWorkingSet.emptyStates.test.tsx.
describe('SalesPipeline table zero-match', () => {
  it('a Lost-scope search with no matches says so (not "No lost projects") and Clear filters restores the rows and the scope', async () => {
    lostState.data = [
      { id: 'pl', name: 'Coastal Depot Bid', client_name: 'Coastal', status: 'Loss Tender', contract_value: 950000, currency: 'USD', win_probability: 0 },
    ];
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    await chooseScope('Lost');
    expect(screen.getByText('Coastal Depot Bid')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Search projects/i), 'no-such-deal');
    // Lost projects DO exist — the search excluded them, so the scope-empty copy would be false.
    expect(await screen.findByText(/No projects match your search/i)).toBeInTheDocument();
    expect(screen.queryByText(/No lost projects/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Clear filters/i }));
    expect(screen.getByText('Northwind ERP Rollout')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^All$/i })).toHaveAttribute('aria-selected', 'true');
  });
});

// #697: in Board view a funnel stage selection used to mark the stage pressed and change nothing
// else (the stage filter only narrows the Table). The selection now takes the board to that stage's
// column (the same jump the mobile stage tabs make) and marks the column.
describe('SalesPipeline Board stage selection (#697)', () => {
  const scrollToSpy = vi.fn();
  beforeEach(() => {
    scrollToSpy.mockClear();
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      writable: true,
      value: scrollToSpy,
    });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  const funnelStage = (name: RegExp) =>
    within(screen.getByLabelText('Pipeline summary')).getByRole('button', { name });

  it('#697: selecting a stage in Board view brings that stage column into view and marks it', async () => {
    renderPage('/sales?view=kanban');
    const stageNav = screen.getByRole('navigation', { name: /Pipeline stage navigation/i });
    expect(within(stageNav).getByRole('button', { name: 'Leads' })).toHaveAttribute('aria-current', 'true');
    expect(scrollToSpy).not.toHaveBeenCalled();

    await userEvent.click(funnelStage(/^Tender/));

    // The board jumped: the programmatic scroll ran on the board's scroller and the indicator
    // moved to the selected stage's column.
    await waitFor(() => expect(scrollToSpy).toHaveBeenCalledTimes(1));
    expect(within(stageNav).getByRole('button', { name: 'Tender submitted' })).toHaveAttribute('aria-current', 'true');
    expect(within(stageNav).getByRole('button', { name: 'Leads' })).not.toHaveAttribute('aria-current');
    // The selected column carries a visible mark; the others do not.
    expect(screen.getByTestId('stage-Tender Submitted').querySelector('[data-selected="true"]')).not.toBeNull();
    expect(screen.getByTestId('stage-Leads').querySelector('[data-selected="true"]')).toBeNull();
    // Not colour-only: the selected column is announced (aria-current).
    const selectedColumn = screen.getByTestId('stage-Tender Submitted').querySelector('[data-selected="true"]');
    expect(selectedColumn).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('stage-Leads').querySelector('[aria-current="true"]')).toBeNull();
  });

  it('#697: selecting a different stage moves again; deselecting clears the mark', async () => {
    renderPage('/sales?view=kanban');
    await userEvent.click(funnelStage(/^Tender/));
    await userEvent.click(funnelStage(/^Negotiation/));
    const stageNav = screen.getByRole('navigation', { name: /Pipeline stage navigation/i });
    await waitFor(() =>
      expect(within(stageNav).getByRole('button', { name: 'Negotiation' })).toHaveAttribute('aria-current', 'true'),
    );
    expect(scrollToSpy).toHaveBeenCalledTimes(2);

    await userEvent.click(funnelStage(/^Negotiation/)); // toggle off
    expect(document.querySelector('[data-selected="true"]')).toBeNull();
  });

  it('#697: a board opened with ?status= already selected lands on that stage column', async () => {
    renderPage('/sales?view=kanban&status=Tender%20Submitted');
    await waitFor(() => expect(scrollToSpy).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('stage-Tender Submitted').querySelector('[data-selected="true"]')).not.toBeNull();
  });

  it('#697: a scroller without scrollTo (old webview) still opens on the selected stage without throwing', () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, writable: true, value: undefined });
    renderPage('/sales?view=kanban&status=Tender%20Submitted');
    expect(screen.getByTestId('stage-Tender Submitted').querySelector('[data-selected="true"]')).not.toBeNull();
  });
});

it.each(['table', 'kanban'])('AC-TAG-002 Sales %s filters the actual visible deals by classification', async (view) => {
  pipelineState.data = { stages: seedStages, projects: seedProjects.map((p, i) => ({ ...p, service_line: i === 0 ? 'Engineering' : 'Advisory', sector: 'Energy', location: 'West Java', award_type: 'tender', bidding_entity: 'alone' })) };
  const user = userEvent.setup(); renderPage(`/sales?view=${view}`);
  await user.click(screen.getByRole('button', { name: /^Classification$/ }));
  await user.selectOptions(screen.getByLabelText('Filter by service line'), 'Engineering');
  expect(screen.getByText('Northwind ERP Rollout')).toBeVisible();
  expect(screen.queryByText('Regional Services')).toBeNull();
  await user.type(screen.getByLabelText('Filter by location'), 'Bali');
  // #830: the location filter writes the URL after a short pause, not on every keystroke.
  await waitFor(() => expect(screen.getByTestId('location-probe').getAttribute('data-search')).toContain('location=Bali'));
  expect(screen.queryByText('Northwind ERP Rollout')).toBeNull();
  if (view === 'kanban') expect(screen.getByText('No projects match these classifications')).toBeVisible();
});

describe('#830 location filter debounce', () => {
  const rowsWithClassification = () => seedProjects.map((p, i) => ({ ...p, service_line: i === 0 ? 'Engineering' : 'Advisory', sector: 'Energy', location: 'West Java', award_type: 'tender', bidding_entity: 'alone' }));
  const probeSearch = () => screen.getByTestId('location-probe').getAttribute('data-search') ?? '';

  it('AC-TAG-002 typing a location writes the URL only after the 300ms pause', async () => {
    pipelineState.data = { stages: seedStages, projects: rowsWithClassification() };
    vi.useFakeTimers();
    try {
      renderPage('/sales?view=table');
      fireEvent.click(screen.getByRole('button', { name: /^Classification$/ }));
      fireEvent.change(screen.getByLabelText('Filter by location'), { target: { value: 'Bali' } });
      expect(probeSearch()).not.toContain('location=');
      await act(async () => { await vi.advanceTimersByTimeAsync(299); });
      expect(probeSearch()).not.toContain('location=');
      await act(async () => { await vi.advanceTimersByTimeAsync(2); });
      expect(probeSearch()).toContain('location=Bali');
    } finally { vi.useRealTimers(); }
  });

  it('AC-TAG-002 changing award type during the location pause preserves both URL filters', async () => {
    pipelineState.data = { stages: seedStages, projects: rowsWithClassification() };
    vi.useFakeTimers();
    try {
      renderPage('/sales?view=table');
      fireEvent.click(screen.getByRole('button', { name: /^Classification$/ }));
      fireEvent.change(screen.getByLabelText('Filter by location'), { target: { value: 'Bali' } });
      fireEvent.change(screen.getByLabelText('Filter by award type'), { target: { value: 'tender' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });
      expect(screen.getByLabelText('Filter by location')).toHaveValue('Bali');
      expect(probeSearch()).toContain('location=Bali');
      expect(probeSearch()).toContain('awardType=tender');
    } finally { vi.useRealTimers(); }
  });

  it('AC-TAG-002 changing award type before typing location preserves both URL filters', async () => {
    pipelineState.data = { stages: seedStages, projects: rowsWithClassification() };
    vi.useFakeTimers();
    try {
      renderPage('/sales?view=table');
      fireEvent.click(screen.getByRole('button', { name: /^Classification$/ }));
      fireEvent.change(screen.getByLabelText('Filter by award type'), { target: { value: 'tender' } });
      fireEvent.change(screen.getByLabelText('Filter by location'), { target: { value: 'Bali' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });
      expect(screen.getByLabelText('Filter by location')).toHaveValue('Bali');
      expect(probeSearch()).toContain('location=Bali');
      expect(probeSearch()).toContain('awardType=tender');
    } finally { vi.useRealTimers(); }
  });

  it('AC-TAG-002 removing the location chip empties the location box', async () => {
    pipelineState.data = { stages: seedStages, projects: rowsWithClassification() };
    renderPage('/sales?view=table&location=Bali');
    fireEvent.click(screen.getByRole('button', { name: /^Classification\s*1/ }));
    expect(screen.getByLabelText('Filter by location')).toHaveValue('Bali');
    fireEvent.click(screen.getByRole('button', { name: /Remove classification: Location: Bali/ }));
    expect(probeSearch()).not.toContain('location=');
    expect(screen.getByLabelText('Filter by location')).toHaveValue('');
  });

  it('AC-TAG-002 Clear filters within the pause cancels the pending location', async () => {
    pipelineState.data = { stages: seedStages, projects: rowsWithClassification() };
    vi.useFakeTimers();
    try {
      renderPage('/sales?view=table&serviceLine=Engineering');
      fireEvent.click(screen.getByRole('button', { name: /^Classification\s*1/ }));
      fireEvent.change(screen.getByLabelText(/Search projects/i), { target: { value: 'no-such-deal' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(400); });
      fireEvent.change(screen.getByLabelText('Filter by location'), { target: { value: 'Bali' } });
      fireEvent.click(screen.getByRole('button', { name: /Clear filters/i }));
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(probeSearch()).not.toContain('location=');
      expect((screen.getByLabelText('Filter by location') as HTMLInputElement).value).toBe('');
    } finally { vi.useRealTimers(); }
  });
});

// SUB-H (owner 2026-10-20 simplification): fewer elements on the Sales pipeline, same facts.
describe('SalesPipeline subtraction (SUB-H)', () => {
  const taxed = (p: (typeof seedProjects)[number]) => ({
    ...p, tax_treatment: 'exclusive', tax_rate: 11, tax_base_numerator: 1, tax_base_denominator: 1,
  });

  it('SUB-H deletes the page description that restates the title', () => {
    renderPage();
    expect(screen.queryByText('Track projects in the sales pipeline and forecast revenue.')).toBeNull();
  });

  it('SUB-H shows the Classification disclosure only when a row carries a tag or a filter is active', () => {
    renderPage();
    expect(screen.queryByRole('button', { name: /^Classification/ })).toBeNull();
  });

  it('SUB-H shows the Classification disclosure when some row has a tag', () => {
    pipelineState.data = { stages: seedStages, projects: seedProjects.map((p, i) => ({ ...p, sector: i === 0 ? 'Energy' : null })) } as never;
    renderPage();
    expect(screen.getByRole('button', { name: /^Classification/ })).toBeInTheDocument();
  });

  it('SUB-H shows the Classification disclosure when a filter is active even if no row has a tag', () => {
    renderPage('/sales?sector=Energy');
    expect(screen.getByRole('button', { name: /^Classification/ })).toBeInTheDocument();
  });

  it('SUB-H open board columns show the count only, and cards carry no weighted figure', () => {
    renderPage();
    const tender = screen.getByTestId('stage-Tender Submitted');
    expect(within(tender).queryByText(/wtd/)).toBeNull();
    expect(within(tender).getByText('3')).toBeInTheDocument();
  });

  it('SUB-H board cards carry no PMO number / client code lines (the table keeps them)', () => {
    renderPage();
    const tender = screen.getByTestId('stage-Tender Submitted');
    expect(within(tender).queryByText(/PMO-26-7712/)).toBeNull();
    expect(within(tender).queryByText(/CLIENT-82/)).toBeNull();
  });

  it('SUB-H table name cell is one muted line "PMO number · client code" with the labels in its title', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    const row = screen.getByText('Northwind ERP Rollout').closest('tr')!;
    const ids = within(row as HTMLElement).getByText('PMO-26-7712 · CLIENT-82');
    expect(ids).toHaveAttribute('title', 'PMO Project Number: PMO-26-7712 · Client Project Code: CLIENT-82');
    expect(within(row as HTMLElement).queryByText(/PMO Project Number:/)).toBeNull();
  });

  it('SUB-H folds the End customer column into a "for X" second line (export keeps the column)', async () => {
    pipelineState.data = { stages: seedStages, projects: seedProjects.map((p) => p.id === 'p2' ? { ...p, end_client_name: 'Contoso' } : p) } as never;
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    expect(screen.queryByRole('columnheader', { name: /End customer/i })).toBeNull();
    const row = screen.getByText('Northwind ERP Rollout').closest('tr')!;
    expect(within(row as HTMLElement).getByText('for Contoso')).toBeInTheDocument();
    const other = screen.getByText('Regional Services').closest('tr')!;
    expect(within(other as HTMLElement).queryByText(/^for /)).toBeNull();
  });

  it('SUB-H table value shows the PPN basis without the rate or DPP', async () => {
    pipelineState.data = { stages: seedStages, projects: seedProjects.map(taxed) } as never;
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    const row = screen.getByText('Northwind ERP Rollout').closest('tr')!;
    const r = within(row as HTMLElement);
    expect(r.getByText(/excl\. tax/i)).toBeInTheDocument();
    expect(r.queryByText(/11%/)).toBeNull();
  });

  it('SUB-H phone: no Board/Table toggle, no Export, no per-card details disclosure, Go/Get beside the value', () => {
    viewport.isDesktop = false;
    renderPage('/sales?view=kanban');
    expect(screen.queryByRole('tablist', { name: /Pipeline view/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Export/i })).toBeNull();
    const list = screen.getByTestId('sales-phone-stage-list');
    expect(within(list).queryByText('Financial and project details')).toBeNull();
    const card = within(list).getByText('Northwind ERP Rollout').closest('li')!;
    expect(within(card as HTMLElement).getByLabelText(/% Go 50%/)).toBeVisible();
    expect(within(card as HTMLElement).getByLabelText(/% Get 25%/)).toBeVisible();
  });

  it('SUB-H phone: a table-view URL still shows the card list (no toggle to get stuck behind)', () => {
    viewport.isDesktop = false;
    renderPage('/sales?view=table');
    expect(screen.getByTestId('sales-phone-stage-list')).toBeInTheDocument();
  });

  it('SUB-H phone: the Lost scope lists lost deals as cards, still with no view toggle', async () => {
    lostState.data = [{ id: 'l1', name: 'Lost Deal Delta', client_name: 'Initech', status: 'Loss Tender', contract_value: 700000, currency: 'USD', win_probability: 0 }];
    viewport.isDesktop = false;
    renderPage('/sales?view=kanban');
    await chooseScope('Lost');
    expect(await screen.findByText('Lost Deal Delta')).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: /Pipeline view/i })).toBeNull();
  });
});

describe('SalesPipeline funnel truth and table stage names (RD-S5)', () => {
  const stageCell = (name: string) => {
    const funnel = screen.getByLabelText('Pipeline summary');
    return within(funnel).getByText(name, { exact: true }).closest('[data-funnel-stage]') as HTMLElement;
  };

  it('AC-RD-SALES-002 a stage holding two currencies shows one line per currency, the org currency first, never a sum', () => {
    renderPage(); // Tender holds USD (1,200,000 + 9,000) and IDR (1,234) deals
    const tender = stageCell('Tender submitted');
    const lines = Array.from(tender.querySelectorAll('[data-funnel-stage-amount] > div')).map((n) => n.getAttribute('title')?.replace(/\u00a0/g, ' '));
    expect(lines).toEqual(['$1,209,000', '+ IDR 1,234']);
    expect(tender.querySelector('[data-funnel-stage-amount]')?.textContent).not.toContain('1,210,234');
  });

  it('AC-RD-SALES-002 a one-currency stage still shows its total in that currency', () => {
    renderPage();
    const preQual = stageCell('PQ submitted');
    expect(within(preQual).getByTitle(formatCurrency(800000, 'USD'))).toBeInTheDocument();
  });

  it('AC-RD-SALES-002 the headline figures keep the org currency first and a second line per other currency', () => {
    renderPage();
    // each currency line is one child; its visible text is the aria-hidden figure (the exact twin is sr-only)
    const norm = (el: HTMLElement) => Array.from(el.children).map((line) => line.querySelector('[aria-hidden]')?.textContent?.replace(/\u00a0/g, ' '));
    // Weighted per deal: USD 150,000 + 200,000 + 4,500; IDR 617. Open value: USD 2,009,000; IDR 1,234.
    expect(norm(screen.getByTestId('pipeline-weighted-total'))[1]).toBe('+ IDR 617');
    expect(norm(screen.getByTestId('pipeline-weighted-total'))[0]).toBe('$355K');
    expect(norm(screen.getByTestId('pipeline-open-value-figure').firstElementChild as HTMLElement)).toEqual(['$2.01M', '+ IDR 1.23K']);
    expect(screen.queryByTestId('figures-hidden')).toBeNull();
  });

  it('AC-RD-SALES-002 a one-currency pipeline denominates stages in that currency, not the org default', () => {
    pipelineState.data = {
      stages: seedStages,
      projects: seedProjects.filter((p) => p.id === 'idr1').map((p) => ({ ...p, status: 'PQ Submitted' })),
    };
    renderPage();
    const amount = stageCell('PQ submitted').querySelector('[data-funnel-stage-amount]') as HTMLElement;
    expect(amount.textContent).toContain('IDR');
    expect(amount.textContent).not.toContain('$');
  });

  it('AC-RD-SALES-001 the table Stage column uses the board titles (the project status words, not the old short titles)', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    const row = screen.getByText('Regional Services').closest('tr') as HTMLElement;
    expect(within(row).getByText('PQ submitted')).toBeInTheDocument();
    expect(within(row).queryByText('PQ Submitted')).toBeNull();
    const tenderRow = screen.getByText('Northwind ERP Rollout').closest('tr') as HTMLElement;
    expect(within(tenderRow).getByText('Tender submitted')).toBeInTheDocument();
  });

  it('AC-RD-SALES-001 funnel bars use the primary channel for the single series', () => {
    pipelineState.data = { stages: seedStages, projects: seedProjects.filter((p) => p.currency === 'USD') };
    renderPage('/sales?status=Tender%20Submitted');
    const funnel = screen.getByLabelText('Pipeline summary');
    const fills = Array.from(funnel.querySelectorAll('[data-funnel-stage-bar]')).map((b) => (b.firstElementChild as HTMLElement).style.background);
    expect(fills.every((f) => f === 'hsl(var(--primary))')).toBe(true);
  });
});

describe('SalesPipeline table on the shared contract (T4)', () => {
  it('T4 the project column is the primary cell: the full name is in its title', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    const name = within(screen.getByRole('table')).getByText('Northwind ERP Rollout');
    expect(name).toHaveAttribute('title', 'Northwind ERP Rollout');
    expect(screen.getByRole('columnheader', { name: 'Project' })).toBeInTheDocument();
  });

  it('T4 a deal with no numbers or codes has no empty second line', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    const row = screen.getByText('Regional Services').closest('tr') as HTMLElement;
    expect(row.querySelector('.record-id')).toBeNull();
  });

  it('T4 amounts are full figures, never compacted', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    const row = screen.getByText('Northwind ERP Rollout').closest('tr') as HTMLElement;
    expect(within(row).getByText(formatCurrency(1200000, 'USD'))).toBeInTheDocument();
  });
});

describe('SalesPipeline stage band: one scale, counts out of the money row', () => {
  it('states the open-value count as the figure’s caption, never inside the money figure', () => {
    // One currency, so the figure has a value and therefore a population to caption.
    pipelineState.data = { stages: seedStages, projects: seedProjects.filter((p) => p.currency === 'USD') };
    renderPage();

    const figure = screen.getByTestId('pipeline-open-value-figure');
    expect(figure).toHaveTextContent(/^\$/);
    expect(figure).not.toHaveTextContent('projects');

    const caption = screen.getByTestId('pipeline-open-count');
    expect(caption).toHaveTextContent('3 projects');
    expect(screen.getByTestId('pipeline-open-value')).toContainElement(caption);
  });
});

// The toolbar explains the board's amounts and percentage chips in one caption.
describe('SalesPipeline board caption', () => {
  const exclusive = seedProjects.map((p) => ({ ...p, tax_treatment: 'exclusive' as const }));

  it('AC-TAX-309: states the tax basis and chance in the toolbar, with no duplicate under the forecast', () => {
    pipelineState.data = { stages: seedStages, projects: exclusive } as never;
    renderPage('/sales?view=kanban');

    const toolbar = screen.getByTestId('list-page-toolbar');
    expect(within(toolbar).getByText('Amounts excl. PPN · % = chance to win')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Pipeline summary')).queryByTestId('pipeline-funnel-caption')).toBeNull();
    expect(screen.queryByText('Chance', { exact: true })).toBeNull();
    // The cards are still qualified — the one shared word covers them, so none repeats it.
    expect(screen.getAllByTestId('project-card').length).toBeGreaterThan(0);
    expect(screen.queryAllByTestId('tax-basis')).toHaveLength(0);
  });

  it('keeps each deal basis visible once when a won deal changes the full-board basis set', () => {
    pipelineState.data = {
      stages: seedStages,
      projects: [{ ...seedProjects[0], tax_treatment: 'inclusive' }],
    } as never;
    wonState.data = [{
      id: 'won-exclusive-basis',
      name: 'Won Exclusive Deal',
      short_name: null,
      client_name: 'Acme',
      status: 'Close Out',
      contract_value: 400000,
      currency: 'USD',
      tax_treatment: 'exclusive',
      win_probability: 1,
    }];
    renderPage('/sales?view=kanban');

    const summary = screen.getByLabelText('Pipeline summary');
    expect(within(summary).queryByTestId('pipeline-funnel-caption')).toBeNull();
    expect(screen.getAllByText('incl. tax', { exact: true })).toHaveLength(1);
    expect(screen.getAllByText('excl. tax', { exact: true })).toHaveLength(1);
    const wonCard = screen.getByText('Won Exclusive Deal').closest('[data-testid="project-card"]') as HTMLElement;
    expect(within(wonCard).getByTestId('tax-basis')).toHaveAttribute('data-tax-basis', 'exclusive');
  });

  it('states nothing shared when a priced deal carries no basis, and the rows keep their own labels', () => {
    pipelineState.data = {
      stages: seedStages,
      projects: [exclusive[0], { ...exclusive[1], tax_treatment: null }],
    } as never;
    renderPage('/sales?view=kanban');

    const summary = screen.getByLabelText('Pipeline summary');
    expect(within(summary).queryByTestId('pipeline-funnel-caption')).toBeNull();
    expect(within(summary).queryByText('excl. tax', { exact: true })).toBeNull();
    expect(screen.getAllByTestId('tax-basis').length).toBeGreaterThan(0);
  });
});

// Floor (floor-tests/sales-pipeline.md): the controls a person presses on this page that had no
// test. Written against the code as it stands, so a later edit that removes the control reddens.
describe('SalesPipeline floor: phone figures, the attention rows, the won-deal retry', () => {
  it('floor #26: a phone user opens the Pipeline figures disclosure, sees both figures, and closes it', async () => {
    const user = userEvent.setup();
    viewport.isDesktop = false;
    // One currency, so the figures have a value: the disclosure's job is the tap, not the suppression.
    pipelineState.data = { stages: seedStages, projects: seedProjects.filter((p) => p.currency === 'USD') };
    renderPage('/sales?view=kanban');

    const disclosure = screen.getByTestId('sales-phone-summary-details');
    const toggle = within(disclosure).getByText('Pipeline figures');
    expect(disclosure).not.toHaveAttribute('open');

    await user.click(toggle);
    expect(disclosure).toHaveAttribute('open');
    expect(within(disclosure).getByText('Weighted forecast')).toBeInTheDocument();
    expect(within(disclosure).getByText('Open value')).toBeInTheDocument();
    expect(within(disclosure).getByRole('heading', { name: /Needs you/ })).toBeInTheDocument();

    await user.click(toggle);
    expect(disclosure).not.toHaveAttribute('open');
  });

  it('floor #6: a stale deal listed in Needs attention opens that deal’s quick view', async () => {
    const user = userEvent.setup();
    const stale = {
      id: 'stale-1',
      name: 'Stale Harbour Deal',
      short_name: null,
      client_name: 'Harbour Co',
      status: 'Leads' as const,
      contract_value: 250000,
      currency: 'USD',
      win_probability: 0.1,
      last_update: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString(),
    };
    pipelineState.data = { stages: seedStages, projects: [stale] } as never;
    renderPage('/sales?view=kanban');

    const attention = screen.getByLabelText('Needs attention');
    expect(within(attention).getByText('Untouched for 40 days')).toBeInTheDocument();

    await user.click(within(attention).getByRole('button', { name: /Stale Harbour Deal/ }));
    expect(await screen.findByRole('link', { name: 'Open full page' })).toBeInTheDocument();
    const drawer = screen.getByRole('dialog');
    expect(drawer).toHaveTextContent('Stale Harbour Deal');
    expect(within(drawer).getByRole('status')).toHaveTextContent('Untouched for 40 days');
  });
});

// JOB-SALES-OPEN: the deal quick view is a side panel over the same record (map #3277 rule 8), so the
// address carries it: `?open=<deal id>` opens it, a card click writes it, and closing returns the list.
describe('SalesPipeline deal panel is addressable (?open=)', () => {
  it('JOB-SALES-OPEN ?open=<deal id> opens that deal’s panel, and closing it returns the list', async () => {
    renderPage('/sales?open=p2');
    const drawer = within(await screen.findByRole('dialog'));
    // The panel's header names the record (the trail names it too).
    expect(drawer.getByRole('heading', { name: 'Northwind ERP Rollout' })).toBeInTheDocument();

    await userEvent.click(drawer.getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('location-probe').getAttribute('data-search')).not.toContain('open=');
  });

  it('JOB-SALES-OPEN opening a deal from the board writes it into the address, so a reload shows the same panel', async () => {
    const user = userEvent.setup();
    renderPage('/sales');
    expect(screen.queryByRole('dialog')).toBeNull();

    // The card itself (its actions menu is a second button whose name starts with "Actions for").
    await user.click(screen.getAllByRole('button', { name: /^Northwind ERP Rollout/ })[0]);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('location-probe').getAttribute('data-search')).toContain('open=p2');
  });
});
