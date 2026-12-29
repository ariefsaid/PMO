/**
 * UserViewRenderer — guard state tests and data state tests.
 * AC-VR-001 (loading), AC-VR-002 (not-found), AC-VR-003 (archived),
 * AC-VR-004 (spec-invalid), AC-VR-005 (empty-spec), AC-VR-018 (feature-off redirect).
 * AC-VR-006..010 (data states), AC-VR-012 (axe a11y).
 * AC-VR-019 (network-error page-level state with retry).
 * AC-VR-020 (VITE_APP_ENV=prod hides dev-disclosure details block).
 * AC-VR-021 (ready state renders correctly after two-tick delay).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
// Panels run through usePanelQueries (react-query), so every render needs a client.
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import viewBuilderEn from '../public/locales/en/viewBuilder.json';
import viewBuilderId from '../public/locales/id/viewBuilder.json';

// ── Hoisted mocks ────────────────────────────────────────────────────────────

const { mockUseUserView, mockUseAuth, mockFeatureEnabled } = vi.hoisted(() => ({
  mockUseUserView: vi.fn(),
  mockUseAuth: vi.fn(() => ({
    currentUser: { id: 'u1', org_id: 'org1' },
    role: 'Admin',
    session: null,
    loading: false,
    profileError: null,
    signInWithPassword: vi.fn(),
    signInWithMagicLink: vi.fn(),
    signOut: vi.fn(),
  })),
  mockFeatureEnabled: vi.fn(() => true),
}));

vi.mock('@/src/hooks/useUserViews', () => ({
  useUserView: mockUseUserView,
  useUserViews: vi.fn(() => ({ data: [], isPending: false, isError: false })),
}));

vi.mock('@/src/auth/useAuth', () => ({ useAuth: mockUseAuth }));

// S6: FeatureRoute resolves via useFeature() → useOrgFeatures(); mock it so the
// imported-real FeatureRoute doesn't need a QueryClient/AuthProvider beyond useAuth above.
vi.mock('@/src/hooks/useOrgFeatures', () => ({
  useOrgFeatures: () => ({ data: {} }),
}));

vi.mock('@/src/lib/features', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/src/lib/features')>();
  return {
    ...real,
    isFeatureEnabled: mockFeatureEnabled,
    FEATURES: { userViews: true },
  };
});

// Mock compileCompositionSpec + executeCompiledQuery to isolate renderer logic
vi.mock('@/src/lib/viewspec/compiler', () => ({
  compileCompositionSpec: vi.fn(),
  compileQuerySpec: vi.fn(),
}));
vi.mock('@/src/lib/viewspec/executor', () => ({
  executeCompiledQuery: vi.fn(),
}));

import UserViewRenderer from './UserViewRenderer';
import { ValidationError } from '@/src/lib/viewspec/types';
import { compileCompositionSpec } from '@/src/lib/viewspec/compiler';
import { executeCompiledQuery } from '@/src/lib/viewspec/executor';

const mockCompile = compileCompositionSpec as ReturnType<typeof vi.fn>;
const mockExecute = executeCompiledQuery as ReturnType<typeof vi.fn>;

function renderRenderer(viewId = 'abc') {
  return render(
    <MemoryRouter initialEntries={[`/views/${viewId}`]}>
      <Routes>
        <Route path="/views/:viewId" element={<UserViewRenderer />} />
        <Route path="/views/:viewId/edit" element={<h1>Edit saved view</h1>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockUseAuth.mockReturnValue({
    currentUser: { id: 'u1', org_id: 'org1' },
    role: 'Admin',
    session: null,
    loading: false,
    profileError: null,
    signInWithPassword: vi.fn(),
    signInWithMagicLink: vi.fn(),
    signOut: vi.fn(),
  });
  mockFeatureEnabled.mockReturnValue(true);
});

// ── Guard states ──────────────────────────────────────────────────────────────

describe('UserViewRenderer — guard states', () => {
  it('AC-VR-001: renders loading skeleton while useUserView is pending', () => {
    mockUseUserView.mockReturnValue({ data: undefined, isPending: true, isError: false });
    renderRenderer();
    // Expect at least one ChartFrame loading state (liststate-loading testid from ListState)
    expect(screen.getAllByTestId('liststate-loading').length).toBeGreaterThan(0);
  });

  it('AC-VR-002: renders not-found state when useUserView returns null', () => {
    mockUseUserView.mockReturnValue({ data: null, isPending: false, isError: false });
    renderRenderer();
    expect(screen.getByText(/this view was not found/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /go to dashboard/i })).toBeInTheDocument();
  });

  it('AC-VR-003: renders not-found state when view has non-null archived_at', () => {
    mockUseUserView.mockReturnValue({
      data: { id: 'abc', name: 'Archived', spec: { version: 1, panels: [] }, archived_at: '2026-01-01T00:00:00Z', scope: 'private', org_id: 'org1', user_id: 'u1', description: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
      isPending: false,
      isError: false,
    });
    renderRenderer();
    expect(screen.getByText(/this view was not found/i)).toBeInTheDocument();
  });

  it('AC-VR-004: renders spec-invalid error state when compileCompositionSpec throws', () => {
    mockUseUserView.mockReturnValue({
      data: { id: 'abc', name: 'Bad View', spec: { version: 1, panels: [{ id: 'p1', primitive: 'PieChart', querySpec: { entity: 'projects', select: ['id'] } }] }, archived_at: null, scope: 'private', org_id: 'org1', user_id: 'u1', description: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
      isPending: false,
      isError: false,
    });
    mockCompile.mockImplementation(() => {
      throw new ValidationError('UNKNOWN_PRIMITIVE', 'p1');
    });
    renderRenderer();
    expect(screen.getByText(/this view's definition is invalid/i)).toBeInTheDocument();
    expect(screen.queryByText(/PieChart/i)).not.toBeInTheDocument(); // no partial render
  });

  it('AC-VR-005: the owner can open the builder from an empty saved view', async () => {
    mockUseUserView.mockReturnValue({
      data: { id: 'abc', name: 'Empty View', spec: { version: 1, panels: [] }, archived_at: null, scope: 'private', org_id: 'org1', user_id: 'u1', description: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
      isPending: false,
      isError: false,
    });
    mockCompile.mockReturnValue([]);
    renderRenderer();
    expect(screen.getByRole('heading', { name: 'Empty View' })).toBeInTheDocument();
    expect(screen.getByText(/this view has no panels yet/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('heading', { name: 'Edit saved view' })).toBeInTheDocument();
  });

  it('AC-VR-019: renders page-level error state with retry when useUserView returns isError=true', () => {
    mockUseUserView.mockReturnValue({ data: undefined, isPending: false, isError: true });
    renderRenderer();
    expect(screen.getByText(/This view could not be loaded/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    // Must not show not-found copy (isError should not fall through to not-found guard)
    expect(screen.queryByText(/this view was not found/i)).not.toBeInTheDocument();
  });

  it('#2091: Retry on a failed view reads the view again without reloading the page', async () => {
    const refetch = vi.fn();
    mockUseUserView.mockReturnValue({ data: undefined, isPending: false, isError: true, refetch });
    renderRenderer();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('AC-VR-020: dev-disclosure <details> is absent when VITE_APP_ENV is "prod"', async () => {
    vi.stubEnv('VITE_APP_ENV', 'prod');
    mockUseUserView.mockReturnValue({
      data: { id: 'abc', name: 'Bad View', spec: { version: 1, panels: [{ id: 'p1', primitive: 'PieChart', querySpec: { entity: 'projects', select: ['id'] } }] }, archived_at: null, scope: 'private', org_id: 'org1', user_id: 'u1', description: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
      isPending: false,
      isError: false,
    });
    mockCompile.mockImplementation(() => {
      throw new ValidationError('UNKNOWN_PRIMITIVE', 'p1');
    });
    renderRenderer();
    // The spec-invalid state should render but not expose the developer <details> block
    expect(screen.getByText(/this view's definition is invalid/i)).toBeInTheDocument();
    expect(document.querySelector('details')).not.toBeInTheDocument();
    vi.unstubAllEnvs();
  });

  it('AC-VR-018: FeatureRoute does not render UserViewRenderer when userViews feature is off', async () => {
    // FeatureRoute uses isFeatureEnabled — already mocked above via vi.mock('@/src/lib/features').
    // When feature is off the route renders <Navigate to="/"> instead of the element.
    mockFeatureEnabled.mockReturnValue(false);
    mockUseUserView.mockReturnValue({ data: undefined, isPending: true, isError: false });

    const { FeatureRoute } = await vi.importActual<{ FeatureRoute: React.FC<{ feature: string; element: React.ReactNode; redirectTo?: string }> }>(
      '@/src/components/FeatureRoute'
    );

    render(
      <MemoryRouter initialEntries={['/views/abc']}>
        <Routes>
          <Route path="/views/:viewId" element={<FeatureRoute feature="userViews" element={<UserViewRenderer />} />} />
        </Routes>
      </MemoryRouter>
    );
    // UserViewRenderer is NOT rendered when feature is off — no loading skeleton or not-found text
    expect(screen.queryByTestId('liststate-loading')).not.toBeInTheDocument();
    expect(screen.queryByText(/this view was not found/i)).not.toBeInTheDocument();
  });
});

// ── Data states (AC-VR-006..010) ──────────────────────────────────────────────

const VALID_KPITILE_VIEW = {
  id: 'abc', name: 'My KPI', description: null,
  spec: {
    version: 1,
    panels: [{
      id: 'p1', primitive: 'KPITile',
      querySpec: { entity: 'projects', select: ['contract_value'], aggregate: { fn: 'sum', column: 'contract_value', alias: 'total' } },
      props: { icon: 'doc', tone: 'blue', label: 'Total Contract Value' },
    }],
  },
  archived_at: null, scope: 'private', org_id: 'org1', user_id: 'u1',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
};

const COMPILED_KPITILE = [{
  id: 'p1', primitive: 'KPITile',
  compiledQuery: {
    entity: 'projects',
    resolvedFilters: [],
    resolvedSelect: ['contract_value'],
    resolvedAggregate: { fn: 'sum', column: 'contract_value', alias: 'total' },
  },
  props: { icon: 'doc', tone: 'blue', label: 'Total Contract Value' },
}];

describe('UserViewRenderer — data states (AC-VR-006..010)', () => {
  beforeEach(() => {
    mockCompile.mockReturnValue(COMPILED_KPITILE);
    mockUseUserView.mockReturnValue({ data: VALID_KPITILE_VIEW, isPending: false, isError: false });
  });

  it('AC-VR-006: KPITile is hydrated with value from executeCompiledQuery data', async () => {
    mockExecute.mockResolvedValue([{ total: 1234567 }]);
    renderRenderer();
    await waitFor(() => {
      expect(screen.getByText('Total Contract Value')).toBeInTheDocument();
      expect(screen.getByText('1234567')).toBeInTheDocument();
    });
  });

  it('AC-VR-007: per-panel loading state while query is pending (heading visible after compile)', async () => {
    // executeCompiledQuery never resolves in this test
    mockExecute.mockReturnValue(new Promise(() => {}));
    renderRenderer();
    // Wait for compilation to complete: heading appears once compiling=false
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'My KPI' })).toBeInTheDocument();
    });
    // Panel ChartFrame is in loading state (per-panel queries still pending)
    expect(screen.getAllByTestId('liststate-loading').length).toBeGreaterThan(0);
  });

  it('AC-VR-008: per-panel error state with retry button; page heading stays', async () => {
    const { AppError } = await import('@/src/lib/appError');
    mockExecute.mockRejectedValue(new AppError('DB error', '42501'));
    renderRenderer();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: 'My KPI' })).toBeInTheDocument();
  });

  it('AC-VR-009: per-panel empty state when query returns []', async () => {
    mockExecute.mockResolvedValue([]);
    renderRenderer();
    await waitFor(() => {
      expect(screen.getByText(/no data/i)).toBeInTheDocument();
    });
  });

  it('AC-VR-010: multi-panel layout with colSpan hint applies grid-column style', async () => {
    const twoPanel = [
      { ...COMPILED_KPITILE[0], id: 'p1', layout: { colSpan: 2 } },
      { ...COMPILED_KPITILE[0], id: 'p2' },
    ];
    mockCompile.mockReturnValue(twoPanel);
    mockExecute.mockResolvedValue([{ total: 99 }]);
    renderRenderer();
    await waitFor(() => {
      const wrappers = document.querySelectorAll('[style*="grid-column: span 2"]');
      expect(wrappers.length).toBe(1);
    });
  });

  it('AC-VR-021: ready state renders correctly after two-tick delay (view resolves → compiledPanels resolves → data resolves)', async () => {
    // Simulate the full timing path: view data is available, effect fires to compile,
    // queries resolve. The ready state (heading + KPI value) must appear after all settle.
    mockExecute.mockResolvedValue([{ total: 5555 }]);
    renderRenderer();
    // After all effects settle and queries resolve, heading and KPI value appear
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'My KPI' })).toBeInTheDocument();
      expect(screen.getByText('5555')).toBeInTheDocument();
    });
    // No loading skeleton remains in the steady state
    expect(screen.queryByTestId('liststate-loading')).not.toBeInTheDocument();
  });

  it('AC-VR-011: DataTable panel hydrates a real <table> from the query rows (not a JSON dump)', async () => {
    const dtView = {
      id: 'abc', name: 'Companies', description: null,
      spec: { version: 1, panels: [{ id: 'p1', primitive: 'DataTable', querySpec: { entity: 'companies', select: ['id', 'name'] } }] },
      archived_at: null, scope: 'private', org_id: 'org1', user_id: 'u1',
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    };
    mockUseUserView.mockReturnValue({ data: dtView, isPending: false, isError: false });
    mockCompile.mockReturnValue([{
      id: 'p1', primitive: 'DataTable',
      compiledQuery: { entity: 'companies', resolvedFilters: [], resolvedSelect: ['id', 'name'] },
      props: {},
    }]);
    mockExecute.mockResolvedValue([{ id: 'c1', name: 'Acme Corp' }, { id: 'c2', name: 'Globex' }]);
    renderRenderer();
    await waitFor(() => {
      // A real semantic table, not the JSON <pre> debug fallback.
      expect(screen.getByRole('table')).toBeInTheDocument();
    });
    expect(screen.getByText('Acme Corp')).toBeInTheDocument();
    expect(screen.getByText('Globex')).toBeInTheDocument();
    expect(screen.getByTestId('list-page-header')).toHaveTextContent('Companies');
    expect(screen.getByRole('searchbox', { name: /search/i })).toBeInTheDocument();
    expect(screen.getByText(/rows per page/i)).toBeInTheDocument();
    const nameHeader = screen.getByRole('columnheader', { name: 'Name' });
    await userEvent.click(within(nameHeader).getByRole('button'));
    await userEvent.click(within(nameHeader).getByRole('button'));
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Globex');
    await userEvent.type(screen.getByRole('searchbox', { name: /search/i }), 'Globex');
    expect(screen.queryByText('Acme Corp')).not.toBeInTheDocument();
    expect(screen.getByText('Globex')).toBeInTheDocument();
  });

  // ── Remaining primitives wired (category→metric hydration) ──────────────────
  function setupGrouped(primitive: string, props: Record<string, unknown> = {}) {
    mockUseUserView.mockReturnValue({
      data: {
        id: 'abc', name: 'Grouped', description: null,
        spec: { version: 1, panels: [{ id: 'p1', primitive, querySpec: { entity: 'projects', select: ['status'], groupBy: 'status', aggregate: { fn: 'count', column: 'id', alias: 'cnt' } }, props }] },
        archived_at: null, scope: 'private', org_id: 'org1', user_id: 'u1',
        created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
      },
      isPending: false, isError: false,
    });
    mockCompile.mockReturnValue([{
      id: 'p1', primitive,
      compiledQuery: { entity: 'projects', resolvedFilters: [], resolvedSelect: ['status', 'cnt'], resolvedGroupBy: 'status', resolvedAggregate: { fn: 'count', column: 'id', alias: 'cnt' } },
      props,
    }]);
  }

  it('a single-table view keeps the author emptyTitle, and search matches the text the cell shows', async () => {
    const dtView = {
      id: 'abc', name: 'Companies', description: null,
      spec: { version: 1, panels: [{ id: 'p1', primitive: 'DataTable', querySpec: { entity: 'companies', select: ['id', 'name'] } }] },
      archived_at: null, scope: 'private', org_id: 'org1', user_id: 'u1',
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    };
    mockUseUserView.mockReturnValue({ data: dtView, isPending: false, isError: false });
    mockCompile.mockReturnValue([{
      id: 'p1', primitive: 'DataTable',
      compiledQuery: { entity: 'companies', resolvedFilters: [], resolvedSelect: ['id', 'name'] },
      props: { emptyTitle: 'No companies on file' },
    }]);
    mockExecute.mockResolvedValue([]);
    const first = renderRenderer();
    expect(await screen.findByText('No companies on file')).toBeInTheDocument();
    first.unmount();
    mockExecute.mockResolvedValue([{ id: 'c1', name: 1200 }, { id: 'c2', name: 55 }]);
    renderRenderer();
    const box = await screen.findByRole('searchbox', { name: /search/i });
    await userEvent.type(box, '1,200');
    expect(screen.getByText('1,200')).toBeInTheDocument();
    expect(screen.queryByText('55')).not.toBeInTheDocument();
  });

  it('AC-VR-011b: StatTiles hydrates one tile per grouped row (label + metric)', async () => {
    setupGrouped('StatTiles');
    mockExecute.mockResolvedValue([{ status: 'Active', cnt: 5 }, { status: 'Closed', cnt: 2 }]);
    renderRenderer();
    await waitFor(() => expect(screen.getByText('Active')).toBeInTheDocument());
    expect(screen.getByText('Closed')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('AC-VR-011c: Funnel hydrates one stage per grouped row', async () => {
    setupGrouped('Funnel');
    mockExecute.mockResolvedValue([{ status: 'Lead', cnt: 10 }, { status: 'Won', cnt: 3 }]);
    renderRenderer();
    await waitFor(() => expect(screen.getByText('Lead')).toBeInTheDocument());
    expect(screen.getByText('Won')).toBeInTheDocument();
  });

  it('AC-VR-011d: StatusBarChart exposes a concise name, grouped data table, and legend', async () => {
    setupGrouped('StatusBarChart');
    mockExecute.mockResolvedValue([{ status: 'Open', cnt: 4 }, { status: 'Done', cnt: 6 }]);
    renderRenderer();
    const chart = await waitFor(() => screen.getByRole('img', { name: 'projects' }));
    expect(chart).toHaveAccessibleDescription('The chart values are listed in the following data table.');

    const table = screen.getByRole('table', { name: 'Data for projects' });
    expect(within(table).getByRole('row', { name: 'Open 4' })).toBeInTheDocument();
    expect(within(table).getByRole('row', { name: 'Done 6' })).toBeInTheDocument();
    expect(within(table).getByRole('row', { name: 'Total 10' })).toBeInTheDocument();

    const legend = screen.getByRole('group', { name: 'projects' });
    expect(within(legend).getByText('Open')).toBeInTheDocument();
    expect(within(legend).getByText('Done')).toBeInTheDocument();
  });

  it('AC-VR-011e: ProgressBar hydrates a scalar value from the first row', async () => {
    setupGrouped('ProgressBar', { 'aria-label': 'Utilization' });
    mockExecute.mockResolvedValue([{ status: 'x', cnt: 42 }]);
    renderRenderer();
    await waitFor(() => {
      const bar = screen.getByRole('progressbar', { name: 'Utilization' });
      expect(bar).toHaveAttribute('aria-valuenow', '42');
    });
  });

  it('AC-VR-011f: Card hydrates a definition list from the first row columns', async () => {
    setupGrouped('Card');
    mockExecute.mockResolvedValue([{ status: 'Active', cnt: 9 }]);
    renderRenderer();
    await waitFor(() => expect(screen.getByText('Active')).toBeInTheDocument());
    expect(screen.getByText('9')).toBeInTheDocument();
  });
});

// ── Axe a11y (AC-VR-012, NFR-VR-A11Y-001..004) ───────────────────────────────

import { axeViolations } from '@/src/components/__tests__/axe';

describe('UserViewRenderer — axe a11y (AC-VR-012, NFR-VR-A11Y-001..004)', () => {
  it('AC-VR-012: loading state passes axe at zero critical/serious violations', async () => {
    mockUseUserView.mockReturnValue({ data: undefined, isPending: true, isError: false });
    const { container } = renderRenderer();
    const { blocking } = await axeViolations(container);
    expect(blocking).toEqual([]);
  });

  it('AC-VR-012: not-found state passes axe at zero critical/serious violations', async () => {
    mockUseUserView.mockReturnValue({ data: null, isPending: false, isError: false });
    const { container } = renderRenderer();
    const { blocking } = await axeViolations(container);
    expect(blocking).toEqual([]);
  });

  it('AC-VR-012: spec-invalid error state passes axe at zero critical/serious violations', async () => {
    mockUseUserView.mockReturnValue({ data: VALID_KPITILE_VIEW, isPending: false, isError: false });
    mockCompile.mockImplementation(() => { throw new ValidationError('UNKNOWN_PRIMITIVE', 'p1'); });
    const { container } = renderRenderer();
    const { blocking } = await axeViolations(container);
    expect(blocking).toEqual([]);
  });

  it('AC-VR-012: ready state (KPITile) passes axe at zero critical/serious violations', async () => {
    mockUseUserView.mockReturnValue({ data: VALID_KPITILE_VIEW, isPending: false, isError: false });
    mockCompile.mockReturnValue(COMPILED_KPITILE);
    mockExecute.mockResolvedValue([{ total: 42000 }]);
    const { container } = renderRenderer();
    await waitFor(() => screen.getByText('42000'));
    const { blocking } = await axeViolations(container);
    expect(blocking).toEqual([]);
  });
});

describe('C4: the renderer\'s error and empty states read in Indonesian', () => {
  async function renderIndonesian() {
    const i18n = i18next.createInstance();
    await i18n.init({
      lng: 'id',
      fallbackLng: false,
      defaultNS: 'viewBuilder',
      ns: ['viewBuilder'],
      resources: {
        en: { viewBuilder: viewBuilderEn },
        id: { viewBuilder: viewBuilderId },
      },
    });
    return render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/views/abc']}>
          <Routes>
            <Route path="/views/:viewId" element={<UserViewRenderer />} />
          </Routes>
        </MemoryRouter>
      </I18nextProvider>,
    );
  }

  it('the not-found state offers the remedy in Indonesian', async () => {
    mockUseUserView.mockReturnValue({ data: null, isPending: false, isError: false });
    await renderIndonesian();
    expect(screen.getByText('Tampilan ini tidak ditemukan.')).toBeInTheDocument();
    expect(screen.getByText('Tampilan mungkin sudah dihapus, atau Anda tidak punya akses.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buka dasbor' })).toBeInTheDocument();
    expect(screen.queryByText(/This view was not found/)).toBeNull();
  });

  it('the network-error state reads in Indonesian', async () => {
    mockUseUserView.mockReturnValue({ data: undefined, isPending: false, isError: true });
    await renderIndonesian();
    expect(screen.getByText('Tampilan ini tidak dapat dimuat.')).toBeInTheDocument();
    expect(screen.getByText('Terjadi gangguan jaringan atau server. Coba lagi.')).toBeInTheDocument();
    expect(screen.queryByText(/This view could not be loaded/)).toBeNull();
  });
});
