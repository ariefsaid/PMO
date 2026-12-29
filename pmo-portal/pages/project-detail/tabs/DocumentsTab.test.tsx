import { mockDocumentRegisterPage } from '@/pages/project-detail/tabs/__tests__/mockDocumentRegisterPage';
import type { DocumentRegisterPageOptions } from '@/src/lib/db/documents';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { DocumentViewerProvider } from '@/src/components/documents';
import { AppError } from '@/src/lib/appError';
import { jobTap, resetJobTap } from '@/src/test/jobTap';

// ── Repository-seam-backed hooks are mocked; the tab is the unit under test. ──
const { listState, childDocs, mutations, fileUploadState, revisionState, repositoryState, profilesState, pagingState } = vi.hoisted(() => ({
  pagingState: { useRealHook: false },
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
    discard: { mutateAsync: vi.fn(), isPending: false },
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
    document: { getSignedUrl: vi.fn(), listRegisterPage: vi.fn() },
  },
  profilesState: {
    data: [
      { id: 'pm-1', full_name: 'Morgan PM' },
      { id: 'pm-2', full_name: 'Casey PM' },
      { id: 'admin-1', full_name: 'Avery Admin' },
    ],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
}));

const refresh = vi.hoisted(() => vi.fn());
const destinationState = vi.hoisted(() => ({ value: { kind: 'private' } as { kind: 'private' | 'microsoft' | 'unknown' } }));
const categoryState = vi.hoisted(() => ({ offered: null as null | Array<{ id: string; name: string; is_system: boolean; sort_order: number; archived_at: null; roles: string[] }> }));
vi.mock('@/src/hooks/useDocumentCategories', async () => {
  const { SYSTEM_CATEGORIES } = await import('./__tests__/categoryFixtures');
  return { useViewableCategories: () => categoryState.offered ?? SYSTEM_CATEGORIES };
});
vi.mock('@/src/hooks/useUploadDestination', async (orig) => ({
  ...(await orig<typeof import('@/src/hooks/useUploadDestination')>()),
  useUploadDestination: () => destinationState.value,
}));

const listChildren = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/m365/graphClient', async (orig) => ({
  ...(await orig<typeof import('@/src/lib/m365/graphClient')>()),
  listChildren: (...args: unknown[]) => listChildren(...args),
}));

vi.mock('@/src/hooks/useDocuments', async (importOriginal) => {
  const actualDocumentsHook = await importOriginal<typeof import('@/src/hooks/useDocuments')>();
  return {
    useDocumentRegisterPage: (projectId: string, options: DocumentRegisterPageOptions) => pagingState.useRealHook
      ? actualDocumentsHook.useDocumentRegisterPage(projectId, options)
      : mockDocumentRegisterPage(listState, options),
    useDocuments: () => listState,
    useDocumentMutations: () => ({ ...mutations, refresh }),
    useChildDocument: (parentId: string | null) => ({
      data: parentId ? childDocs[parentId] ?? null : null,
      isPending: false,
    }),
  };
});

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
    projectCreate: () => allowMicrosoftLink && realRole !== 'Engineer',
    projectEdit: () => realRole !== 'Engineer',
  }),
}));

// usePermission reads the REAL JWT role; the SoD also reads the current user id.
let realRole: Role = 'Admin';
let currentUserId = 'admin-1';
let allowMicrosoftLink = true;
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: currentUserId, org_id: 'org-1' } }),
}));

