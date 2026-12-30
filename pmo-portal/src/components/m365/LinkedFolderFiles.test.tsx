// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppError } from '@/src/lib/appError';
import { axeViolations } from '@/src/components/__tests__/axe';
import { BahasaProvider } from '@/test/bahasa';

const listChildren = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/m365/graphClient', () => ({ listChildren: (...a: unknown[]) => listChildren(...a) }));

import { DocumentViewerContext, type DocumentViewerApi } from '@/src/components/documents/viewerContext';
import { LinkedFolderFiles } from './LinkedFolderFiles';

const item = (id: string, name: string, kind: 'file' | 'folder', modified: string | null) => ({
  drive_id: 'drive-1', item_id: id, name, item_kind: kind, modified_at: modified,
  web_url: `https://contoso.sharepoint.com/sites/synthetic/Shared%20Documents/${encodeURIComponent(name)}`,
  parent_path: null, content_tag: null, sharepoint_ids: null,
});
const ref = { drive_id: 'drive-1', item_id: 'folder-1', name: 'Handover' };
let client: QueryClient;
const tree = () => <QueryClientProvider client={client}><MemoryRouter><LinkedFolderFiles reference={ref} /></MemoryRouter></QueryClientProvider>;
const mount = () => render(tree());

beforeEach(() => { listChildren.mockReset(); client = new QueryClient(); });

