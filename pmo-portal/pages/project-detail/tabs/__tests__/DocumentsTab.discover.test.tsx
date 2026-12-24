import { mockDocumentRegisterPage } from '@/pages/project-detail/tabs/__tests__/mockDocumentRegisterPage';
import type { DocumentRegisterPageOptions } from '@/src/lib/db/documents';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import i18n from 'i18next';
import idCatalogueCommon from '@/public/locales/id/common.json';
import idCataloguePages from '@/public/locales/id/commonPages.json';
import { ME, REFERENCE, makeDoc, makeLinkedDoc } from './m365Fixtures';

const h = vi.hoisted(() => ({
  docs: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  conn: { connection: { connected: true, status: 'active' } as unknown, isPending: false, refetch: vi.fn() },
  ensure: vi.fn(),
  create: vi.fn(),
  pickerOpens: 0,
  selectFromPicker: null as null | ((r: unknown) => Promise<void>),
}));

vi.mock('@/src/hooks/useDocuments', () => ({
  useDocumentRegisterPage: (_projectId: string, options: DocumentRegisterPageOptions) => mockDocumentRegisterPage(h.docs, options),
  useDocuments: () => h.docs,
  useDocumentMutations: () => ({
    create: { mutateAsync: h.create }, update: { mutateAsync: vi.fn() },
    transition: { mutateAsync: vi.fn(), isPending: false }, remove: { mutateAsync: vi.fn(), isPending: false },
    link: { mutateAsync: vi.fn() }, unlink: { mutateAsync: vi.fn(), isPending: false },
  }),
  useChildDocument: () => ({ data: null, isPending: false }),
}));
vi.mock('@/src/hooks/useFileUpload', () => ({
  useFileUpload: () => ({ upload: { mutate: vi.fn() }, replace: { mutate: vi.fn() }, progress: {}, uploadErrors: {}, cancelUpload: vi.fn(), clearUploadError: vi.fn() }),
}));
vi.mock('@/src/hooks/useRevision', () => ({ useRevision: () => ({ createRevision: { mutate: vi.fn(), isPending: false } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { document: {}, m365RecordFolders: { ensure: (...a: unknown[]) => h.ensure(...a) } } }));
const m365Feature = vi.hoisted(() => ({ on: true }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: (key: string) => key !== 'm365_integration' || m365Feature.on }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: ME, org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useMicrosoftDocuments', () => ({ useMicrosoftDocuments: () => h.conn }));
vi.mock('@/src/components/m365/MicrosoftDocumentPicker', () => ({
  MicrosoftDocumentPicker: (props: { onSelect: (r: unknown) => Promise<void> }) => {
    h.pickerOpens += 1;
    h.selectFromPicker = props.onSelect;
    return <div role="dialog" aria-label="Synthetic picker" />;
  },
}));

import DocumentsTab from '../DocumentsTab';
import { chooseAddOption, addOptionLabels } from './addDocumentMenu';
import { formatDay } from '@/src/lib/format';
// `commonPages` is `common`'s second fallback namespace: the Microsoft documents copy lives there.
const idCatalogue = { ...idCatalogueCommon, ...idCataloguePages };

const renderTab = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ImpersonationProvider realRole="Project Manager">
          <ToastProvider><DocumentsTab projectId="p1" projectCode="PRJ-1" /></ToastProvider>
        </ImpersonationProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  h.docs.data = [makeDoc()];
  h.conn.connection = { connected: true, status: 'active' };
  h.conn.isPending = false;
  h.ensure.mockReset();
  h.create.mockReset();
  h.pickerOpens = 0;
  h.selectFromPicker = null;
});

const ACCESS = /Access depends on your Microsoft permissions/;

describe('F1: register rows stay short', () => {
  it('F1: a Microsoft row opens its full linked-document cell in the preview; the access sentence appears once', async () => {
    h.docs.data = [makeLinkedDoc({ id: 'a' }), makeLinkedDoc({ id: 'b', title: 'Second' })];
    renderTab();
    expect(screen.queryAllByText(ACCESS)).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'View Foundation GA' }));
    const preview = screen.getByRole('dialog');
    expect(within(preview).getByRole('link', { name: /^Open in SharePoint:/ })).toBeEnabled();
    expect(within(preview).getAllByText(ACCESS)).toHaveLength(1);
  });

  it('F1: the Date value never wraps mid-date', () => {
    h.docs.data = [makeLinkedDoc()];
    renderTab();
    expect(screen.getByText(formatDay('2026-06-01'))).toHaveClass('whitespace-nowrap');
  });
});