import DocumentsTab from './DocumentsTab';
import { findToastAnnouncement, queryToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';
import { chooseAddOption, addOptionLabels, addDocumentControl } from './__tests__/addDocumentMenu';
// The register mounts RecordFolderAction, which reads the query cache (#1020).
const testQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const RouteSearch = () => <output data-testid="route-search">{useLocation().search}</output>;
const RoutePath = () => <div data-testid="route-path">{useLocation().pathname}</div>;
const RouteBack = () => {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>Navigate back</button>;
};

// d1 Draft (authored by pm-1), d2 Issued (authored by pm-1, awaiting approval),
// d3 Approved (authored by admin-1), d4 Rejected (authored by pm-1).
const seed = [
  { id: 'd1', project_id: 'p1', code: 'DOC-001', category: 'Drawing', title: 'Site Plan', revision: 'A', status: 'Draft', author_id: 'pm-1', doc_date: '2026-06-01', org_id: 'org-1', file_path: null, parent_document_id: null, created_at: '2026-06-01T00:00:00Z' },
  { id: 'd2', project_id: 'p1', code: 'DOC-002', category: 'Specification', title: 'Steel Spec', revision: 'B', status: 'Issued', author_id: 'pm-1', doc_date: '2026-06-02', org_id: 'org-1', file_path: 'org-1/p1/d2/steel-spec-rev-b.pdf', parent_document_id: null, created_at: '2026-06-02T00:00:00Z' },
  { id: 'd3', project_id: 'p1', code: 'DOC-003', category: 'Report', title: 'Survey Report', revision: 'A', status: 'Approved', author_id: 'admin-1', doc_date: null, org_id: 'org-1', file_path: 'org-1/p1/d3/survey-report-rev-a.pdf', parent_document_id: null, created_at: '2026-06-03T00:00:00Z' },
  { id: 'd4', project_id: 'p1', code: null, category: 'Transmittal', title: 'Cover Note', revision: null, status: 'Rejected', author_id: 'pm-1', doc_date: null, org_id: 'org-1', file_path: null, parent_document_id: null, created_at: '2026-06-04T00:00:00Z' },
  { id: 'd5', project_id: 'p1', code: 'RPT-003', category: 'Report', title: 'Structural calculation report', revision: 'A', status: 'Superseded', author_id: 'pm-1', doc_date: '2026-04-20', org_id: 'org-1', file_path: 'org-1/p1/d5/structural-calc-rev-a.pdf', parent_document_id: null, created_at: '2026-04-20T00:00:00Z' },
  { id: 'd6', project_id: 'p1', code: 'RPT-003', category: 'Report', title: 'Structural calculation report', revision: 'B', status: 'Issued', author_id: 'pm-2', doc_date: '2026-05-20', org_id: 'org-1', file_path: 'org-1/p1/d6/structural-calc-rev-b.pdf', parent_document_id: 'd5', created_at: '2026-05-20T00:00:00Z' },
].map((d) => ({ ...d, category_id: `cat-${d.category.toLowerCase()}` }));

const linkedFolder = {
  ...seed[0],
  id: 'folder-1',
  title: 'Reference set',
  category: 'Reference',
  code: null,
  revision: null,
  source: 'onedrive',
  ms_drive_id: 'drive-1',
  ms_item_id: 'folder-1',
  ms_web_url: 'https://tenant.sharepoint.com/sites/project/ReferenceSet',
  ms_item_name: 'Reference set',
  ms_item_kind: 'folder',
  ms_linked_by: 'pm-1',
  ms_linked_at: '2026-06-01T00:00:00Z',
};

const linkedApprovedFile = {
  ...seed[2],
  source: 'onedrive',
  file_path: null,
  ms_drive_id: 'drive-1',
  ms_item_id: 'file-1',
  ms_web_url: 'https://tenant.sharepoint.com/sites/project/ApprovedDrawing.pdf',
  ms_item_name: 'ApprovedDrawing.pdf',
  ms_item_kind: 'file',
  ms_linked_by: 'admin-1',
  ms_linked_at: '2026-06-03T00:00:00Z',
  ms_version_id_at_issue: 'version-23',
  ms_content_tag_at_issue: 'etag-23',
  ms_drift_state: 'clean',
  ms_last_verified_at: '2026-06-03T00:00:00Z',
};

/** The register row of one revision of a document (the latest revision is listed first). */
const revisionRow = (title: string, revision: string): HTMLElement => {
  const row = screen.getAllByText(title)
    .map((el) => el.closest('tr'))
    .find((tr) => tr && within(tr).queryByText(new RegExp(`· Rev ${revision}$`)));
  if (!row) throw new Error(`No row for ${title} Rev ${revision}`);
  return row;
};

const withDocumentCount = (count: number) => [
  ...seed,
  ...Array.from({ length: Math.max(0, count - seed.length) }, (_, index) => ({
    ...seed[0],
    id: `extra-${index + 1}`,
    code: `DOC-EXTRA-${index + 1}`,
    title: `Additional Document ${index + 1}`,
    parent_document_id: null,
  })),
];

const renderTab = (role: Role = 'Admin', uid = 'admin-1', initialEntry = '/', showBack = false, onCountChange?: (count: number | null) => void) => {
  realRole = role;
  currentUserId = uid;
  return render(
    <QueryClientProvider client={testQueryClient}><ToastProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <RouteSearch />
        <RoutePath />
        {showBack && <RouteBack />}
        <DocumentViewerProvider><DocumentsTab projectId="p1" onCountChange={onCountChange} /></DocumentViewerProvider>
      </MemoryRouter>
    </ToastProvider></QueryClientProvider>,
  );
};

beforeEach(() => {
  pagingState.useRealHook = false;
  testQueryClient.clear();
  destinationState.value = { kind: 'private' };
  listState.data = seed;
  listState.isPending = false;
  listState.isError = false;
  listState.refetch.mockClear();
  Object.values(mutations).forEach((m) => {
    m.mutateAsync.mockReset();
    m.mutateAsync.mockResolvedValue(undefined);
    m.isPending = false;
  });
  Object.keys(childDocs).forEach((key) => delete childDocs[key]);
  childDocs.d5 = seed[5];
  fileUploadState.upload.mutate.mockReset();
  fileUploadState.upload.mutateAsync.mockReset();
  fileUploadState.upload.mutateAsync.mockResolvedValue(undefined);
  fileUploadState.cancelUpload.mockReset();
  fileUploadState.clearUploadError.mockReset();
  fileUploadState.progress = {};
  fileUploadState.uploadErrors = {};
  revisionState.createRevision.mutate.mockReset();
  revisionState.createRevision.mutateAsync.mockReset();
  revisionState.createRevision.isPending = false;
  repositoryState.document.getSignedUrl.mockReset();
  repositoryState.document.getSignedUrl.mockResolvedValue('https://signed.example.com/file');
  profilesState.isPending = false;
  profilesState.isError = false;
  profilesState.refetch.mockReset();
  realRole = 'Admin';
  currentUserId = 'admin-1';
  allowMicrosoftLink = true;
});

describe('DocumentsTab — register rows (AC-DOC-001)', () => {
  it('T8 renders inside the list page template, with the drawer still available', () => {
    renderTab();
    // The tab strip already names the tab: the register card carries the one title, not a second page header.
    expect(screen.queryByTestId('list-page-header')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Document register' })).toBeInTheDocument();
    expect(screen.getByTestId('documents-register-assembly')).toBeInTheDocument();
  });

  it('reports the loaded document register count from its existing query', () => {
    const onCountChange = vi.fn();
    renderTab('Admin', 'admin-1', '/', false, onCountChange);
    expect(onCountChange).toHaveBeenCalledWith(seed.length);
  });

  it('AC-DOC-001: renders the seeded document rows with code + title + status', () => {
    renderTab();
    expect(screen.getByText('Site Plan')).toBeInTheDocument();
    expect(screen.getByText('Steel Spec')).toBeInTheDocument();
    expect(screen.getByText(/DOC-001/)).toBeInTheDocument();
    // status pills present
    expect(screen.getAllByText('Draft').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Issued').length).toBeGreaterThan(0);
  });

  it('SP-6 shows the File column only when the current document view includes a file', async () => {
    renderTab();
    expect(screen.getByRole('columnheader', { name: 'File' })).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Filter by category'), 'Drawing');
    expect(screen.queryByRole('columnheader', { name: 'File' })).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Filter by category'), 'Specification');
    expect(screen.getByRole('columnheader', { name: 'File' })).toBeInTheDocument();
  });

  it('AC-DOC-001: search filters rows by title/code', async () => {
    listState.data = withDocumentCount(11);
    renderTab();
    await userEvent.type(screen.getByLabelText(/Search documents/i), 'steel');
    await waitFor(() => expect(screen.queryByText('Site Plan')).not.toBeInTheDocument());
    expect(screen.getByText('Steel Spec')).toBeInTheDocument();
  });

  it('one search field finds a document by name, number, category, status or revision; the action banner stays honest', async () => {
    const view = renderTab();
    expect(screen.queryByText(/documents need action/i)).not.toBeInTheDocument();
    const search = screen.getByLabelText(/Search documents/i);
    for (const [query, found, absent] of [
      ['steel', 'Steel Spec', 'Site Plan'],
      ['DOC-003', 'Survey Report', 'Steel Spec'],
      ['transmittal', 'Cover Note', 'Site Plan'],
      ['rejected', 'Cover Note', 'Steel Spec'],
      ['Rev B', 'Steel Spec', 'Site Plan'],
    ] as const) {
      fireEvent.change(search, { target: { value: query } });
      await waitFor(() => expect(screen.getByTestId('route-search')).toHaveTextContent(`q=${query.replace(' ', '+')}`));
      await waitFor(() => expect(screen.getAllByText(found).length, query).toBeGreaterThan(0));
      expect(screen.queryByText(absent), query).not.toBeInTheDocument();
    }
    view.unmount();
    // Owner ruling 15 Nov: the search box is always shown, in the toolbar, whatever the count.
    for (const count of [0, 1, 11]) {
      listState.data = withDocumentCount(count);
      const counted = renderTab();
      const toolbar = screen.getByTestId('documents-register-toolbar');
      expect(within(toolbar).getByLabelText(/Search documents/i), `${count} documents`).toBeInTheDocument();
      counted.unmount();
    }
    listState.data = withDocumentCount(11);
    renderTab();
    // SUB-E: the toolbar shows search but no "N documents" count restating the table.
    expect(screen.queryByTestId('documents-count')).toBeNull();
    expect(screen.queryByText(/^\d+ documents?$/)).toBeNull();
  });

  it('C4: an owner whose name is not visible is left blank, never "Name unavailable"', () => {
    listState.data = [{ ...seed[0], author_id: 'someone-hidden' }];
    renderTab();
    expect(screen.queryByText(/Name unavailable/)).not.toBeInTheDocument();
  });

  it('AC-1402: category, status, and source filters narrow the register', async () => {
    renderTab();
    await userEvent.selectOptions(screen.getByLabelText('Filter by category'), 'Drawing');
    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), 'Draft');
    await userEvent.selectOptions(screen.getByLabelText('Filter by source'), 'upload');
    expect(screen.getByText('Site Plan')).toBeInTheDocument();
    expect(screen.queryByText('Steel Spec')).not.toBeInTheDocument();
  });

  it('keeps a category found only beyond the first page available to filter', async () => {
    listState.data = [
      ...withDocumentCount(50),
      { ...seed[0], id: 'tail-doc', title: 'ZZZ Tail Document', category: 'Tail-only', category_id: 'cat-tail' },
    ];
    renderTab();
    expect(screen.queryByText('ZZZ Tail Document')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Filter by category'), 'Tail-only');
    expect(screen.getByText('ZZZ Tail Document')).toBeInTheDocument();
  });
});

describe('DocumentsTab — register views and selection', () => {
  it('AC-1402: switches to grouped documents and stores the view in URL state', async () => {
    renderTab();
    const grouped = screen.getByRole('button', { name: 'Grouped' });
    await userEvent.click(grouped);

    expect(grouped).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('route-search')).toHaveTextContent('documentsView=grouped');
    expect(screen.getByRole('button', { name: /^Drawing\s*1$/ })).toBeInTheDocument();
    expect(screen.getByText('Site Plan')).toBeInTheDocument();
  });

  it('AC-1402: document drawer uses ?open for deep links and browser back', async () => {
    renderTab('Admin', 'admin-1', '/projects/p1?documentsView=grouped', true);
    await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
    expect(screen.getByTestId('route-search')).toHaveTextContent('open=d1');
    expect(screen.getByRole('dialog', { name: 'Site Plan' })).toBeInTheDocument();

    // The modal drawer hides the page behind it from AT, so reach the harness's back control as the browser button would.
    await userEvent.click(screen.getByText('Navigate back'));
    await waitFor(() => expect(screen.getByTestId('route-search')).not.toHaveTextContent('open='));
    expect(screen.queryByRole('dialog', { name: 'Site Plan' })).not.toBeInTheDocument();
  });

  it('AC-1402: a shared ?open document link restores its detail view', () => {
    renderTab('Admin', 'admin-1', '/projects/p1?open=d1');
    expect(screen.getByRole('dialog', { name: 'Site Plan' })).toBeInTheDocument();
  });

  it('C4: the document drawer leaves out empty fields and reads the date as a date, never a raw "—" or ISO string', () => {
    renderTab('Admin', 'admin-1', '/projects/p1?open=d4');
    const drawer = screen.getByRole('dialog', { name: 'Cover Note' });
    expect(within(drawer).queryByText('Code')).toBeNull();
    expect(within(drawer).queryByText('Document date')).toBeNull();
    expect(within(drawer).queryByText('File')).toBeNull();
    expect(within(drawer).queryByText('—')).toBeNull();
  });

  it('C4: a dated document reads its date formatted in the drawer', () => {
    renderTab('Admin', 'admin-1', '/projects/p1?open=d2');
    const drawer = screen.getByRole('dialog', { name: 'Steel Spec' });
    expect(within(drawer).getByText('Document date')).toBeInTheDocument();
    expect(within(drawer).queryByText('2026-06-02')).toBeNull();
  });

  it('AC-1402: selecting rows reveals bulk actions and limits actions to selected documents', async () => {
    renderTab();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Steel Spec' }));

    expect(screen.getByText('1 selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Export register' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Change status' })).toBeEnabled();
  });

  it('AC-1402: offers only status changes allowed for every selected document', async () => {
    listState.data = [seed[0], { ...seed[0], id: 'd7', code: 'DOC-007', title: 'Field Notes' }];
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Site Plan' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Field Notes' }));

    await userEvent.click(screen.getByRole('button', { name: 'Change status' }));
    const statusSelect = screen.getByLabelText('Change status');
    expect(within(statusSelect).getByRole('option', { name: 'Issue' })).toBeInTheDocument();
    expect(within(statusSelect).queryByRole('option', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('AC-1402: confirms and applies a bulk status transition to selected documents', async () => {
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Site Plan' }));
    await userEvent.click(screen.getByRole('button', { name: 'Change status' }));
    await userEvent.selectOptions(screen.getByLabelText('Change status'), 'Issued');
    await userEvent.click(screen.getByRole('button', { name: 'Review change' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm status change' }));

    await waitFor(() => expect(mutations.bulkTransition.mutateAsync).toHaveBeenCalledWith({ id: 'd1', status: 'Issued' }));
  });

  it('#2112 applies a bulk status change concurrently and refetches the register once', async () => {
    listState.data = [seed[0], { ...seed[0], id: 'd7', code: 'DOC-007', title: 'Field Notes' }];
    refresh.mockClear();
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    mutations.bulkTransition.mutateAsync.mockImplementation(async ({ id }: { id: string }) => { started.push(id); await gate; });
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Site Plan' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Field Notes' }));
    await userEvent.click(screen.getByRole('button', { name: 'Change status' }));
    await userEvent.selectOptions(screen.getByLabelText('Change status'), 'Issued');
    await userEvent.click(screen.getByRole('button', { name: 'Review change' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm status change' }));
    await waitFor(() => expect(started).toEqual(['d1', 'd7']));
    expect(refresh).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    mutations.bulkTransition.mutateAsync.mockReset();
  });

  it('#2112 keeps at most five bulk status writes in flight at once', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ...seed[0], id: `m${i}`, code: `DOC-M${i}`, title: `Bulk Doc ${i}` }));
    listState.data = many;
    let inFlight = 0; let maxInFlight = 0; let done = 0;
    mutations.bulkTransition.mutateAsync.mockImplementation(async () => {
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--; done++;
    });
    renderTab('Admin', 'admin-1');
    for (let i = 0; i < 8; i++) await userEvent.click(screen.getByRole('checkbox', { name: `Select Bulk Doc ${i}` }));
    await userEvent.click(screen.getByRole('button', { name: 'Change status' }));
    await userEvent.selectOptions(screen.getByLabelText('Change status'), 'Issued');
    await userEvent.click(screen.getByRole('button', { name: 'Review change' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm status change' }));
    await waitFor(() => expect(done).toBe(8));
    expect(maxInFlight).toBe(5);
    mutations.bulkTransition.mutateAsync.mockReset();
  });

  it('F2-28 keeps failed rows selected and names them in the open bulk confirmation', async () => {
    listState.data = [seed[0], { ...seed[0], id: 'd7', code: 'DOC-007', title: 'Field Notes' }];
    mutations.bulkTransition.mutateAsync
      .mockImplementationOnce(async ({ id }: { id: string }) => {
        if (id === 'd1') throw Object.assign(new Error('permission denied'), { code: '42501' });
      });
    renderTab('Admin', 'admin-1');
    const sitePlan = screen.getByRole('checkbox', { name: 'Select Site Plan' });
    const fieldNotes = screen.getByRole('checkbox', { name: 'Select Field Notes' });
    await userEvent.click(sitePlan);
    await userEvent.click(fieldNotes);
    await userEvent.click(screen.getByRole('button', { name: 'Change status' }));
    await userEvent.selectOptions(screen.getByLabelText('Change status'), 'Issued');
    await userEvent.click(screen.getByRole('button', { name: 'Review change' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm status change' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Site Plan');
    expect(sitePlan).toBeChecked();
    expect(fieldNotes).not.toBeChecked();
    expect(within(dialog).getByText(/Updated 1 document/i)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm status change' }));
    await waitFor(() => expect(mutations.bulkTransition.mutateAsync).toHaveBeenCalledTimes(3));
    expect(mutations.bulkTransition.mutateAsync).toHaveBeenLastCalledWith({ id: 'd1', status: 'Issued' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sitePlan).not.toBeChecked();
  });

  it('AC-1402: bulk Download and Export register use only the selected document', async () => {
    const originalCreateUrlDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const originalRevokeUrlDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    const createUrl = vi.fn(() => 'blob:documents-export');
    const revokeUrl = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createUrl });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeUrl });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      renderTab('Admin', 'admin-1');
      await userEvent.click(screen.getByRole('checkbox', { name: 'Select Steel Spec' }));
      await userEvent.click(screen.getByRole('button', { name: 'Download' }));
      await waitFor(() => expect(repositoryState.document.getSignedUrl).toHaveBeenCalledWith(
        'org-1/p1/d2/steel-spec-rev-b.pdf',
        { download: true },
      ));
      await userEvent.click(screen.getByRole('button', { name: 'Export register' }));

      expect(createUrl).toHaveBeenCalledOnce();
      expect(revokeUrl).toHaveBeenCalledWith('blob:documents-export');
      expect(anchorClick).toHaveBeenCalled();
    } finally {
      if (originalCreateUrlDescriptor) Object.defineProperty(URL, 'createObjectURL', originalCreateUrlDescriptor);
      else delete (URL as unknown as { createObjectURL?: unknown }).createObjectURL;
      if (originalRevokeUrlDescriptor) Object.defineProperty(URL, 'revokeObjectURL', originalRevokeUrlDescriptor);
      else delete (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL;
      anchorClick.mockRestore();
    }
  });
});

describe('DocumentsTab — states', () => {
  it('AC-DOC-001: loading skeleton while pending', () => {
    listState.isPending = true;
    renderTab();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
  });

  it('AC-DOC-001: error state with retry', async () => {
    listState.isError = true;
    renderTab();
    const retry = screen.getByRole('button', { name: /Retry/i });
    await userEvent.click(retry);
    expect(listState.refetch).toHaveBeenCalled();
  });

  it('AC-DOC-001 (SUB-E): empty state shows the header Add document action once, not a second one', () => {
    listState.data = [];
    renderTab('Admin');
    expect(screen.getByText(/No documents yet/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Add document/i })).toHaveLength(1);
  });
});

describe('DocumentsTab — file upload integration copy (AC-DOC-085)', () => {
  it('AC-DOC-085 (SUB-E): the restating subtitle is gone and fake attach buttons stay absent', () => {
    renderTab('Admin');
    expect(screen.queryByRole('button', { name: /Attach file/i })).toBeNull();
    expect(screen.queryByText(/Drawings, specifications, and transmittals for this project/i)).toBeNull();
  });
});

describe('DocumentsTab — RBAC affordance gating (AC-DOC-007)', () => {
  it('AC-DOC-007: Admin sees Add document + row Edit + Delete', async () => {
    renderTab('Admin');
    expect(screen.getByRole('button', { name: /Add document/i })).toBeInTheDocument();
    await userEvent.click(
      within(screen.getByText('Site Plan').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    expect(await screen.findByRole('menuitem', { name: /Edit/i })).toBeInTheDocument();
    expect(await screen.findByRole('menuitem', { name: /Delete/i })).toBeInTheDocument();
  });

  it('AC-DOC-007: a PM who AUTHORED the doc sees Add document + Edit but NOT Delete (Admin-only)', async () => {
    // A-7 author rule (rbac-visibility §H): Edit is author-scoped. "Site Plan" is authored by
    // pm-1, so the PM editing it must BE pm-1 — a different PM (pm-2) would NOT see Edit.
    renderTab('Project Manager', 'pm-1');
    expect(screen.getByRole('button', { name: /Add document/i })).toBeInTheDocument();
    await userEvent.click(
      within(screen.getByText('Site Plan').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    expect(await screen.findByRole('menuitem', { name: /Edit/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Delete/i })).not.toBeInTheDocument();
  });

  it('AC-DOC-007: Finance can create and review documents but cannot delete them', async () => {
    renderTab('Finance', 'finance-1');
    expect(screen.getByRole('button', { name: /Add document/i })).toBeInTheDocument();
    await userEvent.click(within(screen.getByText('Steel Spec').closest('tr')!).getByRole('button', { name: /Row actions/i }));
    expect(await screen.findByRole('menuitem', { name: /Approve/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /^Delete$/i })).not.toBeInTheDocument();
  });

  it('AC-DOC-007 / A-7: a NON-author PM does NOT see Edit on someone else’s document', async () => {
    // pm-2 opens "Site Plan" (authored by pm-1) → no Edit (author rule). The row may still hold
    // status actions, but the metadata Edit is hidden for a non-author.
    renderTab('Project Manager', 'pm-2');
    await userEvent.click(
      within(screen.getByText('Site Plan').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    expect(screen.queryByRole('menuitem', { name: /^Edit$/i })).not.toBeInTheDocument();
  });

  it('AC-DOC-007: Engineer is read-only — no Add, edit, delete, or money columns', async () => {
    renderTab('Engineer', 'eng-1');
    expect(screen.queryByRole('button', { name: /Add document/i })).not.toBeInTheDocument();
    // D13: the deferred upload is signposted by copy, never by a dead disabled "Attach file" button.
    expect(screen.queryByRole('button', { name: /attach file/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Row actions/i }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('columnheader', { name: /Budget|Cost|Value/i })).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByText('Site Plan').closest('tr')!).getByRole('button', { name: /Row actions/i }));
    expect(screen.queryByRole('menuitem', { name: /^Edit$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /^Delete$/i })).not.toBeInTheDocument();
  });
});

describe('DocumentsTab — create / edit metadata form (AC-DOC-003 / AC-DOC-004)', () => {
  it('explains a partial document save and lets the user retry the category move', async () => {
    mutations.update.mutateAsync.mockRejectedValueOnce(new AppError('Partial save', 'DOCUMENT_REFILE_PARTIAL')).mockResolvedValue(undefined);
    renderTab('Admin');
    await userEvent.click(within(screen.getByText('Site Plan').closest('tr')!).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Edit/i }));
    await userEvent.selectOptions(within(screen.getByRole('dialog')).getByLabelText(/^Category/i), 'Specification');
    await userEvent.click(screen.getByRole('button', { name: /^Save document$/i }));
    expect(await screen.findByText('Document details saved. The category could not be changed. Retry to finish the move.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Save document$/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
  it('asks to discard a typed title when document categories arrive later', async () => {
    categoryState.offered = [];
    renderTab('Admin');
    await chooseAddOption(userEvent, 'Upload a document');
    await userEvent.type(screen.getByLabelText(/^Title/i), 'Draft');
    categoryState.offered = [{ id: 'cat-report', name: 'Report', is_system: true, sort_order: 0, archived_at: null, roles: [] }];
    await userEvent.type(screen.getByLabelText(/^Title/i), 'x');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Discard');
    categoryState.offered = null;
  });
  it('AC-DOC-003: Add document opens the modal; a blank required title keeps submit disabled (F8 readiness)', async () => {
    renderTab('Admin');
    await chooseAddOption(userEvent, 'Upload a document');
    const dialog = screen.getByRole('dialog');
    // F8 (AC-IXD-FORM-F8): the blank required title disables submit (category defaults
    // to a value), so the user cannot silently submit a blank document and no create fires.
    const submit = within(dialog).getByRole('button', { name: /^Add document$/i });
    expect(submit).toBeDisabled();
    await userEvent.click(submit);
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-DOC-003: a valid create submits the metadata fields to the mutation', async () => {
    renderTab('Admin');
    await chooseAddOption(userEvent, 'Upload a document');
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Title/i), 'Foundation Drawing');
    await userEvent.type(within(dialog).getByLabelText(/^Code/i), 'DOC-010');
    await userEvent.selectOptions(within(dialog).getByLabelText(/Category/i), 'Drawing');
    await userEvent.type(within(dialog).getByLabelText(/Revision/i), 'A');
    await userEvent.click(within(dialog).getByRole('button', { name: /^Add document$/i }));
    await waitFor(() =>
      expect(mutations.create.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Foundation Drawing', code: 'DOC-010', category: 'Drawing', revision: 'A' }),
      ),
    );
  });

  it('#3124: a file picked in the add form is stored on the new row in the same step', async () => {
    mutations.create.mutateAsync.mockResolvedValueOnce({ id: 'new-1' });
    fileUploadState.upload.mutateAsync.mockClear();
    renderTab('Admin');
    await chooseAddOption(userEvent, 'Upload a document');
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Title/i), 'Foundation Drawing');
    const file = new File(['%PDF'], 'found.pdf', { type: 'application/pdf' });
    await userEvent.upload(within(dialog).getByLabelText('File'), file);
    await userEvent.click(within(dialog).getByRole('button', { name: /^Add document$/i }));
    await waitFor(() => expect(fileUploadState.upload.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ docId: 'new-1', file, destination: 'private' })));
  });

  it('#3124: a file type that is not allowed is refused in the form and nothing is uploaded', async () => {
    fileUploadState.upload.mutateAsync.mockClear();
    renderTab('Admin');
    await chooseAddOption(userEvent, 'Upload a document');
    const dialog = screen.getByRole('dialog');
    await userEvent.upload(within(dialog).getByLabelText('File'), new File(['x'], 'run.exe', { type: 'application/octet-stream' }), { applyAccept: false });
    expect(await within(dialog).findByText(/File type not allowed/)).toBeInTheDocument();
    expect(within(dialog).queryByText('run.exe')).not.toBeInTheDocument();
    expect(within(dialog).getByText('No file chosen')).toBeInTheDocument();
    expect(fileUploadState.upload.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-DCV-018: the create form offers only the categories the caller may see and files by category id', async () => {
    categoryState.offered = [
      { id: 'cat-drawing', name: 'Drawing', is_system: true, sort_order: 10, archived_at: null, roles: ['Finance'] },
      { id: 'cat-invoice', name: 'Invoice', is_system: false, sort_order: 20, archived_at: null, roles: ['Finance'] },
    ];
    try {
      renderTab('Finance', 'fin-1');
      await chooseAddOption(userEvent, 'Upload a document');
      const dialog = screen.getByRole('dialog');
      const select = within(dialog).getByLabelText(/Category/i);
      expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Drawing', 'Invoice']);
      expect(within(select).queryByRole('option', { name: 'Specification' })).not.toBeInTheDocument();
      await userEvent.type(within(dialog).getByLabelText(/Title/i), 'Pay claim 7');
      await userEvent.selectOptions(select, 'Invoice');
      await userEvent.click(within(dialog).getByRole('button', { name: /^Add document$/i }));
      await waitFor(() =>
        expect(mutations.create.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ title: 'Pay claim 7', category_id: 'cat-invoice' })),
      );
    } finally {
      categoryState.offered = null;
    }
  });

  it('AC-DCV-018: a project whose documents are all hidden shows the ordinary empty state, with no hidden-count text', async () => {
    listState.data = [];
    renderTab('Engineer', 'eng-1');
    expect(screen.queryByText(/hidden|restricted|withheld|locked|not visible/i)).not.toBeInTheDocument();
    expect(screen.getByText(/No documents yet|no documents/i)).toBeInTheDocument();
  });

  it('AC-DOC-003: a create rejected by RLS (42501) surfaces a classified warning toast', async () => {
    mutations.create.mutateAsync.mockRejectedValue(new AppError('not permitted', '42501'));
    renderTab('Admin');
    await chooseAddOption(userEvent, 'Upload a document');
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Title/i), 'Blocked Doc');
    await userEvent.selectOptions(within(dialog).getByLabelText(/Category/i), 'Drawing');
    await userEvent.click(within(dialog).getByRole('button', { name: /^Add document$/i }));
    const toast = await findToastAnnouncement('alert', /don't have permission/i);
    expect(toast).toHaveTextContent(/don't have permission/i);
  });

  it('AC-DCV-012: an unchanged category is not a re-file; a changed one moves the whole lineage after the edit', async () => {
    renderTab('Admin');
    await userEvent.click(within(screen.getByRole('button', { name: 'View Site Plan' }).closest('tr')!).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Edit/i }));
    await userEvent.type(screen.getByLabelText(/Title/i), ' v2');
    await userEvent.click(screen.getByRole('button', { name: /^Save document$/i }));
    await waitFor(() => expect(mutations.update.mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutations.update.mutateAsync.mock.calls[0][0]).not.toHaveProperty('refileTo');

    mutations.update.mutateAsync.mockClear();
    await userEvent.click(within(screen.getByRole('button', { name: 'View Site Plan' }).closest('tr')!).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Edit/i }));
    await userEvent.selectOptions(within(screen.getByRole('dialog')).getByLabelText(/Category/i), 'Specification');
    await userEvent.click(screen.getByRole('button', { name: /^Save document$/i }));
    await waitFor(() => expect(mutations.update.mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutations.update.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'd1', refileTo: 'cat-specification', input: expect.objectContaining({ category: 'Drawing' }) }),
    );
  });

  it('AC-DOC-004: Edit pre-fills the row and submits an update', async () => {
    renderTab('Admin');
    await userEvent.click(
      within(screen.getByText('Site Plan').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: /Edit/i }));
    const titleInput = screen.getByLabelText(/Title/i) as HTMLInputElement;
    expect(titleInput.value).toBe('Site Plan');
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, 'Site Plan v2');
    await userEvent.click(screen.getByRole('button', { name: /^Save document$/i }));
    await waitFor(() =>
      expect(mutations.update.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'd1', input: expect.objectContaining({ title: 'Site Plan v2' }) }),
      ),
    );
  });
});