describe('#1320 AC-2 LinkedFolderFiles', () => {
  it('AC-2: reads the stored folder through the M365 connection and lists name, modified date and an open link per file', async () => {
    listChildren.mockResolvedValue({ value: [item('a', 'Plan.pdf', 'file', '2026-05-04T10:00:00Z'), item('b', 'Photos', 'folder', null)], next: null });
    const { container } = mount();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    const list = await screen.findByRole('list', { name: 'Files in this folder' });
    expect(listChildren).toHaveBeenCalledWith('drive-1', 'folder-1');
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('Plan.pdf')).toBeInTheDocument();
    expect(within(rows[0]).getByText(/4 May/)).toBeInTheDocument();
    const open = within(rows[0]).getByRole('link', { name: 'Open Plan.pdf' });
    expect(open).toHaveAttribute('href', expect.stringContaining('Plan.pdf'));
    expect(open).toHaveAttribute('target', '_blank');
    expect(open).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect((await axeViolations(container)).blocking).toEqual([]);
  });

  it('#2114 coming back to a folder shows the cached list at once and re-reads it, so a new file appears', async () => {
    listChildren.mockResolvedValueOnce({ value: [item('a', 'Plan.pdf', 'file', null)], next: null });
    const first = mount();
    expect(await screen.findByText('Plan.pdf')).toBeInTheDocument();
    first.unmount();
    listChildren.mockResolvedValueOnce({ value: [item('a', 'Plan.pdf', 'file', null), item('n', 'Added in Microsoft.pdf', 'file', null)], next: null });
    mount();
    expect(screen.getByText('Plan.pdf')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(await screen.findByText('Added in Microsoft.pdf')).toBeInTheDocument();
    expect(listChildren).toHaveBeenCalledTimes(2);
  });

  it('AC-2: an empty folder says so', async () => {
    listChildren.mockResolvedValue({ value: [], next: null });
    mount();
    expect(await screen.findByText('This folder is empty.')).toBeInTheDocument();
  });

  it('AC-2: a failed read shows reviewed copy (never the raw body) and Retry re-reads', async () => {
    listChildren.mockRejectedValueOnce(new AppError('RAW-UPSTREAM-BODY', 'GRAPH_ERROR'));
    listChildren.mockResolvedValueOnce({ value: [item('a', 'Plan.pdf', 'file', null)], next: null });
    mount();
    expect(await screen.findByText(/Microsoft could not load/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('RAW-UPSTREAM');
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Plan.pdf')).toBeInTheDocument();
  });

  it('AC-2: an expired connection explains that reconnecting restores this folder list', async () => {
    listChildren.mockRejectedValueOnce(Object.assign(new Error('expired'), { code: 'CONNECTION_STALE' }));
    mount();
    expect(await screen.findByText('The Microsoft 365 connection expired. Reconnect to see this folder’s files.')).toBeInTheDocument();
  });

  it('AC-2: the expired-folder reconnect message is localized in Bahasa', async () => {
    listChildren.mockRejectedValueOnce(Object.assign(new Error('expired'), { code: 'CONNECTION_STALE' }));
    render(<QueryClientProvider client={client}><BahasaProvider><MemoryRouter><LinkedFolderFiles reference={ref} /></MemoryRouter></BahasaProvider></QueryClientProvider>);
    expect(await screen.findByText('Koneksi Microsoft 365 telah kedaluwarsa. Hubungkan ulang untuk melihat file folder ini.')).toBeInTheDocument();
  });

  it('AC-2: when Microsoft has more than one page, says the list is partial', async () => {
    listChildren.mockResolvedValue({ value: [item('a', 'Plan.pdf', 'file', null)], next: { path: '/x' } });
    mount();
    expect(await screen.findByText(/first files/i)).toBeInTheDocument();
  });
});

describe('#1588 LinkedFolderFiles browses sub-folders', () => {
  const TREE: Record<string, ReturnType<typeof item>[]> = {
    'folder-1': [item('sub', 'Drawings', 'folder', null), item('a', 'Plan.pdf', 'file', null)],
    sub: [item('deep', 'Level 2', 'folder', null), item('b', 'GA-001.pdf', 'file', null)],
    deep: [],
  };
  const byFolder = () => listChildren.mockImplementation(async (_drive: string, id: string) => ({ value: TREE[id], next: null }));
  const enter = async (name: string) => userEvent.click(await screen.findByRole('button', { name: `Show files in ${name}` }));

  it('opens a sub-folder in the same list and comes back up one level at a time', async () => {
    byFolder();
    mount();
    expect(await screen.findByText('Plan.pdf')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Back to/ })).not.toBeInTheDocument();

    await enter('Drawings');
    expect(await screen.findByText('GA-001.pdf')).toBeInTheDocument();
    expect(screen.queryByText('Plan.pdf')).not.toBeInTheDocument();
    expect(listChildren).toHaveBeenLastCalledWith('drive-1', 'sub');
    expect(screen.getByRole('button', { name: 'Back to Handover' })).toHaveFocus();

    await enter('Level 2');
    expect(await screen.findByText('This folder is empty.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back to Drawings' }));
    expect(await screen.findByText('GA-001.pdf')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back to Handover' }));
    expect(await screen.findByText('Plan.pdf')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Back to/ })).not.toBeInTheDocument();
    expect(document.body).not.toHaveFocus();
  });

  it('a sub-folder Microsoft refuses says so and still offers the way back up', async () => {
    byFolder();
    const { container } = mount();
    await screen.findByText('Plan.pdf');
    listChildren.mockRejectedValueOnce(new AppError('RAW-UPSTREAM-BODY', 'SOURCE_ACCESS_DENIED'));
    await enter('Drawings');
    await screen.findByRole('alert');
    expect(document.body.textContent).not.toContain('RAW-UPSTREAM');
    expect((await axeViolations(container)).blocking).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Back to Handover' }));
    expect(await screen.findByText('Plan.pdf')).toBeInTheDocument();
  });

  it('previews a file of a sub-folder through the record that links the top folder', async () => {
    byFolder();
    const open = vi.fn<DocumentViewerApi['open']>();
    render(
      <QueryClientProvider client={client}><MemoryRouter>
        <DocumentViewerContext.Provider value={{ open, close: vi.fn() }}>
          <LinkedFolderFiles reference={ref} owner={{ kind: 'procurement', id: 'pd-1' }} />
        </DocumentViewerContext.Provider>
      </MemoryRouter></QueryClientProvider>,
    );
    await enter('Drawings');
    await userEvent.click(await screen.findByRole('button', { name: 'Preview GA-001.pdf' }));
    expect(open.mock.calls[0][0]).toMatchObject({ name: 'GA-001.pdf', key: expect.stringMatching(/^ms:procurement_document:pd-1:/) });
  });

  it('the folder controls are in Bahasa', async () => {
    byFolder();
    render(<QueryClientProvider client={client}><BahasaProvider><MemoryRouter><LinkedFolderFiles reference={ref} /></MemoryRouter></BahasaProvider></QueryClientProvider>);
    await userEvent.click(await screen.findByRole('button', { name: 'Tampilkan file di Drawings' }));
    expect(await screen.findByRole('button', { name: 'Kembali ke Handover' })).toBeInTheDocument();
  });
});
