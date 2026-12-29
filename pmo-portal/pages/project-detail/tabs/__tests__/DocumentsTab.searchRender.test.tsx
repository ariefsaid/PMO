/**
 * #2478 — typing in the Documents register search must not repaint the page of rows.
 *
 * The register pages 50 rows. Before this work each typed character repainted the whole page
 * before the character itself was painted. Two things caused that, and these tests pin both:
 *   - the filter ran on the typed text, so the keystroke's urgent render built a new page;
 *   - the tab rebuilt its columns in the render body, so the shared table repainted every row on
 *     every render. With the deferred search alone, each keystroke's first render still painted 50
 *     rows here (measured [50,50,50,50,50,50,50,50,50,50]).
 *
 * These tests pin the behaviour, not a time:
 *   - the first render after a keystroke hands the shared table the rows it already had; a later
 *     render applies the filter (`useDeferredValue`);
 *   - no keystroke's first render paints a row, on the desktop table and on the phone card list;
 *   - while the search narrows the register, a row that stays listed is not painted again;
 *   - the file cell still follows its own state (upload progress, an error, the edit gate). The
 *     cells keep their identity now, so a row repaints only when one of those changes.
 *
 * Measurement conditions: jsdom, desktop table branch unless a test says phone. The shared table
 * repaints a row only when its data, its selection flags, or the column array's identity changes
 * (the `columns` contract on DataTable), so "what the tab hands the table" is the seam these tests
 * read. The probe is `test/dataTableProbe.tsx`: one entry per render of the shared table (the row
 * count, whether `rows` and `columns` are the same values as on the previous render, and how many
 * rows were painted during that render).
 */
import { useMemo } from 'react';
import { mockDocumentRegisterPage } from './mockDocumentRegisterPage';
import type { DocumentRegisterPageOptions } from '@/src/lib/db/documents';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { Role } from '@/src/auth/AuthContext';

// Read what the tab hands the shared table. The shipped table renders unchanged behind the probe.
vi.mock('@/src/components/templates/table', async (importOriginal) =>
  (await import('@/test/dataTableProbe')).probeUiModule(await importOriginal<typeof import('@/src/components/templates/table')>()));

// ── Repository-seam-backed hooks are mocked; the tab is the unit under test (mirrors DocumentsTab.test.tsx). ──
const { listState, childDocs, mutations, fileUploadState, revisionState, repositoryState, profilesState } = vi.hoisted(() => ({
  listState: {
    data: [] as unknown[],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  childDocs: {} as Record<string, unknown>,
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    transition: { mutateAsync: vi.fn(), isPending: false },
    bulkTransition: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    link: { mutateAsync: vi.fn(), isPending: false },
    unlink: { mutateAsync: vi.fn(), isPending: false },
  },
  fileUploadState: {
    upload: { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false },
    progress: {} as Record<string, number>,
    uploadErrors: {} as Record<string, { message: string }>,
    cancelUpload: vi.fn(),
    clearUploadError: vi.fn(),
  },
  revisionState: {
    createRevision: { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false },
  },
  repositoryState: {
    document: { getSignedUrl: vi.fn() },
  },
  profilesState: {
    data: [{ id: 'admin-1', full_name: 'Avery Admin' }],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
}));

const pageSearches = vi.hoisted(() => [] as string[]);
const destinationState = vi.hoisted(() => ({ value: { kind: 'private' } as { kind: 'private' | 'microsoft' | 'unknown' } }));
vi.mock('@/src/hooks/useDocumentCategories', async () => {
  const { SYSTEM_CATEGORIES } = await import('./categoryFixtures');
  return { useViewableCategories: () => SYSTEM_CATEGORIES };
});
vi.mock('@/src/hooks/useUploadDestination', async (orig) => ({
  ...(await orig<typeof import('@/src/hooks/useUploadDestination')>()),
  useUploadDestination: () => destinationState.value,
}));
vi.mock('@/src/lib/m365/graphClient', async (orig) => ({
  ...(await orig<typeof import('@/src/lib/m365/graphClient')>()),
  listChildren: vi.fn(),
}));
vi.mock('@/src/hooks/useDocuments', () => ({
  useDocuments: () => listState,
  useDocumentRegisterPage: (_projectId: string, options: DocumentRegisterPageOptions) => {
    pageSearches.push(options.search);
    const optionsKey = JSON.stringify(options);
    // The mock keeps one page object per option VALUE, as the real query cache does; a new options object with the same values reuses it.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- optionsKey stands for options, as the real query cache keys on option values
    return useMemo(() => mockDocumentRegisterPage(listState, options), [listState.data, listState.isPending, listState.isError, optionsKey]);
  },
  useDocumentMutations: () => ({ ...mutations, refresh: vi.fn() }),
  useChildDocument: (parentId: string | null) => ({
    data: parentId ? childDocs[parentId] ?? null : null,
    isPending: false,
  }),
}));
vi.mock('@/src/hooks/useFileUpload', () => ({
  useFileUpload: () => fileUploadState,
}));
vi.mock('@/src/hooks/useRevision', () => ({
  useRevision: () => revisionState,
}));
vi.mock('@/src/hooks/useTasks', () => ({
  useAssignableProfiles: () => profilesState,
}));
vi.mock('@/src/lib/repositories', () => ({
  repositories: repositoryState,
}));
vi.mock('@/src/components/m365/DocumentLinkPermissions', () => ({
  useDocumentLinkPermissions: () => ({
    projectCreate: () => realRole !== 'Engineer',
    projectEdit: () => realRole !== 'Engineer',
  }),
}));

let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'admin-1', org_id: 'org-1' } }),
}));