describe('DocumentsTab — a refused file pick says why (#3152)', () => {
  it('#3152: a pick on a document that can no longer take a file says why and uploads nothing', async () => {
    renderTab('Admin', 'admin-1');
    const fileInput = screen.getByTestId('file-input') as HTMLInputElement;
    const file = new File(['x'], 'drawing.pdf', { type: 'application/pdf' });
    await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Upload file for Site Plan/i }));
    // the document left Draft while the OS chooser was open
    listState.data = seed.map((doc) => (doc.id === 'd1' ? { ...doc, status: 'Issued' } : doc));
    await userEvent.click(screen.getByRole('button', { name: 'Close' })); // any re-render picks up the new status
    await userEvent.upload(fileInput, file);
    expect(fileUploadState.upload.mutateAsync).not.toHaveBeenCalled();
    expect(await findToastAnnouncement('alert', /can no longer take one/)).toBeTruthy();
  });

  it('#3152/#3487: with the destination unknown, the add form refuses the file out loud and creates nothing', async () => {
    mutations.create.mutateAsync.mockResolvedValueOnce({ id: 'new-1' });
    fileUploadState.upload.mutateAsync.mockClear();
    destinationState.value = { kind: 'unknown' }; // the settings read failed before the create
    renderTab('Admin');
    await chooseAddOption(userEvent, 'Upload a document');
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Title/i), 'Foundation Drawing');
    const file = new File(['%PDF'], 'found.pdf', { type: 'application/pdf' });
    await userEvent.upload(within(dialog).getByLabelText('File'), file);
    await userEvent.click(within(dialog).getByRole('button', { name: /^Add document$/i }));
    // #3487: the file is refused out loud BEFORE any row exists, so no empty Draft is left behind
    expect(await findToastAnnouncement('alert', /Could not tell where to store files yet/)).toBeTruthy();
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
    expect(fileUploadState.upload.mutateAsync).not.toHaveBeenCalled();
    // Q2: the dialog stays open with the refusal, and no "Document added" success is announced
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(queryToastAnnouncement('status', /Document added/)).toBeNull();
  });

  it('Q2: an attach that fails after the create keeps the dialog open and never announces "Document added"', async () => {
    mutations.create.mutateAsync.mockResolvedValueOnce({ id: 'new-1' });
    fileUploadState.upload.mutateAsync.mockRejectedValueOnce(new AppError('storage unreachable', 'NETWORK'));
    renderTab('Admin');
    await chooseAddOption(userEvent, 'Upload a document');
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Title/i), 'Foundation Drawing');
    await userEvent.upload(within(dialog).getByLabelText('File'), new File(['%PDF'], 'found.pdf', { type: 'application/pdf' }));
    await userEvent.click(within(dialog).getByRole('button', { name: /^Add document$/i }));
    await waitFor(() => expect(fileUploadState.upload.mutateAsync).toHaveBeenCalled());
    // F3: the upload failed, so the entry it made was taken away: this must not read as a success
    expect(queryToastAnnouncement('status', /Document added/)).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('#3487: after a failed attach, a retry uploads to the same entry and creates no second row', async () => {
    allowMicrosoftLink = false;
    mutations.create.mutateAsync.mockReset().mockResolvedValue({ id: 'new-1' });
    // F3: this is the path that remains when the database refuses to remove the created entry.
    mutations.discard.mutateAsync.mockRejectedValueOnce(new AppError('permission denied', '42501'));
    fileUploadState.upload.mutateAsync.mockReset()
      .mockRejectedValueOnce(new AppError('storage unreachable', 'NETWORK'))
      .mockResolvedValueOnce(undefined);
    renderTab('Finance');
    await chooseAddOption(userEvent, 'Upload a document');
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Title/i), 'Foundation Drawing');
    await userEvent.upload(within(dialog).getByLabelText('File'), new File(['%PDF'], 'found.pdf', { type: 'application/pdf' }));
    await userEvent.click(within(dialog).getByRole('button', { name: /^Add document$/i }));
    expect(await findToastAnnouncement('alert', /saved without its file/)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: /^Add document$/i }));
    await waitFor(() => expect(fileUploadState.upload.mutateAsync).toHaveBeenCalledTimes(2));
    expect(fileUploadState.upload.mutateAsync).toHaveBeenLastCalledWith(expect.objectContaining({ docId: 'new-1' }));
    expect(mutations.create.mutateAsync).toHaveBeenCalledTimes(1);
    expect(await findToastAnnouncement('status', /Document added/)).toBeTruthy();
  });

  it('F3: a failed upload removes the entry it just created and leaves the typed details for a retry', async () => {
    allowMicrosoftLink = false;
    mutations.create.mutateAsync.mockReset().mockResolvedValue({ id: 'new-1' });
    mutations.discard.mutateAsync.mockReset().mockResolvedValue(undefined);
    fileUploadState.upload.mutateAsync.mockReset()
      .mockRejectedValueOnce(new AppError('storage unreachable', 'NETWORK'))
      .mockResolvedValueOnce(undefined);
    renderTab('Finance');
    await chooseAddOption(userEvent, 'Upload a document');
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Title/i), 'Foundation Drawing');
    await userEvent.upload(within(dialog).getByLabelText('File'), new File(['%PDF'], 'found.pdf', { type: 'application/pdf' }));
    await userEvent.click(within(dialog).getByRole('button', { name: /^Add document$/i }));
    // the empty Draft the create made is taken away again, so the register holds no new entry
    expect(await findToastAnnouncement('alert', /no document was added/)).toBeTruthy();
    expect(mutations.discard.mutateAsync).toHaveBeenCalledWith('new-1');
    expect(mutations.remove.mutateAsync).not.toHaveBeenCalled();
    expect(queryToastAnnouncement('status', /Document added/)).toBeNull();
    // the person retries with the details and the file they already typed
    expect(within(dialog).getByLabelText(/Title/i)).toHaveValue('Foundation Drawing');
    mutations.create.mutateAsync.mockResolvedValueOnce({ id: 'new-2' });
    await userEvent.click(within(dialog).getByRole('button', { name: /^Add document$/i }));
    await waitFor(() => expect(fileUploadState.upload.mutateAsync).toHaveBeenCalledTimes(2));
    expect(fileUploadState.upload.mutateAsync).toHaveBeenLastCalledWith(expect.objectContaining({ docId: 'new-2' }));
    expect(await findToastAnnouncement('status', /Document added/)).toBeTruthy();
  });
});

