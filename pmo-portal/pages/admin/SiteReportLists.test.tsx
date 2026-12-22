/** #2621 (FR-DSR-003/004) — Administration › Projects › Site report lists: an Admin adds, renames and archives/restores. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ canManage: true, update: vi.fn(), list: vi.fn(), add: vi.fn(), rename: vi.fn(), archive: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: { dailySiteReport: { conditionalUpdateListItem: h.update, listListItems: h.list, addListItem: h.add, renameListItem: h.rename, setListItemArchived: h.archive } },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u', org_id: 'o' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
import SiteReportLists from './SiteReportLists';

beforeEach(() => {
  vi.clearAllMocks();
  h.canManage = true;
  h.update.mockImplementation(async (kind, expected, patch) => {
    if ('label' in patch) await h.rename(kind, expected.id, patch.label);
    else await h.archive(kind, expected.id, Boolean(patch.archived_at));
    return { ...expected, ...patch };
  });
  h.list.mockImplementation(async (kind: string) => kind === 'idle'
    ? [{ id: 'i1', label: 'Other', archived_at: null }, { id: 'i2', label: 'Rain', archived_at: '2026-11-01T00:00:00Z' }]
    : [{ id: 'w1', label: 'Clear', archived_at: null }]);
  h.add.mockResolvedValue(undefined); h.rename.mockResolvedValue(undefined); h.archive.mockResolvedValue(undefined);
});
const renderLists = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><SiteReportLists /></ToastProvider></QueryClientProvider>);

describe('site report lists', () => {
  it('an Admin adds an idle reason', async () => {
    renderLists();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('New idle reasons entry'), ' Heavy wind ');
    await user.click(screen.getAllByRole('button', { name: 'Add' })[0]);
    expect(h.add).toHaveBeenCalledWith('idle', ' Heavy wind ');
  });
  it('an Admin archives "Other" and restores an archived item', async () => {
    renderLists();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Archive Other' }));
    expect(h.archive).toHaveBeenCalledWith('idle', 'i1', true);
    expect(screen.getByText(/Rain · Archived/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore Rain' }));
    expect(h.archive).toHaveBeenCalledWith('idle', 'i2', false);
  });
  it('an Admin renames a weather condition', async () => {
    renderLists();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Rename Clear' }));
    const input = screen.getByLabelText('Name for Clear');
    await user.clear(input); await user.type(input, 'Sunny');
    await user.click(within(input.closest('form') as HTMLElement).getByRole('button', { name: 'Save' }));
    expect(h.rename).toHaveBeenCalledWith('weather', 'w1', 'Sunny');
  });
  it('anyone else sees no editor', () => {
    h.canManage = false;
    renderLists();
    expect(screen.queryByText('Site report lists')).toBeNull();
    expect(h.list).not.toHaveBeenCalled();
  });
});

it('holds an added entry until the section is saved', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><SettingsSaveProvider><SiteReportLists /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('New idle reasons entry'), 'Wind');
  await user.click(screen.getAllByRole('button', { name: 'Add' })[0]);
  expect(h.add).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(h.add).toHaveBeenCalledWith('idle', 'Wind');
});

it('retains failed rows and retries only those rows', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  h.archive.mockRejectedValueOnce(new Error('Archive failed'));
  h.rename.mockImplementation(async () => { h.list.mockImplementation(async (kind: string) => kind === 'idle' ? [{ id: 'i1', label: 'Delayed', archived_at: null }, { id: 'i2', label: 'Rain', archived_at: '2026-11-01T00:00:00Z' }] : [{ id: 'w1', label: 'Clear', archived_at: null }]); });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><SettingsSaveProvider><SiteReportLists /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Rename Other' }));
  const input = screen.getByLabelText('Name for Other');
  await user.clear(input); await user.type(input, 'Delayed');
  await user.click(within(input.closest('form')!).getByRole('button', { name: 'Save' }));
  await user.click(screen.getByRole('button', { name: 'Archive Delayed' }));
  expect(h.rename).not.toHaveBeenCalled();
  expect(h.archive).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Archive failed')).toBeInTheDocument();
  expect(screen.getByText(/Delayed · Archived/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(h.rename).toHaveBeenCalledTimes(1);
  expect(h.archive).toHaveBeenCalledTimes(2);
});

it('reset discards staged changes and unfinished input', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><SettingsSaveProvider><SiteReportLists /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Restore Rain' }));
  await user.type(screen.getByLabelText('New idle reasons entry'), 'Wind');
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByText(/Rain · Archived/)).toBeInTheDocument();
  expect(screen.getByLabelText('New idle reasons entry')).toHaveValue('');
  expect(h.archive).not.toHaveBeenCalled();
});

it('guards navigation with a held list change', async () => {
  const { MemoryRouter, Link } = await import('react-router');
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  render(<MemoryRouter initialEntries={['/administration/projects']}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><SettingsSaveProvider administration><Link to="/elsewhere">Leave</Link><SiteReportLists /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Archive Other' }));
  await user.click(screen.getByRole('link', { name: 'Leave' }));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Stay on this page' }));
  expect(screen.getByText(/Other · Archived/)).toBeInTheDocument();
  expect(h.archive).not.toHaveBeenCalled();
});

it('keeps pending rows visible when a refresh fails', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider><SiteReportLists /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Archive Other' }));
  h.list.mockRejectedValue(new Error('read failed'));
  await client.invalidateQueries();
  expect(await screen.findAllByText('The list could not be loaded.')).not.toHaveLength(0);
  expect(screen.getByText(/Other · Archived/)).toBeInTheDocument();
  expect(h.archive).not.toHaveBeenCalled();
});

it('saves text still in the editor with the shared action', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><SettingsSaveProvider><SiteReportLists /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Rename Other' }));
  const input = screen.getByLabelText('Name for Other');
  await user.clear(input); await user.type(input, 'Delayed');
  await user.type(screen.getByLabelText('New idle reasons entry'), 'Wind');
  await user.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!);
  expect(h.rename).toHaveBeenCalledWith('idle', 'i1', 'Delayed');
  await waitFor(() => expect(h.add).toHaveBeenCalledWith('idle', 'Wind'));
});

it('keeps an unsuccessful new entry editable for retry', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  h.add.mockRejectedValueOnce(new Error('Add failed'));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><SettingsSaveProvider><SiteReportLists /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('New idle reasons entry'), 'Wind');
  await user.click(screen.getAllByRole('button', { name: 'Add' })[0]);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Add failed')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Rename Wind' }));
  const input = screen.getByLabelText('Name for Wind');
  await user.clear(input); await user.type(input, 'Strong wind');
  await user.click(within(input.closest('form')!).getByRole('button', { name: 'Save' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(h.add).toHaveBeenLastCalledWith('idle', 'Strong wind');
  expect(h.add).toHaveBeenCalledTimes(2);
});

it.each([['idle reasons', 'idle'], ['weather conditions', 'weather']])('preserves %s input and guards navigation after permission loss', async (title) => {
  const { MemoryRouter, Link } = await import('react-router');
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => <MemoryRouter initialEntries={['/administration/projects']}><QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider administration><Link to="/elsewhere">Leave</Link><SiteReportLists /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>;
  const view = render(tree()); const user = userEvent.setup();
  await user.type(await screen.findByLabelText(`New ${title} entry`), 'Draft');
  h.canManage = false; view.rerender(tree());
  expect(screen.getByLabelText(`New ${title} entry`)).toHaveValue('Draft');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await user.click(screen.getByRole('link', { name: 'Leave' }));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
});

it('blocks a retry when a confirmed rename is reversed after a partial save', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  let label = 'Other';
  h.list.mockImplementation(async (kind: string) => kind === 'idle' ? [{ id: 'i1', label, archived_at: null }] : []);
  h.rename.mockImplementation(async () => { label = 'Delayed'; });
  h.archive.mockRejectedValueOnce(new Error('Archive failed'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider><SiteReportLists /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Rename Other' }));
  const input = screen.getByLabelText('Name for Other');
  await user.clear(input); await user.type(input, 'Delayed{Enter}');
  await user.click(screen.getByRole('button', { name: 'Archive Delayed' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Archive failed')).toBeInTheDocument();
  label = 'Other';
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  expect(h.archive).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Other · Archived/)).toBeInTheDocument();
});