import { ToastProvider } from '@/src/components/blocks/Toast';
import { DocumentViewerProvider } from '@/src/components/documents';
import { paints, tableProbe } from '@/test/dataTableProbe';
import DocumentsTab from '../DocumentsTab';

/**
 * 120 documents. Even rows are drawings, odd rows are reports, each titled by its zero-padded
 * number. Sorted by title, page 1 holds the first 50 drawings (Drawing 001 to Drawing 099).
 * The search "Report" matches the 60 reports, so its page 1 shares no row with the unfiltered one.
 * The search "Drawing 01" matches five drawings (011 to 019). Every step before its last key
 * ("Drawing 0" matches exactly the 50 rows of page 1) keeps page 1 as it was, and the five are
 * among them.
 */
const register = (count = 120) => Array.from({ length: count }, (_, index) => {
  const number = String(index + 1).padStart(3, '0');
  const drawing = index % 2 === 0;
  return {
    id: `doc-${number}`, project_id: 'p1', code: `DOC-${number}`,
    title: `${drawing ? 'Drawing' : 'Report'} ${number}`,
    category: drawing ? 'Drawing' : 'Report',
    category_id: drawing ? 'cat-drawing' : 'cat-report',
    revision: 'A', status: 'Draft', author_id: 'admin-1', doc_date: null, org_id: 'org-1',
    file_path: null, parent_document_id: null, created_at: '2026-06-01T00:00:00Z',
  };
});

/** Four drafts. The first carries a file, so the register shows its File column. The second has none, so its cell offers the upload. */
const withFileColumn = () => register(4).map((doc, index) => (index === 0 ? { ...doc, file_path: 'org-1/p1/doc-001/plan.pdf' } : doc));

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const tabTree = (client: QueryClient) => (
  <QueryClientProvider client={client}><ToastProvider>
    <MemoryRouter>
      <DocumentViewerProvider>
        <DocumentsTab projectId="p1" />
      </DocumentViewerProvider>
    </MemoryRouter>
  </ToastProvider></QueryClientProvider>
);
const renderTab = () => render(tabTree(newClient()));

/** Flush mount-settling work so a measurement counts only what the interaction itself causes. */
async function settle() {
  for (let i = 0; i < 3; i += 1) await act(async () => {});
}

/** A phone viewport: below both the narrow (640px) and the desktop (768px) breakpoint. */
const phoneViewport = () => vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
  matches: /max-width/.test(query), media: query, onchange: null,
  addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
})));

beforeEach(() => {
  destinationState.value = { kind: 'private' };
  realRole = 'Admin';
  listState.data = register();
  listState.isPending = false;
  listState.isError = false;
  fileUploadState.progress = {};
  fileUploadState.uploadErrors = {};
  tableProbe.reset();
  pageSearches.length = 0;
});

afterEach(() => vi.unstubAllGlobals());

// 120-document fixture: the fixture's renders are the cost, not the assertions. On a loaded shared
// machine they can exceed the global 15 s without any behaviour change.
const FIXTURE_TIMEOUT = 40_000;