describe('DocumentsTab — status workflow (AC-DOC-005)', () => {
  it('AC-DOC-005: a Draft document shows an Issue action that transitions to Issued via a confirm', async () => {
    renderTab('Admin');
    const row = screen.getByText('Site Plan').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Issue/i }));
    // confirm dialog, mutation not yet called
    expect(mutations.transition.mutateAsync).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /Issue document/i }));
    await waitFor(() =>
      expect(mutations.transition.mutateAsync).toHaveBeenCalledWith({ id: 'd1', status: 'Issued' }),
    );
  });

  it('F2-19 keeps a refused document status confirmation open with its classified error', async () => {
    mutations.transition.mutateAsync
      .mockRejectedValueOnce(Object.assign(new Error('permission denied'), { code: '42501' }))
      .mockResolvedValueOnce(undefined);
    renderTab('Admin', 'admin-1');
    const row = screen.getByText('Site Plan').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Issue/i }));
    let dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /Issue document/i }));

    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('alert')).toHaveTextContent("You don't have permission to do that.");
    await userEvent.click(within(dialog).getByRole('button', { name: /Issue document/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('AC-DOC-005: an Issued document offers Approve + Reject when the viewer is NOT the author (SoD ok)', async () => {
    // d2 authored by pm-1; current admin user (admin-1) is NOT the author → may approve/reject.
    renderTab('Admin', 'admin-1');
    const row = screen.getByText('Steel Spec').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /Row actions/i }));
    expect(await screen.findByRole('menuitem', { name: /Approve/i })).toBeInTheDocument();
    expect(await screen.findByRole('menuitem', { name: /Reject/i })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('menuitem', { name: /Approve/i }));
    await userEvent.click(screen.getByRole('button', { name: /Approve document/i }));
    await waitFor(() =>
      expect(mutations.transition.mutateAsync).toHaveBeenCalledWith({ id: 'd2', status: 'Approved' }),
    );
  });

  it('AC-DOC-005: the AUTHOR of an Issued document cannot Approve/Reject it (approver ≠ author SoD) — a GateNotice explains', async () => {
    // current user is pm-1, who authored d2 (Issued). Approve/Reject must be HIDDEN.
    renderTab('Project Manager', 'pm-1');
    const row = screen.getByText('Steel Spec').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /Row actions/i }));
    expect(screen.queryByRole('menuitem', { name: /Approve/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Reject/i })).not.toBeInTheDocument();
    // The SoD reason is surfaced on demand (not a silent omission) via a menu item that opens
    // a GateNotice explaining approver ≠ author.
    await userEvent.click(await screen.findByRole('menuitem', { name: /Why is review unavailable/i }));
    const gate = screen.getByTestId('document-sod-gate');
    expect(gate).toHaveTextContent(/can't approve your own document/i);
  });

  it('AC-DOC-005: an Approved document offers Close (terminal) via a confirm', async () => {
    renderTab('Admin', 'admin-1');
    const row = screen.getByText('Survey Report').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Close/i }));
    await userEvent.click(screen.getByRole('button', { name: /Close document/i }));
    await waitFor(() =>
      expect(mutations.transition.mutateAsync).toHaveBeenCalledWith({ id: 'd3', status: 'Closed' }),
    );
  });
});

