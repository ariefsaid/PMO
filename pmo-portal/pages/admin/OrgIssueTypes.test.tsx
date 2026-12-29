/** AC-ICM-010 — Administration › Projects › Issue types: an Admin adds, renames and archives/restores; others see nothing. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ canManage: true, update: vi.fn(), list: vi.fn(), add: vi.fn(), rename: vi.fn(), setArchived: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: { incidentType: { conditionalUpdate: h.update, list: h.list, add: h.add, rename: h.rename, setArchived: h.setArchived } },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u', org_id: 'o' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
import { AppError } from '@/src/lib/appError';
import OrgIssueTypes from './OrgIssueTypes';

const many = [
  { id: 't1', label: 'Electrical', archived_at: null },
  { id: 't2', label: 'Civil', archived_at: null },
  { id: 't3', label: 'Old type', archived_at: '2026-11-01T00:00:00Z' },
];
beforeEach(() => {
  vi.clearAllMocks();
  h.canManage = true;
  h.update.mockReset().mockImplementation(async (expected, patch) => {
    if ('label' in patch) await h.rename(expected.id, patch.label);
    else await h.setArchived(expected.id, Boolean(patch.archived_at));
    return { ...expected, ...patch };
  });
  h.list.mockResolvedValue(many);
  h.add.mockResolvedValue(undefined); h.rename.mockResolvedValue(undefined); h.setArchived.mockResolvedValue(undefined);
});
const renderCard = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><OrgIssueTypes /></ToastProvider></QueryClientProvider>);

describe('AC-ICM-010 issue types card', () => {
  it('an Admin adds a type', async () => {
    renderCard();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('New issue type'), ' Mechanical ');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(h.add).toHaveBeenCalledWith(' Mechanical ');
  });
  it('an Admin archives a type and restores an archived one', async () => {
    renderCard();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Archive Civil' }));
    expect(h.setArchived).toHaveBeenCalledWith('t2', true);
    expect(screen.getByText(/Old type · Archived/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore Old type' }));
    expect(h.setArchived).toHaveBeenCalledWith('t3', false);
  });
  it('an Admin renames a type', async () => {
    renderCard();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Rename Electrical' }));
    const input = screen.getByLabelText('Name for Electrical');
    await user.clear(input); await user.type(input, 'Electrical works');
    await user.click(within(input.closest('form') as HTMLElement).getByRole('button', { name: 'Save' }));
    expect(h.rename).toHaveBeenCalledWith('t1', 'Electrical works');
  });
  it('a near-empty list says the Admin adds the organisation\'s types', async () => {
    h.list.mockResolvedValue([{ id: 't9', label: 'Other', archived_at: null }]);
    renderCard();
    expect(await screen.findByTestId('issue-types-near-empty')).toHaveTextContent(/Add your organisation/);
  });
  it('anyone else sees no card and reads nothing', () => {
    h.canManage = false;
    renderCard();
    expect(screen.queryByText('Issue types')).toBeNull();
    expect(h.list).not.toHaveBeenCalled();
  });
});

async function renderShared() {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider><SettingsSaveProvider><OrgIssueTypes /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>
  </QueryClientProvider>);
  await screen.findByText('Civil');
  return userEvent.setup();
}

it('stages an Enter addition and restores archived rows on reset without writes', async () => {
  const user = await renderShared();
  await user.type(screen.getByLabelText('New issue type'), 'Mechanical{Enter}');
  expect(screen.getByText('Changed')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Restore Old type' }));
  expect(h.add).not.toHaveBeenCalled();
  expect(h.setArchived).not.toHaveBeenCalled();
  expect(screen.getByText('Mechanical')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText('Mechanical')).toBeNull();
  expect(screen.getByRole('button', { name: 'Restore Old type' })).toBeInTheDocument();
});

it('retries only failed issue type changes and retains the successful rename', async () => {
  const user = await renderShared();
  h.setArchived.mockRejectedValueOnce(new Error('Archive failed'));
  h.rename.mockImplementation(async () => { h.list.mockResolvedValue([{ ...many[0], label: 'Electrical works' }, ...many.slice(1)]); });
  await user.click(screen.getByRole('button', { name: 'Rename Electrical' }));
  await user.type(screen.getByLabelText('Name for Electrical'), ' works{Enter}');
  expect(h.rename).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Archive Civil' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Archive failed')).toBeInTheDocument();
  expect(screen.getByText('Electrical works')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(h.rename).toHaveBeenCalledTimes(1);
  expect(h.setArchived).toHaveBeenCalledTimes(2);
});

it('keeps a draft visible and blocked after permission is lost', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => <QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider><OrgIssueTypes /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>;
  const view = render(tree()); const user = userEvent.setup();
  await user.type(await screen.findByLabelText('New issue type'), 'Draft');
  h.canManage = false; view.rerender(tree());
  expect(screen.getByLabelText('New issue type')).toHaveValue('Draft');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(h.add).not.toHaveBeenCalled();
});

it('blocks a draft after a conflicting refresh and preserves the input', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider><OrgIssueTypes /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('New issue type'), 'Draft');
  act(() => client.setQueryData(['incident-types', 'o'], [{ ...many[0], label: 'Changed' }, ...many.slice(1)]));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  expect(screen.getByLabelText('New issue type')).toHaveValue('Draft');
  expect(h.add).not.toHaveBeenCalled();
});

it('blocks a draft when refreshing issue types fails', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider><OrgIssueTypes /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('New issue type'), 'Draft');
  h.list.mockRejectedValue(new Error('Read failed'));
  await act(async () => { await client.refetchQueries({ queryKey: ['incident-types', 'o'] }); });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  expect(screen.getByLabelText('New issue type')).toHaveValue('Draft');
  expect(h.add).not.toHaveBeenCalled();
});

it('checks for unseen changes before saving without clearing typed input', async () => {
  const user = await renderShared();
  await user.type(screen.getByLabelText('New issue type'), 'Draft');
  h.list.mockResolvedValue([{ ...many[0], label: 'Changed' }, ...many.slice(1)]);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  expect(screen.getByLabelText('New issue type')).toHaveValue('Draft');
  expect(h.add).not.toHaveBeenCalled();
});

it('guards navigation after permission is lost with an unstaged draft', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const { MemoryRouter, Link } = await import('react-router');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => <QueryClientProvider client={client}><ToastProvider><MemoryRouter initialEntries={['/administration/projects']}><SettingsSaveProvider administration><Link to="/elsewhere">Leave</Link><OrgIssueTypes /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter></ToastProvider></QueryClientProvider>;
  const view = render(tree()); const user = userEvent.setup();
  await user.type(await screen.findByLabelText('New issue type'), 'Draft');
  h.canManage = false; view.rerender(tree());
  await user.click(screen.getByRole('link', { name: 'Leave' }));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Stay on this page' }));
  expect(screen.getByLabelText('New issue type')).toHaveValue('Draft');
});

it('blocks a retry when a confirmed archive is remotely restored', async () => {
  let archived = true;
  h.list.mockImplementation(async () => [{ ...many[0], archived_at: archived ? '2026-11-01' : null }, ...many.slice(1)]);
  h.setArchived.mockImplementation(async () => { archived = false; });
  h.add.mockRejectedValueOnce(new Error('Add failed'));
  const user = await renderShared();
  await user.click(screen.getByRole('button', { name: 'Restore Electrical' }));
  await user.type(screen.getByLabelText('New issue type'), 'Draft{Enter}');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Add failed')).toBeInTheDocument();
  archived = true;
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  expect(h.add).toHaveBeenCalledTimes(1);
});

it('holds subsequent edits when another admin changes the item after the pre-save read', async () => {
  const user = await renderShared();
  h.update.mockImplementationOnce(async () => {
    h.list.mockResolvedValue([{ ...many[0], label: 'Changed remotely' }, ...many.slice(1)]);
    throw new Error('List changed');
  });
  await user.click(screen.getByRole('button', { name: 'Rename Electrical' }));
  await user.type(screen.getByLabelText('Name for Electrical'), ' works{Enter}');
  await user.click(screen.getByRole('button', { name: 'Archive Civil' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.update).toHaveBeenCalledWith(many[0], { label: 'Electrical works' }));
  expect(await screen.findByText('List changed')).toBeInTheDocument();
  expect(h.setArchived).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});

it('reconciles a lost rename response before applying the archive to the same row', async () => {
  const user = await renderShared();
  const updated = { ...many[0], label: 'Electrical works' };
  h.update.mockImplementationOnce(async () => {
    h.list.mockResolvedValue([updated, ...many.slice(1)]);
    throw new TypeError('Failed to fetch');
  });
  await user.click(screen.getByRole('button', { name: 'Rename Electrical' }));
  await user.type(screen.getByLabelText('Name for Electrical'), ' works{Enter}');
  await user.click(screen.getByRole('button', { name: 'Archive Electrical works' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.update).toHaveBeenCalledWith(updated, { archived_at: expect.any(String) }));
  expect(h.update).toHaveBeenCalledTimes(2);
});

it.each(['42501', 'LIST_STALE'])('does not reconcile a definitive %s refusal as success', async (code) => {
  const user = await renderShared();
  h.update.mockImplementationOnce(async () => {
    h.list.mockResolvedValue([{ ...many[0], label: 'Electrical works' }, ...many.slice(1)]);
    throw Object.assign(new Error('Write refused'), { code });
  });
  await user.click(screen.getByRole('button', { name: 'Rename Electrical' }));
  await user.type(screen.getByLabelText('Name for Electrical'), ' works{Enter}');
  await user.click(screen.getByRole('button', { name: 'Archive Civil' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Write refused')).toBeInTheDocument();
  expect(h.setArchived).not.toHaveBeenCalled();
});

it('allows retry after a partial save while the displayed cache is stale', async () => {
  const user = await renderShared();
  h.setArchived.mockRejectedValueOnce(new Error('Archive failed'));
  await user.click(screen.getByRole('button', { name: 'Rename Electrical' }));
  await user.type(screen.getByLabelText('Name for Electrical'), ' works{Enter}');
  await user.click(screen.getByRole('button', { name: 'Archive Civil' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Archive failed')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  h.list.mockResolvedValue([{ ...many[0], label: 'Electrical works' }, ...many.slice(1)]);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.setArchived).toHaveBeenCalledTimes(2));
});

it('recognises a trimmed addition after a partial save', async () => {
  const user = await renderShared();
  h.add.mockImplementation(async () => { h.list.mockResolvedValue([...many, { id: 'new', label: 'Mechanical', archived_at: null }]); });
  h.setArchived.mockRejectedValueOnce(new Error('Archive failed'));
  await user.type(screen.getByLabelText('New issue type'), '  Mechanical  {Enter}');
  await user.click(screen.getByRole('button', { name: 'Archive Civil' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Archive failed')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
});

it('retires a padded rename after confirmation so the next server label is visible', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider><OrgIssueTypes /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  h.rename.mockImplementation(async () => { h.list.mockResolvedValue([{ ...many[0], label: 'Electrical works' }, ...many.slice(1)]); });
  await user.click(await screen.findByRole('button', { name: 'Rename Electrical' }));
  await user.type(screen.getByLabelText('Name for Electrical'), ' works  {Enter}');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled());
  await act(async () => { await client.refetchQueries({ queryKey: ['incident-types', 'o'] }); });
  await waitFor(() => expect(screen.getByText('Electrical works').textContent).toBe('Electrical works'));
  act(() => client.setQueryData(['incident-types', 'o'], [{ ...many[0], label: 'New electrical' }, ...many.slice(1)]));
  expect(await screen.findByText('New electrical')).toBeVisible();
});

it('requires a successful refresh after a partial save encounters a read error', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider><OrgIssueTypes /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
  const user = userEvent.setup();
  h.setArchived.mockRejectedValueOnce(new Error('Archive failed'));
  await user.click(await screen.findByRole('button', { name: 'Rename Electrical' }));
  await user.type(screen.getByLabelText('Name for Electrical'), ' works{Enter}');
  await user.click(screen.getByRole('button', { name: 'Archive Civil' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Archive failed')).toBeVisible();
  h.list.mockRejectedValue(new Error('Read failed'));
  await act(async () => { await client.refetchQueries({ queryKey: ['incident-types', 'o'] }); });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  h.list.mockResolvedValue([{ ...many[0], label: 'Electrical works' }, ...many.slice(1)]);
  await act(async () => { await client.refetchQueries({ queryKey: ['incident-types', 'o'] }); });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(h.rename).toHaveBeenCalledTimes(1);
});

describe('a refused duplicate is recognised by its code, not by its English sentence', () => {
  const refuse = async (error: unknown) => {
    h.add.mockRejectedValue(error);
    renderCard();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/New issue type|Jenis isu baru/), 'Civil{Enter}');
  };

  it('says the type is already in the list, in Indonesian too', async () => {
    const { default: i18n } = await import('i18next');
    const [administration, ui] = await Promise.all([import('@/public/locales/id/administration.json'), import('@/public/locales/id/ui.json')]);
    i18n.addResourceBundle('id', 'administration', administration.default, true, true);
    i18n.addResourceBundle('id', 'ui', ui.default, true, true);
    await i18n.changeLanguage('id');
    try {
      await refuse(new AppError('a reworded sentence', '23505'));
      expect(await screen.findByText('Jenis itu sudah ada di daftar')).toBeInTheDocument();
    } finally {
      await i18n.changeLanguage('en');
    }
  });
  it('does not call another refusal a duplicate because its sentence has that word', async () => {
    await refuse(new AppError('cannot duplicate a locked list', 'P0001'));
    expect(await screen.findByText('cannot duplicate a locked list')).toBeInTheDocument();
    expect(screen.queryByText('That type is already in the list')).toBeNull();
  });
});