describe('DocumentsTab — typing in the search (#2478)', () => {
  it('a keystroke renders neither the tab nor its table; the settled search applies the filter', async () => {
    renderTab();
    const input = screen.getByLabelText(/Search documents/i);
    await settle();
    expect(screen.getByRole('checkbox', { name: 'Select Drawing 003' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Select Report 002' })).not.toBeInTheDocument();
    const before = tableProbe.renders.length;
    const searchesBefore = pageSearches.length;

    fireEvent.change(input, { target: { value: 'Report' } });
    // #2079: the search box holds the typed text, so a keystroke renders neither the tab nor its table.
    expect(pageSearches).toHaveLength(searchesBefore);
    expect(tableProbe.renders).toHaveLength(before);
    await waitFor(() => expect(document.body.textContent?.includes('Report 002')).toBe(true), { timeout: 5_000 });
    expect(pageSearches.slice(searchesBefore)).toContain('Report');

    const renders = tableProbe.renders.slice(before);
    console.info(`[perf #2478] one keystroke (120 documents, page of 50): ${JSON.stringify(paints(renders))} perRender=${JSON.stringify(renders.map((tableRender) => [tableRender.rowCount, tableRender.sameRows, tableRender.sameColumns, tableRender.rowRenders]))}`);
    // The settled search reaches the table as an interruptible router transition, which runs the filter.
    expect(renders.some((tableRender) => !tableRender.sameRows)).toBe(true);
    expect(input).toHaveValue('Report');
    expect(screen.queryByRole('checkbox', { name: 'Select Drawing 003' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select Report 002' })).toBeInTheDocument();
  }, FIXTURE_TIMEOUT);

  it('no keystroke\'s first render paints a row', async () => {
    const user = userEvent.setup();
    renderTab();
    const input = screen.getByLabelText(/Search documents/i);
    await settle();
    await user.click(input);
    await act(async () => {});

    // Typed one key at a time: a key causes no table render, or one that paints no row.
    const keys = 'Drawing 01';
    const burstStart = tableProbe.renders.length;
    const firstRenderPaints: number[] = [];
    for (const key of keys) {
      const before = tableProbe.renders.length;
      await user.type(input, key);
      firstRenderPaints.push(tableProbe.renders[before]?.rowRenders ?? 0);
      await act(async () => {});
    }

    console.info(`[perf #2478] ${keys.length} keystrokes, one at a time (120 documents, page of 50): firstRenderPaints=${JSON.stringify(firstRenderPaints)} burst=${JSON.stringify(paints(tableProbe.renders.slice(burstStart)))}`);
    expect(firstRenderPaints).toEqual(keys.split('').map(() => 0));
    expect(input).toHaveValue(keys);
    await waitFor(() => expect(screen.getAllByRole('checkbox', { name: /^Select Drawing / })).toHaveLength(5));
  }, FIXTURE_TIMEOUT);

  it('while the search narrows the register, a row that stays listed is not painted again', async () => {
    const user = userEvent.setup();
    renderTab();
    const input = screen.getByLabelText(/Search documents/i);
    await settle();
    await user.click(input);
    await act(async () => {});
    expect(screen.getAllByRole('checkbox', { name: /^Select Drawing / })).toHaveLength(50);
    const before = tableProbe.renders.length;

    await user.type(input, 'Drawing 01');
    await waitFor(() => expect(screen.getAllByRole('checkbox', { name: /^Select Drawing / })).toHaveLength(5));

    // The five matching rows were all listed before the search: they stay, forty-five rows leave,
    // and no row is painted again.
    const renders = tableProbe.renders.slice(before);
    console.info(`[perf #2478] the burst "Drawing 01" (120 documents, page of 50): ${JSON.stringify(paints(renders))}`);
    expect(paints(renders).rowsPainted).toBe(0);
    expect(screen.getAllByRole('checkbox', { name: /^Select Drawing / })).toHaveLength(5);
    expect(input).toHaveValue('Drawing 01');
  }, FIXTURE_TIMEOUT);

  it('on the phone card list, a keystroke paints no card; the settled search applies the filter', async () => {
    phoneViewport();
    renderTab();
    const input = screen.getByLabelText(/Search documents/i);
    await settle();
    expect(screen.getByTestId('dt-card-branch')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select Drawing 003' })).toBeInTheDocument();
    const before = tableProbe.renders.length;

    fireEvent.change(input, { target: { value: 'Report' } });
    expect(tableProbe.renders).toHaveLength(before);
    await waitFor(() => expect(document.body.textContent?.includes('Report 002')).toBe(true), { timeout: 5_000 });

    const renders = tableProbe.renders.slice(before);
    console.info(`[perf #2478] one keystroke on the phone card list (120 documents, page of 50): ${JSON.stringify(paints(renders))}`);
    expect(renders.some((tableRender) => !tableRender.sameRows)).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Select Report 002' })).toBeInTheDocument();
  }, FIXTURE_TIMEOUT);
});

describe('DocumentsTab — a file cell still follows its own state (#2478)', () => {
  it('shows the upload progress, then the error, of its row', async () => {
    listState.data = withFileColumn();
    const client = newClient();
    const view = render(tabTree(client));
    await settle();
    const rerender = async () => { await act(async () => { view.rerender(tabTree(client)); }); };
    expect(screen.getByRole('button', { name: 'Upload file for Report 002' })).toBeInTheDocument();

    fileUploadState.progress = { 'doc-002': 40 };
    await rerender();
    expect(screen.getByRole('progressbar', { name: 'Upload progress for Report 002' })).toHaveAttribute('aria-valuenow', '40');
    expect(screen.queryByRole('button', { name: 'Upload file for Report 002' })).not.toBeInTheDocument();

    fileUploadState.progress = {};
    fileUploadState.uploadErrors = { 'doc-002': { message: 'Storage refused the file' } };
    await rerender();
    expect(screen.getByText('Storage refused the file')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove failed upload for Report 002' })).toBeInTheDocument();
  });

  it('offers the upload only while the role may edit the document', async () => {
    // The author may attach a file to a Draft; an Engineer may not edit a document.
    realRole = 'Project Manager';
    listState.data = withFileColumn();
    const client = newClient();
    const view = render(tabTree(client));
    await settle();
    expect(screen.getByRole('button', { name: 'Upload file for Report 002' })).toBeInTheDocument();

    realRole = 'Engineer';
    await act(async () => { view.rerender(tabTree(client)); });

    expect(screen.queryByRole('button', { name: 'Upload file for Report 002' })).not.toBeInTheDocument();
  });
});