describe('DocumentsTab — delete (AC-DOC-006)', () => {
  it('AC-DOC-006: Delete routes through a destructive confirm and calls the mutation (Admin)', async () => {
    renderTab('Admin');
    await userEvent.click(
      within(screen.getByText('Site Plan').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: /Delete/i }));
    await userEvent.click(screen.getByRole('button', { name: /Delete document/i }));
    await waitFor(() => expect(mutations.remove.mutateAsync).toHaveBeenCalledWith('d1'));
  });

  it('F2-19 keeps a refused document delete confirmation open with its classified error', async () => {
    mutations.remove.mutateAsync
      .mockRejectedValueOnce(Object.assign(new Error('permission denied'), { code: '42501' }))
      .mockResolvedValueOnce(undefined);
    renderTab('Admin');
    await userEvent.click(
      within(screen.getByText('Site Plan').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: /Delete/i }));
    let dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /Delete document/i }));

    dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByRole('alert')).toHaveTextContent("You don't have permission to do that.");
    await userEvent.click(within(dialog).getByRole('button', { name: /Delete document/i }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });
});

describe('DocumentsTab — file upload integration (AC-DOC-050 / AC-DOC-080 / AC-DOC-081 / AC-DOC-082 / AC-DOC-083)', () => {
  it('AC-DOC-080: shows each document source and keeps Draft upload available in the preview', async () => {
    renderTab('Admin', 'admin-1');
    expect(screen.getByRole('columnheader', { name: 'Source' })).toBeInTheDocument();
    expect(screen.getAllByText('Upload').length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
    const draftPreview = screen.getByRole('dialog');
    expect(within(draftPreview).getByRole('button', { name: /Upload file for Site Plan/i })).toBeInTheDocument();
  });

  it('keeps Microsoft 365 linking and document creation available from the register toolbar', async () => {
    renderTab('Admin', 'admin-1');
    const toolbar = screen.getByTestId('documents-register-toolbar');
    expect(within(toolbar).getByRole('button', { name: /Add document/i })).toBeEnabled();
    expect(await addOptionLabels(userEvent)).toEqual(expect.arrayContaining(['Upload a document', 'Link from Microsoft 365']));
    // The toolbar is the register assembly's own header, not a floating bar over a bare table (move 2).
    expect(within(toolbar).getByRole('combobox', { name: 'Filter by category' })).toBeInTheDocument();
    expect(screen.getByTestId('documents-register-assembly')).toContainElement(toolbar);
  });

  it('AC-DOC-M365: linked folder contents remain expandable and the footer opens SharePoint', async () => {
    listState.data = [linkedFolder];
    renderTab('Admin', 'admin-1', '/?documentsView=register');
    await userEvent.click(screen.getByRole('button', { name: 'View Reference set' }));
    const preview = screen.getByRole('dialog');
    expect(within(preview).getByRole('button', { name: 'Show files' })).toBeInTheDocument();
    expect(within(preview).getByRole('link', { name: 'Open in SharePoint' })).toHaveAttribute(
      'href',
      linkedFolder.ms_web_url,
    );
  });

  it('AC-DOC-M365: issued SharePoint documents retain their pinned version and approved history action', async () => {
    listState.data = [linkedApprovedFile];
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: 'View Survey Report' }));
    const preview = screen.getByRole('dialog');
    expect(within(preview).getByText('Approved version version-23')).toBeInTheDocument();
    expect(within(preview).getByRole('button', { name: /Check approved version/i })).toBeInTheDocument();
  });

  it('AC-DOC-M365: Draft SharePoint references keep the unlink confirmation', async () => {
    listState.data = [{ ...linkedFolder, ms_item_kind: 'file', status: 'Draft' }];
    renderTab('Admin', 'admin-1');
    const row = screen.getByText('Reference set').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Unlink Microsoft item/i }));
    expect(screen.getByText(/Only the PMO reference is removed/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(mutations.unlink.mutateAsync).toHaveBeenCalledWith('folder-1'));
  });

  it('AC-DOC-081 / AC-DOC-082: renders the Superseded pill, lineage links, and continue-on microcopy', () => {
    renderTab('Admin', 'admin-1');
    expect(screen.getAllByText('Superseded').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /View revision A of Structural calculation report/i })).toHaveTextContent('← Rev A');
    expect(screen.getByRole('button', { name: /View revision B of Structural calculation report/i })).toHaveTextContent('→ Rev B');
    expect(screen.getByText(/continue on Rev B/i)).toBeInTheDocument();
  });

  it('shows every successor and its status in the table and drawer', async () => {
    listState.data = [...seed, { ...seed[5], id: 'd7', revision: 'C', status: 'Draft' }];
    renderTab('Admin', 'admin-1');
    const row = revisionRow('Structural calculation report', 'A');
    expect(within(row).getByRole('button', { name: /View revision B of Structural calculation report/i })).toHaveTextContent('Issued');
    expect(within(row).getByRole('button', { name: /View revision C of Structural calculation report/i })).toHaveTextContent('Draft');
    await userEvent.click(within(row).getByRole('button', { name: 'View Structural calculation report' }));
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByRole('button', { name: /View revision B of Structural calculation report/i })).toHaveTextContent('Issued');
    await userEvent.click(within(drawer).getByRole('button', { name: /View revision C of Structural calculation report/i }));
    expect(within(screen.getByRole('dialog')).getByText('Rev C')).toBeInTheDocument();
  });

  it('AC-DOC-082 M1: clicking a lineage link navigates to the linked row by opening that document in the drawer', async () => {
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: /View revision B of Structural calculation report/i }));
    const preview = screen.getByRole('dialog');
    expect(within(preview).getAllByText('Issued').length).toBeGreaterThan(0);
    expect(document.getElementById(preview.getAttribute('aria-labelledby')!)?.textContent).toContain('Structural calculation report');
    expect(within(preview).getByText('Rev B')).toBeInTheDocument();
  });

  it('AC-DOC-050 (SUB-E): New revision is a row-menu item on Issued/Approved rows only — never a column of buttons', async () => {
    renderTab('Admin', 'admin-1');
    expect(screen.queryByRole('button', { name: /Create new revision/i })).toBeNull();
    const menuOf = async (title: string, index = 0) => {
      await userEvent.click(within(screen.getAllByText(title)[index].closest('tr')!).getByRole('button', { name: /Row actions/i }));
    };
    await menuOf('Steel Spec');
    expect(await screen.findByRole('menuitem', { name: 'New revision' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await menuOf('Survey Report');
    expect(await screen.findByRole('menuitem', { name: 'New revision' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await menuOf('Site Plan');
    expect(screen.queryByRole('menuitem', { name: 'New revision' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await menuOf('Cover Note');
    expect(screen.queryByRole('menuitem', { name: 'New revision' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(within(revisionRow('Structural calculation report', 'A')).getByRole('button', { name: /Row actions/i }));
    expect(screen.queryByRole('menuitem', { name: 'New revision' })).not.toBeInTheDocument();
  });

  it('AC-DOC-050 C1: New revision persists edited modal fields instead of silently copying the parent', async () => {
    renderTab('Admin', 'admin-1');
    await userEvent.click(
      within(screen.getByText('Survey Report').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: 'New revision' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: /New revision/i })).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText(/Title/i));
    await userEvent.type(within(dialog).getByLabelText(/Title/i), 'Survey Report Rev B');
    await userEvent.clear(within(dialog).getByLabelText(/^Code/i));
    await userEvent.type(within(dialog).getByLabelText(/^Code/i), 'DOC-003B');
    // FR-DCV-009: the revision keeps the category of the document it revises, so the control is locked.
    expect(within(dialog).getByLabelText(/Category/i)).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Document date/i), '2026-06-12');
    await userEvent.click(within(dialog).getByRole('button', { name: /Create revision/i }));
    expect(revisionState.createRevision.mutate).toHaveBeenCalledWith(
      {
        parentId: 'd3',
        title: 'Survey Report Rev B',
        code: 'DOC-003B',
        category: 'Report',
        revision: 'B',
        doc_date: '2026-06-12',
      },
      expect.any(Object),
    );
  });

  it('F2-15 keeps the classified revision refusal in the open dialog until retry', async () => {
    const failure = Object.assign(new Error('permission denied'), { code: '42501' });
    revisionState.createRevision.mutate
      .mockImplementationOnce((_input: unknown, options: { onError?: (error: unknown) => void }) => options.onError?.(failure))
      .mockImplementationOnce((_input: unknown, options: { onSuccess?: () => void }) => options.onSuccess?.());
    renderTab('Admin', 'admin-1');
    await userEvent.click(
      within(screen.getByText('Survey Report').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: 'New revision' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.clear(within(dialog).getByLabelText(/Title/i));
    await userEvent.type(within(dialog).getByLabelText(/Title/i), 'Survey Report Rev B');
    await userEvent.click(within(dialog).getByRole('button', { name: /Create revision/i }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent("You don't have permission to do that.");
    expect(within(dialog).getByLabelText(/Title/i)).toHaveValue('Survey Report Rev B');
    await userEvent.click(within(dialog).getByRole('button', { name: /Create revision/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('offers draft attachment actions to the author and Admin', async () => {
    renderTab('Project Manager', 'pm-1');
    await userEvent.click(screen.getByText('Site Plan'));
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /Upload file for Site Plan/i })).toBeInTheDocument();
  });

  it('does not offer draft upload to another writer', async () => {
    listState.data = [seed[0]];
    renderTab('Finance', 'other');
    await userEvent.click(screen.getByText('Site Plan'));
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /Upload file for Site Plan/i })).not.toBeInTheDocument();
  });

  it('does not offer draft attachment actions to another writer', async () => {
    listState.data = [{ ...seed[0], file_path: 'file.pdf' }];
    renderTab('Finance', 'other');
    await userEvent.click(screen.getByText('Site Plan'));
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /Replace file for Site Plan/i })).not.toBeInTheDocument();
  });

  it('C2: a read-only Engineer sees no upload/replace affordance but can still download read-only files', async () => {
    renderTab('Engineer', 'eng-1');
    await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
    expect(screen.queryByRole('button', { name: /Upload file for Site Plan/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Replace file for/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'View Survey Report' }));
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /Download file for Survey Report/i })).toBeInTheDocument();
  });

  it('AC-DOC-024 AC-DOC-090 AC-DOC-092: a client-side upload error is shown and Remove returns the row to the no-file state', async () => {
    renderTab('Admin', 'admin-1');
    const fileInput = screen.getByTestId('file-input') as HTMLInputElement;
    await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
    const preview = screen.getByRole('dialog');
    await userEvent.click(within(preview).getByRole('button', { name: /Upload file for Site Plan/i }));
    const oversize = new File(['x'], 'too-big.pdf', { type: 'application/pdf' });
    Object.defineProperty(oversize, 'size', { value: 6 * 1024 * 1024 });
    await userEvent.upload(fileInput, oversize);
    expect(within(preview).getByText('File exceeds 5 MB limit')).toHaveTextContent('File exceeds 5 MB limit');
    await userEvent.click(within(preview).getByRole('button', { name: /Remove failed upload for Site Plan/i }));
    expect(screen.queryByText('File exceeds 5 MB limit')).not.toBeInTheDocument();
    expect(within(preview).getByRole('button', { name: /Upload file for Site Plan/i })).toBeInTheDocument();
  });

  it('AC-DOC-090 AC-DOC-091: a disallowed file type shows the type error, starts no upload, and Remove restores the no-file state', async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderTab('Project Manager', 'pm-1');
    const fileInput = screen.getByTestId('file-input') as HTMLInputElement;
    await user.click(screen.getByRole('button', { name: 'View Site Plan' }));
    const preview = screen.getByRole('dialog');
    await user.click(within(preview).getByRole('button', { name: /Upload file for Site Plan/i }));
    await user.upload(fileInput, new File(['PK'], 'not-allowed.zip', { type: 'application/zip' }));
    expect(within(preview).getByRole('alert')).toHaveTextContent('File type not allowed (.zip)');
    expect(fileUploadState.upload.mutateAsync).not.toHaveBeenCalled();
    await user.click(within(preview).getByRole('button', { name: /Remove failed upload for Site Plan/i }));
    expect(within(preview).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(preview).getByRole('button', { name: /Upload file for Site Plan/i })).toBeInTheDocument();
  });

  it('AC-DOC-020: selecting a valid file from Upload dispatches the upload mutation', async () => {
    renderTab('Admin', 'admin-1');
    const fileInput = screen.getByTestId('file-input') as HTMLInputElement;
    const file = new File(['x'], 'drawing.pdf', { type: 'application/pdf' });

    await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Upload file for Site Plan/i }));
    await userEvent.upload(fileInput, file);
    expect(fileUploadState.upload.mutateAsync).toHaveBeenCalledWith({ docId: 'd1', file, destination: 'private', oldPath: null });
  });

  it('document-preview AC-009: a connected organisation sends the upload to SharePoint; the replace carries the old private path', async () => {
    destinationState.value = { kind: 'microsoft' };
    listState.data = seed.map((doc) => doc.id === 'd1' ? { ...doc, file_path: 'org-1/p1/d1/site-plan.pdf' } : doc);
    renderTab('Admin', 'admin-1');
    const file = new File(['x'], 'drawing.pdf', { type: 'application/pdf' });
    await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Replace file for Site Plan/i }));
    await userEvent.upload(screen.getByTestId('file-input') as HTMLInputElement, file);
    // OE13R01-001: upload and replace share ONE hook mutation; the replace action carries the old path.
    expect(fileUploadState.upload.mutateAsync).toHaveBeenCalledWith({ docId: 'd1', file, destination: 'microsoft', oldPath: 'org-1/p1/d1/site-plan.pdf' });
  });

  it('document-preview AC-008: while the destination is unknown no Upload or Replace is offered', async () => {
    destinationState.value = { kind: 'unknown' };
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /Upload file for Site Plan|Replace file for Site Plan/i })).toBeNull();
  });

  it('document-preview AC-008: a destination that turns unknown while the chooser is open never uploads privately', async () => {
    renderTab('Admin', 'admin-1');
    const fileInput = screen.getByTestId('file-input') as HTMLInputElement;
    const file = new File(['x'], 'drawing.pdf', { type: 'application/pdf' });
    await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Upload file for Site Plan/i }));
    destinationState.value = { kind: 'unknown' }; // the settings read failed while the OS chooser was open
    await userEvent.click(screen.getByRole('button', { name: 'Close' })); // any re-render picks up the new destination
    await userEvent.upload(fileInput, file);
    // One shared mutation (OE13R01-001): neither action may dispatch.
    expect(fileUploadState.upload.mutateAsync).not.toHaveBeenCalled();
    // #3152: and the pick says why it did nothing.
    expect(await findToastAnnouncement('alert', /Could not tell where to store files yet/)).toBeTruthy();
  });

  it('AC-DOC-021: selecting a valid file from Replace dispatches the shared upload mutation with the old path', async () => {
    listState.data = seed.map((doc) => doc.id === 'd1' ? { ...doc, file_path: 'org-1/p1/d1/site-plan.pdf' } : doc);
    renderTab('Admin', 'admin-1');
    const fileInput = screen.getByTestId('file-input') as HTMLInputElement;
    const file = new File(['x'], 'drawing.pdf', { type: 'application/pdf' });

    await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Replace file for Site Plan/i }));
    await userEvent.upload(fileInput, file);
    expect(fileUploadState.upload.mutateAsync).toHaveBeenCalledWith({ docId: 'd1', file, destination: 'private', oldPath: 'org-1/p1/d1/site-plan.pdf' });
  });

  it('AC-DOC-040: download affordances generate a signed URL in the preview', async () => {
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderTab('Admin', 'admin-1');

    await userEvent.click(screen.getByRole('button', { name: 'View Survey Report' }));
    const preview = screen.getByRole('dialog');
    await userEvent.click(within(preview).getByRole('button', { name: /Download file for Survey Report/i }));
    // Download forces attachment so all file types download rather than open inline.
    expect(repositoryState.document.getSignedUrl).toHaveBeenCalledWith('org-1/p1/d3/survey-report-rev-a.pdf', { download: true });
    expect(anchorClick).toHaveBeenCalled();

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(within(revisionRow('Structural calculation report', 'A')).getByRole('button', { name: 'View Structural calculation report' }));
    const drawer = screen.getByRole('dialog');
    await userEvent.click(within(drawer).getByRole('button', { name: /Download file for Structural calculation report/i }));
    expect(repositoryState.document.getSignedUrl).toHaveBeenCalledWith('org-1/p1/d5/structural-calc-rev-a.pdf', { download: true });
  });

  it('AC-DOC-041: preview affordances open the side-panel viewer with a fresh signed URL (document-preview AC-001)', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: 'View Survey Report' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Preview file for Survey Report/i }));
    expect(await screen.findByRole('dialog', { name: 'Survey Report' })).toBeInTheDocument();
    expect(repositoryState.document.getSignedUrl).toHaveBeenCalledWith('org-1/p1/d3/survey-report-rev-a.pdf', undefined);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('the document panel opens its file in the viewer, which names the revision and status shown', async () => {
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: 'View Survey Report' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'View file' }));
    const viewer = await screen.findByRole('dialog', { name: 'Survey Report' });
    expect(viewer).toHaveTextContent('Rev A · Approved');
    expect(repositoryState.document.getSignedUrl).toHaveBeenCalledWith('org-1/p1/d3/survey-report-rev-a.pdf', undefined);
  });

  it('a document with nothing readable offers no View file action', async () => {
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'View file' })).not.toBeInTheDocument();
  });

  it('AC-DOC-083: preview file actions are available after opening a document', async () => {
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
    const upload = within(screen.getByRole('dialog')).getByRole('button', { name: /Upload file for Site Plan/i });
    expect(upload).toBeEnabled();
    // AC-DOC-083: file actions keep the touch-target hook (WCAG 2.5.8 minimum target) on phone.
    expect(upload.className).toContain('touch-target');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'View Survey Report' }));
    const download = within(screen.getByRole('dialog')).getByRole('button', { name: /Download file for Survey Report/i });
    expect(download).toBeEnabled();
    expect(download.className).toContain('touch-target');
  });
});