describe('F4/F17: one Add document control', () => {
  it('F4/F17: the ways to add (upload, Link from Microsoft 365, Create folder in SharePoint) sit inside the one Add document control on the toolbar row', async () => {
    renderTab();
    const toolbar = screen.getByTestId('documents-register-toolbar');
    expect(screen.getAllByRole('button', { name: 'Add document' })).toHaveLength(1);
    for (const name of ['Create folder in SharePoint', 'Link from Microsoft 365', 'From Microsoft 365']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(await addOptionLabels(userEvent)).toEqual(['Upload a document', 'Link from Microsoft 365', 'Create folder in SharePoint']);
    expect(within(toolbar).getByRole('button', { name: 'Grouped' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('combobox', { name: 'Filter by category' })).toBeInTheDocument();
  });
});

describe('F3: Bahasa', () => {
  // The real app resolves namespaced keys through the common catalogue (fallbackNS); the bare test instance has none.
  afterEach(async () => { i18n.options.fallbackNS = false; await i18n.changeLanguage('en'); });

  it('AC-M365DOC-064: the register and preview localize the Microsoft cell, and dismissing unlink writes nothing', async () => {
    i18n.addResourceBundle('id', 'common', idCatalogue, true, true);
    i18n.options.fallbackNS = ['common'];
    await i18n.changeLanguage('id');
    h.docs.data = [makeLinkedDoc()];
    renderTab();
    const user = userEvent.setup();
    const row = screen.getByText('Foundation GA').closest('tr') as HTMLElement;
    expect(within(row).getByText('File SharePoint')).toBeInTheDocument();
    expect(within(row).queryByText('SharePoint file')).toBeNull();
    await user.click(within(row).getByText('Foundation GA').closest('button')!);
    const preview = screen.getByRole('dialog');
    expect(within(preview).getByText('File SharePoint')).toBeInTheDocument();
    expect(within(preview).queryByText('SharePoint file')).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(within(row).getByRole('button', { name: 'Tindakan baris' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Lepas tautan item Microsoft' }));
    expect(await screen.findByText('Lepas tautan Foundation GA?')).toBeInTheDocument();
    expect(screen.getByText('Hanya referensi PMO yang dihapus. Item Microsoft tidak berubah.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByText('Lepas tautan Foundation GA?')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Tambah dokumen' }));
    expect(await screen.findByRole('menuitem', { name: 'Tautkan dari Microsoft 365' })).toBeInTheDocument();
  });
});

describe('F5: ambiguous folder match', () => {
  it('F5: "Choose existing folder" opens the picker for the project', async () => {
    h.ensure.mockResolvedValue({ state: 'needs_choice' });
    renderTab();
    const user = userEvent.setup();
    await chooseAddOption(user, 'Create folder in SharePoint');
    await user.click(await screen.findByRole('button', { name: 'Choose existing folder' }));
    expect(await screen.findByRole('dialog', { name: 'Synthetic picker' })).toBeInTheDocument();
  });
});

describe('F6: setup link', () => {
  it('F6: when Microsoft is not connected a Project Manager is sent to My integrations, not the Admin area', async () => {
    h.conn.connection = { connected: false, status: null };
    renderTab();
    await chooseAddOption(userEvent, 'Link from Microsoft 365');
    expect(screen.getByRole('link', { name: 'My integrations' })).toHaveAttribute('href', '/integrations');
    expect(document.querySelector('a[href="/administration/integrations"]')).toBeNull();
  });
});

describe('F7: Add document from a Microsoft item', () => {
  async function pick(name: string, kind: 'file' | 'folder' = 'file') {
    renderTab();
    await chooseAddOption(userEvent, 'Link from Microsoft 365');
    await screen.findByRole('dialog', { name: 'Synthetic picker' });
    await waitFor(() => expect(h.selectFromPicker).toBeTruthy());
    await act(async () => {
      await h.selectFromPicker!({ ...REFERENCE, name, item_kind: kind });
    });
  }

  it('F7: shows the chosen item, seeds the title without the file extension, and no longer promises a later upload', async () => {
    await pick('Specification rev C.pdf');
    const dialog = await screen.findByRole('dialog', { name: 'Add document' });
    expect(within(dialog).getByTestId('document-linked-item')).toHaveTextContent('Specification rev C.pdf');
    expect(within(dialog).getByRole('textbox', { name: /Title/ })).toHaveValue('Specification rev C');
    expect(within(dialog).queryByText(/Upload a file once the draft is created/)).not.toBeInTheDocument();
  });

  it('F7: a folder keeps its full name as the title', async () => {
    await pick('PRJ-1 Site v1.2', 'folder');
    const dialog = await screen.findByRole('dialog', { name: 'Add document' });
    expect(within(dialog).getByRole('textbox', { name: /Title/ })).toHaveValue('PRJ-1 Site v1.2');
  });

  it('F7: "Change" returns to the picker', async () => {
    await pick('Plan.docx');
    const dialog = await screen.findByRole('dialog', { name: 'Add document' });
    h.pickerOpens = 0;
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change' }));
    expect(await screen.findByRole('dialog', { name: 'Synthetic picker' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Add document' })).not.toBeInTheDocument();
  });
});