describe('DocumentsTab — document preview (AC-W5-C6-D12)', () => {
  const openPreview = async (title: string, revision?: string) => {
    const scope = revision ? within(revisionRow(title, revision)) : screen;
    await userEvent.click(scope.getAllByRole('button', { name: `View ${title}` })[0]);
    return screen.getByRole('dialog');
  };

  it('AC-W5-C6-D12: activating a row opens a read-first preview titled with the document', async () => {
    renderTab('Admin', 'admin-1');
    const drawer = await openPreview('Site Plan');
    const labelId = drawer.getAttribute('aria-labelledby');
    expect(document.getElementById(labelId!)?.textContent).toContain('Site Plan');
    // Read-first body: code, category, status pill.
    expect(within(drawer).getByText('DOC-001')).toBeInTheDocument();
    expect(within(drawer).getByText('Drawing')).toBeInTheDocument();
  });

  it('AC-DOC-082 / AC-DOC-080: drawer shows superseding lineage and file information for superseded rows', async () => {
    renderTab('Admin', 'admin-1');
    const drawer = await openPreview('Structural calculation report', 'A');
    expect(within(drawer).getByText(/Superseded by/i)).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /View revision B of Structural calculation report/i })).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /Download file for Structural calculation report/i })).toBeInTheDocument();
  });

  it('AC-W5-C6-D12: a Draft document shows an Issue status button in the drawer (workflow promoted out of ⋯)', async () => {
    renderTab('Admin', 'admin-1');
    const drawer = await openPreview('Site Plan');
    expect(within(drawer).getByRole('button', { name: /^Issue$/i })).toBeInTheDocument();
  });

  it('AC-W5-C6-D12: a reviewer (non-author) sees Approve + Reject on an Issued doc; Approve routes through the confirm', async () => {
    // d2 (Steel Spec) is Issued, authored by pm-1; the current user is admin-1 (≠ author).
    renderTab('Admin', 'admin-1');
    const drawer = await openPreview('Steel Spec');
    expect(drawer).toHaveAccessibleName('Steel Spec');
    expect(within(drawer).getByRole('heading', { name: 'Update status', level: 2 })).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /^Approve$/i })).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /^Reject$/i })).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: /^Approve$/i }));
    // Consequential move keeps its ConfirmDialog (OD-UX-1).
    await userEvent.click(screen.getByRole('button', { name: /Approve document/i }));
    await waitFor(() =>
      expect(mutations.transition.mutateAsync).toHaveBeenCalledWith({ id: 'd2', status: 'Approved' }),
    );
  });

  it('AC-W5-C6-D12: SoD — the author of their own Issued doc sees the inline reason, not Approve/Reject', async () => {
    // d2 (Steel Spec) is Issued, authored by pm-1; render as pm-1 (the author).
    renderTab('Project Manager', 'pm-1');
    const drawer = await openPreview('Steel Spec');
    expect(within(drawer).queryByRole('button', { name: /^Approve$/i })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: /^Reject$/i })).not.toBeInTheDocument();
    const gate = within(drawer).getByTestId('drawer-sod-gate');
    expect(gate).toHaveTextContent(/can't approve your own document/i);
    expect(gate).toHaveTextContent(/segregation-of-duties/i);
  });

  it('AC-W5-C6-D12: footer Edit closes the preview then opens the edit form pre-filled', async () => {
    renderTab('Admin', 'admin-1');
    const drawer = await openPreview('Site Plan');
    await userEvent.click(within(drawer).getByRole('button', { name: /^Edit$/i }));
    const titleInput = (await screen.findByLabelText(/^Title/i)) as HTMLInputElement;
    expect(titleInput.value).toBe('Site Plan');
  });

  it('AC-DOC-082: drawer lineage links navigate between parent and child revisions', async () => {
    renderTab('Admin', 'admin-1');
    const drawer = await openPreview('Structural calculation report', 'B');
    await userEvent.click(within(drawer).getByRole('button', { name: /View revision A of Structural calculation report/i }));
    const linkedDrawer = screen.getByRole('dialog');
    expect(document.getElementById(linkedDrawer.getAttribute('aria-labelledby')!)?.textContent).toContain('Structural calculation report');
    expect(within(linkedDrawer).getByText('Superseded by')).toBeInTheDocument();
  });

  it('AC-W5-C6-D12: footer Delete (Admin) closes the preview then opens the destructive confirm', async () => {
    renderTab('Admin', 'admin-1');
    const drawer = await openPreview('Site Plan');
    await userEvent.click(within(drawer).getByRole('button', { name: /^Delete$/i }));
    expect(await screen.findByText(/Delete Site Plan\?/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Delete document/i }));
    await waitFor(() => expect(mutations.remove.mutateAsync).toHaveBeenCalledWith('d1'));
  });

  it('I7: cancelling the destructive delete confirm closes it without deleting', async () => {
    renderTab('Admin', 'admin-1');
    const drawer = await openPreview('Site Plan');
    await userEvent.click(within(drawer).getByRole('button', { name: /^Delete$/i }));
    await userEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(screen.queryByText(/Delete Site Plan\?/i)).not.toBeInTheDocument();
    expect(mutations.remove.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-1402: the primary status action sits in the preview header beside current status', async () => {
    renderTab('Admin', 'admin-1');
    const drawer = await openPreview('Site Plan');
    expect(within(drawer).getByRole('button', { name: 'Issue' })).toBeInTheDocument();
    expect(within(drawer).getByText('Draft')).toBeInTheDocument();
    expect(within(drawer).queryByRole('heading', { name: /^status$/i })).not.toBeInTheDocument();
  });

  it('AC-1402: phone opens the shared Drawer with the full page header link', async () => {
    const originalMatchMediaDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        matches: false,
        media: '(min-width: 768px)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as MediaQueryList),
    });
    try {
      renderTab('Admin', 'admin-1');
      await userEvent.click(screen.getByRole('button', { name: 'View Site Plan' }));
      const drawer = screen.getByRole('dialog', { name: 'Site Plan' });
      expect(within(drawer).getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/projects/p1/documents');
      expect(within(drawer).getByRole('button', { name: /Upload file for Site Plan/i })).toBeInTheDocument();
    } finally {
      if (originalMatchMediaDescriptor) Object.defineProperty(window, 'matchMedia', originalMatchMediaDescriptor);
      else delete (window as unknown as { matchMedia?: unknown }).matchMedia;
    }
  });

  it('AC-1402: phone document status follows the drawer title in the heading hierarchy', async () => {
    const original = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({
      matches: false, media: '(min-width: 768px)', addEventListener: vi.fn(), removeEventListener: vi.fn(),
    } as unknown as MediaQueryList) });
    try {
      renderTab('Admin', 'admin-1');
      await userEvent.click(screen.getByRole('button', { name: 'View Steel Spec' }));
      const drawer = screen.getByRole('dialog', { name: 'Steel Spec' });
      expect(within(drawer).getByRole('heading', { name: 'Steel Spec', level: 1 })).toBeInTheDocument();
      expect(within(drawer).getByRole('heading', { name: 'Update status', level: 2 })).toBeInTheDocument();
    } finally {
      if (original) Object.defineProperty(window, 'matchMedia', original);
      else delete (window as unknown as { matchMedia?: unknown }).matchMedia;
    }
  });
});

/**
 * Step 0 floor (all-screens/floor-tests/project-record.md items 51, 55 and 56): the register
 * controls a person drives from this tab — sort, selection across a filter, Clear selection,
 * Copy link, the SoD notice's Dismiss, and the drawer's Open full page. Each passes on the
 * register as it stood before the repair, so a move that drops one fails here.
 */
describe('DocumentsTab — floor (register controls)', () => {
  /** The register's row titles in document order (lineage buttons are not rows). */
  const titleOrder = () => screen
    .getAllByRole('button', { name: /^View / })
    .map((button) => button.getAttribute('aria-label') ?? '')
    .filter((label) => !label.startsWith('View revision'));

  it('floor: the Document header sorts the register and toggles direction', async () => {
    renderTab('Admin', 'admin-1');
    expect(titleOrder()[0]).toBe('View Cover Note');
    const header = () => screen.getByRole('columnheader', { name: 'Document' });
    expect(header()).toHaveAttribute('aria-sort', 'ascending');
    await userEvent.click(within(header()).getByRole('button'));
    expect(header()).toHaveAttribute('aria-sort', 'descending');
    expect(titleOrder()[0]).toBe('View Survey Report');
  });

  it('floor: selection survives a filter change and Clear selection releases it', async () => {
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Steel Spec' }));
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Filter by category'), 'Drawing');
    // Scope the text query to the register table: toasts render into a body portal and Sonner keeps
    // a still-live earlier toast (its description is a document title), so the whole body is not the
    // register. The user outcome is that the row left the register while the selection stayed.
    expect(within(screen.getByRole('table')).queryByText('Steel Spec')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View Steel Spec' })).not.toBeInTheDocument();
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select Site Plan' })).not.toBeChecked();
  });

  it('clears selection when the signed-in user changes', async () => {
    const view = renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Steel Spec' }));
    await userEvent.selectOptions(screen.getByLabelText('Filter by category'), 'Drawing');
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    currentUserId = 'other-user';
    listState.data = [seed[0]];
    view.rerender(
      <QueryClientProvider client={testQueryClient}><ToastProvider>
        <MemoryRouter initialEntries={['/']}><RouteSearch /><RoutePath /><DocumentViewerProvider><DocumentsTab projectId="p1" /></DocumentViewerProvider></MemoryRouter>
      </ToastProvider></QueryClientProvider>,
    );
    expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
  });

  it('floor: Copy link copies this register deep link and confirms it', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      renderTab('Admin', 'admin-1');
      // Locate the row by its activation control, not by loose page text: a toast portal can also
      // carry a document title, and this suite's own toasts outlive their provider for a few seconds.
      const row = screen.getByRole('button', { name: 'View Site Plan' }).closest('tr')!;
      await user.click(within(row).getByRole('button', { name: /Row actions/i }));
      await user.click(await screen.findByRole('menuitem', { name: 'Copy link' }));
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(String(writeText.mock.calls[0][0])).toContain('open=d1');
      expect(await findToastAnnouncement('status', /Document link copied/)).toHaveTextContent('Site Plan');
    } finally {
      delete (navigator as unknown as { clipboard?: unknown }).clipboard;
    }
  });

  it('floor: the SoD notice explains why review is unavailable and can be dismissed', async () => {
    renderTab('Project Manager', 'pm-1');
    const row = screen.getByRole('button', { name: 'View Steel Spec' }).closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Why is review unavailable/i }));
    const gate = screen.getByTestId('document-sod-gate');
    expect(gate).toHaveTextContent(/can't approve your own document/i);
    await userEvent.click(within(gate).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('document-sod-gate')).not.toBeInTheDocument();
  });

  it('floor: Open full page closes the drawer and stays on the project documents route', async () => {
    renderTab('Admin', 'admin-1', '/projects/p1?open=d1');
    const drawer = screen.getByRole('dialog', { name: 'Site Plan' });
    await userEvent.click(within(drawer).getByRole('link', { name: 'Open full page' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Site Plan' })).not.toBeInTheDocument());
    expect(screen.getByTestId('route-search')).not.toHaveTextContent('open=');
    expect(screen.getByTestId('route-path')).toHaveTextContent('/projects/p1/documents');
  });
});

/**
 * Move 1 (judging: "three create/link controls in three places"): the register's ways to add a
 * document (record and upload, link from the cloud drive, create the folder) sit inside ONE filled
 * "Add document" control on the toolbar row with the filters and the view switch.
 */
describe('DocumentsTab — one toolbar row (move 1)', () => {
  it('move 1: one Add document control on the toolbar offers every way to add', async () => {
    renderTab('Project Manager', 'pm-1');
    const toolbar = screen.getByTestId('documents-register-toolbar');
    // Exactly one create control is on the screen; the others are inside it.
    expect(screen.getAllByRole('button', { name: 'Add document' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Link from Microsoft 365' })).not.toBeInTheDocument();
    expect(await addOptionLabels(userEvent)).toEqual(expect.arrayContaining(['Upload a document', 'Link from Microsoft 365']));
    // The filters and the view switch stay on the same row as the control.
    expect(within(toolbar).getByRole('combobox', { name: 'Filter by category' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Register' })).toBeInTheDocument();
    expect(toolbar).toContainElement(addDocumentControl());
  });
});

/**
 * Move 2 (judging: "the table sits unframed while every other tab's table sits in a card assembly"):
 * the register's toolbar and its rows share ONE framed surface — at rest and in every async state —
 * instead of a bare table under a floating toolbar.
 */
describe('DocumentsTab — one card assembly (move 2)', () => {
  it('move 2: the register toolbar, filters and rows sit in one card assembly', () => {
    renderTab('Admin', 'admin-1');
    const assembly = screen.getByTestId('documents-register-assembly');
    expect(within(assembly).getByTestId('documents-register-toolbar')).toBeInTheDocument();
    expect(within(assembly).getByRole('combobox', { name: 'Filter by category' })).toBeInTheDocument();
    expect(within(assembly).getByRole('table')).toBeInTheDocument();
  });

  it('move 2: the loading state keeps the same one surface as the loaded register', () => {
    listState.isPending = true;
    renderTab('Admin', 'admin-1');
    const assembly = screen.getByTestId('documents-register-assembly');
    expect(within(assembly).getByTestId('documents-register-toolbar')).toBeInTheDocument();
    expect(within(assembly).getByTestId('liststate-loading')).toBeInTheDocument();
  });
});

/**
 * care-10c: the register's floor. The rows end in one footer line inside the same card that says how
 * many of the project's documents are listed; a search narrows it ("Showing 1 of 11"). The empty
 * register keeps the same card, with its explanation on one row and no count.
 */
describe('DocumentsTab — the register floor (care-10c)', () => {
  it('care-10c: the card closes with "Showing n of total" inside the assembly', () => {
    listState.data = withDocumentCount(11);
    renderTab();
    const assembly = screen.getByTestId('documents-register-assembly');
    expect(within(assembly).getByRole('status')).toHaveTextContent('Showing 1 to 11 of 11');
  });


  it('care-10e F2: 120 documents page 50 a page with the shared pager; the page is kept in the address', async () => {
    const user = userEvent.setup();
    listState.data = withDocumentCount(120);
    renderTab();
    const assembly = screen.getByTestId('documents-register-assembly');
    const pager = within(assembly).getByRole('navigation', { name: 'Pagination' });
    expect(within(assembly).getByRole('status')).toHaveTextContent('Showing 1 to 50 of 120');
    expect(screen.queryByText('Additional Document 100')).not.toBeInTheDocument();
    await user.click(within(pager).getByRole('button', { name: 'Next page' }));
    expect(screen.getByTestId('route-search')).toHaveTextContent('page=2');
    expect(within(assembly).getByRole('status')).toHaveTextContent('Showing 51 to 100 of 120');
    await user.click(within(pager).getByRole('button', { name: 'Previous page' }));
    expect(screen.getByTestId('route-search')).not.toHaveTextContent('page=');
  });

  it('care-10e F2: opening on ?page=3 shows the last page; searching returns to page 1 and counts the matches', async () => {
    listState.data = withDocumentCount(120);
    renderTab('Admin', 'admin-1', '/?page=3');
    expect(within(screen.getByTestId('documents-register-assembly')).getByRole('status')).toHaveTextContent('Showing 101 to 120 of 120');
    // A search that still matches more than one page: only the reset (not the out-of-range clamp) returns it to page 1.
    // Three characters are enough to match every generated row; each keystroke re-renders a 50-row page (~0.3 s in jsdom).
    await userEvent.type(screen.getByLabelText(/Search documents/i), 'Add');
    // The search settles 250 ms after the last key, and the redraw of 50 rows took 0.8 to 1.5 s in all: the 1 s default is too short.
    await waitFor(() => expect(screen.getByTestId('route-search')).not.toHaveTextContent('page='), { timeout: 8000 });
    expect(within(screen.getByTestId('documents-register-assembly')).getByRole('status')).toHaveTextContent(/Showing 1 to 50 of 1\d\d/);
  });

  it('care-10g (a): opening on ?page=2 while the rows are still loading keeps ?page=2 and shows page 2 once they arrive', () => {
    const tree = () => (
      <QueryClientProvider client={testQueryClient}><ToastProvider>
        <MemoryRouter initialEntries={['/?page=2']}>
          <RouteSearch />
          <DocumentViewerProvider><DocumentsTab projectId="p1" /></DocumentViewerProvider>
        </MemoryRouter>
      </ToastProvider></QueryClientProvider>
    );
    listState.data = undefined as never;
    listState.isPending = true;
    const view = render(tree());
    expect(screen.getByTestId('route-search')).toHaveTextContent('page=2');
    listState.data = withDocumentCount(120);
    listState.isPending = false;
    view.rerender(tree());
    expect(screen.getByTestId('route-search')).toHaveTextContent('page=2');
    expect(within(screen.getByTestId('documents-register-assembly')).getByRole('status')).toHaveTextContent('Showing 51 to 100 of 120');
  });

  it('care-10g (b): the drawer shows the code in the app font, not the code typeface', () => {
    renderTab('Admin', 'admin-1', '/projects/p1?open=d1');
    const code = within(screen.getByRole('dialog', { name: 'Site Plan' })).getByText('DOC-001');
    expect(code).not.toHaveClass('font-mono');
  });

  it('care-10g (b): the Code field of the document form keeps no-spell-check and no auto-capitalise', async () => {
    renderTab('Admin');
    await chooseAddOption(userEvent, 'Upload a document');
    const field = await screen.findByLabelText(/^Code/);
    expect(field).toHaveAttribute('spellcheck', 'false');
    expect(field).toHaveAttribute('autocapitalize', 'off');
  });

  it('care-10g: a search with no match shows the message and no "Showing 0 to 0 of 0" count', async () => {
    renderTab('Admin');
    await userEvent.type(screen.getByLabelText(/Search documents/i), 'zzzz-no-match');
    const assembly = screen.getByTestId('documents-register-assembly');
    expect(await within(assembly).findByText('No documents match your search')).toBeInTheDocument();
    expect(within(assembly).queryByText(/^Showing/)).not.toBeInTheDocument();
  });

  it('care-10c: searching narrows the count to what the person sees', async () => {
    listState.data = withDocumentCount(11);
    renderTab();
    await userEvent.type(screen.getByLabelText(/Search documents/i), 'steel');
    await waitFor(() => expect(within(screen.getByTestId('documents-register-assembly')).getByRole('status')).toHaveTextContent(/Showing 1 to 1 of 1\b/));
  });

  it('care-10c: a writer can start adding a document from the empty register', () => {
    listState.data = [];
    renderTab('Admin');
    const assembly = screen.getByTestId('documents-register-assembly');
    expect(within(assembly).getByText('No documents yet')).toBeInTheDocument();
    expect(within(assembly).getByRole('button', { name: 'Add document' })).toBeEnabled();
    expect(within(assembly).queryByText(/^Showing/)).not.toBeInTheDocument();
  });

  it('care-10c: the one question comes first — documents that need action are read before the register', () => {
    listState.data = [{ ...seed[0], status: 'Issued', expires_at: '2000-01-01' } as never, ...seed.slice(1)];
    renderTab();
    const banner = screen.queryByTestId('documents-action-banner');
    const toolbar = screen.getByTestId('documents-register-toolbar');
    if (banner) expect(banner.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(toolbar.compareDocumentPosition(screen.getByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

/**
 * #2806: the linked Microsoft folder is browsable in the tab as a folder tree (the Folders view), read
 * level by level through the caller's own connection; without a linked folder the view says so.
 */
describe('DocumentsTab — Folders view (#2806 AC-DOCTREE-001)', () => {
  beforeEach(() => {
    listChildren.mockReset();
    listChildren.mockResolvedValue({ next: null, value: [{
      drive_id: 'drive-1', item_id: 'file-9', name: 'Survey.pdf', item_kind: 'file', modified_at: '2026-06-02T00:00:00Z', size: 2048,
      web_url: 'https://tenant.sharepoint.com/sites/project/ReferenceSet/Survey.pdf', parent_path: null, content_tag: null, sharepoint_ids: null,
    }] });
  });

  it('opens a folder outside the paged rows and still switches to register and grouped views', async () => {
    pagingState.useRealHook = true;
    repositoryState.document.listRegisterPage.mockResolvedValue({
      rows: [seed[0]], total: 51, registerTotal: 51, categories: ['Drawing', 'Reference'],
      folders: [linkedFolder], lineage: [], drawer: null, missing: 0, expired: 0,
    });
    renderTab();

    expect(await screen.findByRole('button', { name: 'Reference set' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Folders' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await within(await screen.findByRole('table')).findByText('Site Plan')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Grouped' }));
    expect(await screen.findByRole('button', { name: /^Drawing\s*1$/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Folders' }));
    expect(await screen.findByRole('button', { name: 'Reference set' })).toBeInTheDocument();
  });

  it('opens the linked folder when its register row falls beyond the first page', async () => {
    listState.data = [...withDocumentCount(50), { ...linkedFolder, title: 'ZZZ Reference folder' }];
    renderTab();
    expect(screen.getByRole('heading', { name: 'Project folders' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ZZZ Reference folder' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Open Survey.pdf in SharePoint' })).toBeInTheDocument();
  });

  it('AC-DOCTREE-001: a project with a linked folder opens on the folder tree, with the register filters stepped aside', async () => {
    listState.data = [linkedFolder, ...seed];
    renderTab();
    expect(screen.getByRole('button', { name: 'Folders' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Project folders' })).toBeInTheDocument();
    const tree = within(screen.getByTestId('documents-folder-tree'));
    expect(tree.getByRole('button', { name: 'Reference set' })).toHaveAttribute('aria-expanded', 'true');
    expect(await tree.findByRole('link', { name: 'Open Survey.pdf in SharePoint' })).toHaveAttribute('target', '_blank');
    expect(listChildren).toHaveBeenCalledWith('drive-1', 'folder-1', undefined);
    expect(screen.queryByRole('combobox', { name: 'Filter by category' })).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Document register' })).toBeInTheDocument();
    // The choice is kept in the address, so a reload or a shared link stays on the register.
    expect(screen.getByTestId('route-search')).toHaveTextContent('documentsView=register');
  });

  it('AC-DOCTREE-001: a project without a linked folder still opens on the register', () => {
    renderTab();
    expect(screen.getByRole('button', { name: 'Register' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('AC-DOCTREE-001: with no linked folder, a person who may link one is offered the link step; one who may not just reads why it is empty', async () => {
    renderTab('Admin', 'admin-1', '/?documentsView=folders');
    expect(screen.getByText('No Microsoft folder is linked to this project.')).toBeInTheDocument();
    expect(within(screen.getByTestId('documents-folder-tree')).getByRole('button', { name: 'Link from Microsoft 365' })).toBeInTheDocument();
    expect(listChildren).not.toHaveBeenCalled();
  });

  it('AC-DOCTREE-001: an Engineer (no link right) sees the empty folder line without the link step', () => {
    renderTab('Engineer', 'eng-1', '/?documentsView=folders');
    expect(screen.getByText('No Microsoft folder is linked to this project.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Link from Microsoft 365' })).not.toBeInTheDocument();
  });
});

describe('DocumentsTab — E13 ENG-12 job events (partly)', () => {
  beforeEach(() => resetJobTap());

  it('starts once when the tab shows, with no done until a file is opened', () => {
    renderTab('Admin', 'admin-1');
    expect(jobTap()).toEqual(['started:ENG-12']);
  });

  it('finishes at the first preview, and the first download adds nothing more', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: 'View Survey Report' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Preview file for Survey Report/i }));
    await screen.findByRole('dialog', { name: 'Survey Report' });
    expect(jobTap()).toEqual(['started:ENG-12', 'done:ENG-12']);
  });

  it('finishes at the first download when no preview came first', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderTab('Admin', 'admin-1');
    await userEvent.click(screen.getByRole('button', { name: 'View Survey Report' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Download file for Survey Report/i }));
    await waitFor(() => expect(jobTap()).toEqual(['started:ENG-12', 'done:ENG-12']));
  });
});

describe('#2079 the register filters live in the address', () => {
  it('a link reopens search, category, status and source with one read of that view', async () => {
    pagingState.useRealHook = true;
    repositoryState.document.listRegisterPage.mockReset();
    repositoryState.document.listRegisterPage.mockImplementation(async (_p: string, options: DocumentRegisterPageOptions) => mockDocumentRegisterPage({ data: seed }, options).data);
    renderTab('Admin', 'admin-1', '/?q=site&category=Drawing&status=Draft&source=upload');
    expect(await screen.findByText('Site Plan')).toBeInTheDocument();
    expect(repositoryState.document.listRegisterPage).toHaveBeenCalledTimes(1);
    expect(repositoryState.document.listRegisterPage.mock.calls[0][1]).toMatchObject({ search: 'site', category: 'Drawing', status: 'Draft', source: 'upload' });
    expect(screen.getByLabelText('Filter by category')).toHaveDisplayValue('Drawing');
  });

  it('a filter change starts again at page 1, All leaves the address, and unknown values show everything', async () => {
    const { unmount } = renderTab('Admin', 'admin-1', '/?status=Draft&page=2');
    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), '');
    expect(screen.getByTestId('route-search')).toBeEmptyDOMElement();
    unmount();
    renderTab('Admin', 'admin-1', '/?category=Nope&status=Nope&source=fax');
    expect(await screen.findByText('Site Plan')).toBeInTheDocument();
    expect(screen.getByText('Steel Spec')).toBeInTheDocument();
  });
});
