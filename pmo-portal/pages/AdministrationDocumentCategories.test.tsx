import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import { MemoryRouter } from 'react-router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { DocumentCategory } from '@/src/lib/db/documentCategories';

const state = vi.hoisted(() => ({ canManage: true, setAccess: vi.fn(), create: vi.fn(), archive: vi.fn(), rename: vi.fn(), restore: vi.fn(), reorder: vi.fn() }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => state.canManage }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    documentCategory: {
      list: vi.fn(),
      setAccess: (...a: unknown[]) => state.setAccess(...a),
      create: (...a: unknown[]) => state.create(...a),
      archive: (...a: unknown[]) => state.archive(...a),
      rename: (...a: unknown[]) => state.rename(...a),
      restore: (...a: unknown[]) => state.restore(...a),
      reorder: (...a: unknown[]) => state.reorder(...a),
    },
  },
}));

import { repositories } from '@/src/lib/repositories';
import AdministrationDocumentCategories from './AdministrationDocumentCategories';

const ALL: DocumentCategory['roles'] = ['Executive', 'Project Manager', 'Finance', 'Engineer', 'Admin'];
const cats: DocumentCategory[] = [
  { id: 'c-draw', name: 'Drawing', is_system: true, sort_order: 10, archived_at: null, roles: ALL },
  { id: 'c-inv', name: 'Invoice', is_system: false, sort_order: 20, archived_at: null, roles: ['Finance', 'Admin'] },
];

const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider><SettingsSaveProvider><SettingsSaveAction /><AdministrationDocumentCategories /></SettingsSaveProvider></ToastProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  state.canManage = true;
  state.setAccess.mockResolvedValue(undefined);
  state.create.mockResolvedValue('new-id');
  state.archive.mockResolvedValue(undefined);
  state.restore.mockResolvedValue(undefined);
  state.rename.mockResolvedValue(undefined);
  state.reorder.mockResolvedValue(undefined);
  vi.mocked(repositories.documentCategory.list).mockResolvedValue(cats);
});

describe('AC-DCV-020 Administration › Document categories', () => {
  it('locks the Admin checkbox on, and saves the replaced set when a role is unchecked', async () => {
    const user = userEvent.setup();
    wrap();
    const card = await screen.findByTestId('document-category-c-inv');
    const boxes = within(card).getAllByRole('checkbox');
    const byName = (name: RegExp) => within(card).getByRole('checkbox', { name });
    expect(boxes).toHaveLength(5);
    expect(byName(/Admin/)).toBeDisabled();
    expect(byName(/Admin/)).toBeChecked();
    expect(byName(/Finance/)).toBeChecked();
    expect(byName(/Engineer/)).not.toBeChecked();
    // Save is idle until something changes
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.click(byName(/Finance/));
    await user.click(byName(/Executive/));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.setAccess).toHaveBeenCalledWith('c-inv', ['Executive', 'Admin'], [], ['Finance', 'Admin']));
  });

  it('saves role and name drafts after a slow role write', async () => {
    const user = userEvent.setup();
    let resolveAccess!: () => void;
    state.setAccess.mockImplementation(() => new Promise<void>((resolve) => { resolveAccess = resolve; }));
    state.rename.mockResolvedValue(undefined);
  state.reorder.mockResolvedValue(undefined);
    wrap();
    const card = await screen.findByTestId('document-category-c-inv');
    await user.click(within(card).getByRole('checkbox', { name: /Finance/ }));
    await user.click(within(card).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Rename$/ }));
    const input = within(card).getByLabelText('Category name');
    await user.clear(input);
    await user.type(input, 'Bills');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.setAccess).toHaveBeenCalled());
    expect(within(card).getByRole('checkbox', { name: /Finance/ })).toBeDisabled();
    expect(input).toBeDisabled();
    expect(screen.getByRole('button', { name: 'New category' })).toBeDisabled();
    resolveAccess();
    await waitFor(() => expect(state.rename).toHaveBeenCalledWith('c-inv', 'Bills'));
  });

  it('blocks a role write while another category is being archived', async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    state.archive.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    wrap();
    const card = await screen.findByTestId('document-category-c-inv');
    await user.click(within(screen.getByTestId('document-category-c-draw')).getByRole('checkbox', { name: /Finance/ }));
    await user.click(within(card).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Archive$/ }));
    await user.click(within(await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'))).getByRole('button', { name: /^Archive$/ }));
    await waitFor(() => expect(state.archive).toHaveBeenCalledWith('c-inv'));
    const save = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeDisabled());
    await user.click(save);
    expect(state.setAccess).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(save).toBeEnabled());
  });

  it('accepts a save with every non-Admin role unchecked (Admin alone)', async () => {
    const user = userEvent.setup();
    wrap();
    const card = await screen.findByTestId('document-category-c-inv');
    await user.click(within(card).getByRole('checkbox', { name: /Finance/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.setAccess).toHaveBeenCalledWith('c-inv', ['Admin'], [], ['Finance', 'Admin']));
  });

  it('creates a category with the chosen roles (Admin always included, never an org id)', async () => {
    const user = userEvent.setup();
    wrap();
    await screen.findByTestId('document-category-c-inv');
    await user.click(screen.getByRole('button', { name: 'New category' }));
    const form = await screen.findByTestId('document-category-new');
    expect(within(form).getByLabelText(/Category name/i)).toHaveFocus();
    await user.type(within(form).getByLabelText(/Category name/i), 'Commercial approval');
    await user.click(within(form).getByRole('checkbox', { name: /Finance/ }));
    await user.click(screen.getByRole('button', { name: /Create category/i }));
    await waitFor(() => expect(state.create).toHaveBeenCalledWith('Commercial approval', ['Finance', 'Admin']));
  });

  it('a system category cannot be renamed or archived from the screen', async () => {
    wrap();
    const user = userEvent.setup();
    const card = await screen.findByTestId('document-category-c-draw');
    // #1126: row actions live in the row's menu.
    await user.click(within(card).getByRole('button', { name: /More actions/ }));
    expect(screen.queryByRole('menuitem', { name: /^Rename$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /^Archive$/ })).not.toBeInTheDocument();
    expect(within(card).getByText('System')).toBeInTheDocument();
  });

  it('archives a custom category only after confirming', async () => {
    const user = userEvent.setup();
    state.archive.mockResolvedValue(undefined);
    wrap();
    const card = await screen.findByTestId('document-category-c-inv');
    await user.click(within(card).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Archive$/ }));
    expect(state.archive).not.toHaveBeenCalled();
    await user.click(within(await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'))).getByRole('button', { name: /^Archive$/ }));
    await waitFor(() => expect(state.archive).toHaveBeenCalledWith('c-inv'));
  });

  it('a viewer without the manage right sees the rules but no controls', async () => {
    state.canManage = false;
    wrap();
    const card = await screen.findByTestId('document-category-c-inv');
    expect(within(card).queryByRole('button')).not.toBeInTheDocument();
    for (const box of within(card).getAllByRole('checkbox')) expect(box).toBeDisabled();
    expect(screen.queryByTestId('document-category-new')).not.toBeInTheDocument();
  });

  it('T2 #3478: renders the category list inside a SettingsSection', async () => {
    const { container } = wrap();
    await screen.findByTestId('document-category-c-inv');
    expect(container.querySelector('[data-settings-section]')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Document categories' })).toBeInTheDocument();
  });

  it('marks a staged access change and clears the mark on Reset without writing', async () => {
    const user = userEvent.setup();
    wrap();
    const card = await screen.findByTestId('document-category-c-inv');
    await user.click(within(card).getByRole('checkbox', { name: /Finance/ }));
    expect(within(card).getByText('Changed')).toBeVisible();
    expect(state.setAccess).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(within(card).queryByText('Changed')).not.toBeInTheDocument();
    expect(state.setAccess).not.toHaveBeenCalled();
  });
});

describe('Administration › Document categories (deferred creation)', () => {
  const wrapAdmin = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => {
    const tree = () => (
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <ToastProvider>
            <SettingsSaveProvider administration>
              <SettingsSaveAction />
              <AdministrationDocumentCategories />
            </SettingsSaveProvider>
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>
    );
    return { ...render(tree()), rerenderAdmin: (view: ReturnType<typeof render>) => view.rerender(tree()) };
  };

  const stageNewCategory = async (user: ReturnType<typeof userEvent.setup>, name: string, roles: RegExp[] = []) => {
    await user.click(screen.getByRole('button', { name: 'New category' }));
    const form = await screen.findByTestId('document-category-new');
    await user.type(within(form).getByLabelText(/Category name/i), name);
    for (const role of roles) await user.click(within(form).getByRole('checkbox', { name: role }));
    await user.click(screen.getByRole('button', { name: /Create category/i }));
  };

  it('retains role and rename drafts through an equal-value refresh', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, structuralSharing: false } } });
    wrapAdmin(client);
    const card = await screen.findByTestId('document-category-c-inv');
    await user.click(within(card).getByRole('checkbox', { name: /Finance/ }));
    await user.click(within(card).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Rename$/ }));
    await user.clear(within(card).getByLabelText('Category name'));
    await user.type(within(card).getByLabelText('Category name'), 'Bills');
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(cats.map(c => ({ ...c, roles: [...c.roles], hidden_job_roles: [...(c.hidden_job_roles ?? [])] })));
    await act(async () => { await client.invalidateQueries(); });
    expect(within(card).getByRole('checkbox', { name: /Finance/ })).not.toBeChecked();
    expect(within(card).getByLabelText('Category name')).toHaveValue('Bills');
  });

  it('marks a staged category rename and clears the mark on Reset without writing', async () => {
    const user = userEvent.setup();
    wrapAdmin();
    const card = await screen.findByTestId('document-category-c-inv');
    await user.click(within(card).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Rename$/ }));
    const input = within(card).getByLabelText('Category name');
    await user.clear(input);
    await user.type(input, 'Bills');
    expect(within(card).getByText('Changed')).toBeVisible();
    expect(state.rename).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(within(card).queryByText('Changed')).not.toBeInTheDocument();
    expect(within(card).getByRole('heading', { name: 'Invoice' })).toBeVisible();
    expect(state.rename).not.toHaveBeenCalled();
  });

  it('holds dirty access and rename edits on permission loss and restores them', async () => {
    const user = userEvent.setup();
    const view = wrapAdmin();
    const card = await screen.findByTestId('document-category-c-inv');
    await user.click(within(card).getByRole('checkbox', { name: /Finance/ }));
    await user.click(within(card).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Rename$/ }));
    await user.clear(within(card).getByLabelText('Category name'));
    await user.type(within(card).getByLabelText('Category name'), 'Bills');
    state.canManage = false;
    view.rerenderAdmin(view);
    expect(within(card).getByRole('checkbox', { name: /Finance/ })).toBeChecked();
    expect(within(card).getByText('Invoice')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
    state.canManage = true;
    view.rerenderAdmin(view);
    expect(within(card).getByRole('checkbox', { name: /Finance/ })).not.toBeChecked();
    expect(within(card).getByLabelText('Category name')).toHaveValue('Bills');
  });

  it('holds hidden-job-role edits on permission loss and allows local Reset', async () => {
    const user = userEvent.setup();
    const view = wrapAdmin();
    const card = await screen.findByTestId('document-category-c-inv');
    await user.selectOptions(within(card).getByLabelText('Hide from a job role'), 'engineer');
    expect(within(card).getByRole('button', { name: /Show it to Engineer again/ })).toBeInTheDocument();
    state.canManage = false;
    view.rerenderAdmin(view);
    expect(within(card).getByText('None')).toBeInTheDocument();
    expect(within(card).getByText(/unsaved change is kept/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    state.canManage = true;
    view.rerenderAdmin(view);
    expect(within(card).queryByRole('button', { name: /Show it to Engineer again/ })).not.toBeInTheDocument();
    expect(state.setAccess).not.toHaveBeenCalled();
  });

  it('blocks conflicting remote access and rename changes until Reset', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    wrapAdmin(client);
    const card = await screen.findByTestId('document-category-c-inv');
    await user.click(within(card).getByRole('checkbox', { name: /Finance/ }));
    await user.click(within(card).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Rename$/ }));
    await user.clear(within(card).getByLabelText('Category name'));
    await user.type(within(card).getByLabelText('Category name'), 'Bills');
    vi.mocked(repositories.documentCategory.list).mockResolvedValue([cats[0], { ...cats[1], name: 'Remote', roles: ['Engineer', 'Admin'] }]);
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
    expect(within(card).getByLabelText('Category name')).toHaveValue('Bills');
    expect(within(card).getByText(/saved setting changed/i)).toBeInTheDocument();
    expect(state.setAccess).not.toHaveBeenCalled();
    expect(state.rename).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(within(card).getByText('Remote')).toBeInTheDocument();
    expect(within(card).getByRole('checkbox', { name: /Engineer/ })).toBeChecked();
  });

  it('keeps a failed role draft after a sibling create refresh and does not replay the create', async () => {
    const user = userEvent.setup();
    state.setAccess.mockRejectedValueOnce(new Error('Failed'));
    wrapAdmin();
    const card = await screen.findByTestId('document-category-c-inv');
    await user.click(within(card).getByRole('checkbox', { name: /Finance/ }));
    await stageNewCategory(user, 'Sibling');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledTimes(1));
    expect(within(card).getByRole('checkbox', { name: /Finance/ })).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.setAccess).toHaveBeenCalledTimes(2));
    expect(state.create).toHaveBeenCalledTimes(1);
  });

  it('defers new category creation until shared section Save', async () => {
    const user = userEvent.setup();
    wrapAdmin();
    await screen.findByTestId('document-category-c-inv');
    await stageNewCategory(user, 'Commercial approval', [/Finance/]);
    expect(state.create).not.toHaveBeenCalled();
    expect(screen.queryByTestId('document-category-new')).not.toBeInTheDocument();
    const draft = screen.getByTestId(/document-category-draft-/);
    expect(within(draft).getByLabelText('Category name')).toHaveValue('Commercial approval');
    expect(within(draft).getByRole('checkbox', { name: /Finance/ })).toBeChecked();
    expect(within(draft).getByRole('checkbox', { name: /Admin/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledExactlyOnceWith('Commercial approval', ['Finance', 'Admin']));
    await waitFor(() => expect(screen.queryByTestId(/document-category-draft-/)).not.toBeInTheDocument());
  });

  it('resets queued new category drafts without writing', async () => {
    const user = userEvent.setup();
    wrapAdmin();
    await screen.findByTestId('document-category-c-inv');
    await stageNewCategory(user, 'Legal review');
    expect(screen.getByTestId(/document-category-draft-/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByTestId(/document-category-draft-/)).not.toBeInTheDocument();
    expect(state.create).not.toHaveBeenCalled();
  });

  it('blocks save when a draft name is cleared and recovers when restored', async () => {
    const user = userEvent.setup();
    wrapAdmin();
    await screen.findByTestId('document-category-c-inv');
    await stageNewCategory(user, 'Safety plan');
    const draft = screen.getByTestId(/document-category-draft-/);
    const input = within(draft).getByLabelText('Category name');
    await user.clear(input);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(within(draft).getByText('Enter a category name')).toBeInTheDocument();
    expect(state.create).not.toHaveBeenCalled();
    await user.type(input, 'Safety plans');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledExactlyOnceWith('Safety plans', ['Admin']));
  });

  it('recovers from partial create failure without replaying succeeded creates', async () => {
    const user = userEvent.setup();
    state.create
      .mockResolvedValueOnce('id-alpha')
      .mockRejectedValueOnce(new Error('Duplicate category name'))
      .mockResolvedValueOnce('id-beta');
    wrapAdmin();
    await screen.findByTestId('document-category-c-inv');
    await stageNewCategory(user, 'Alpha');
    await stageNewCategory(user, 'Beta');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledTimes(2));
    expect(state.create).toHaveBeenNthCalledWith(1, 'Alpha', ['Admin']);
    expect(state.create).toHaveBeenNthCalledWith(2, 'Beta', ['Admin']);
    const remaining = await screen.findAllByTestId(/document-category-draft-/);
    expect(remaining).toHaveLength(1);
    expect(within(remaining[0]).getByLabelText('Category name')).toHaveValue('Beta');
    expect(within(remaining[0]).getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledTimes(3));
    expect(state.create).toHaveBeenNthCalledWith(3, 'Beta', ['Admin']);
    await waitFor(() => expect(screen.queryByTestId(/document-category-draft-/)).not.toBeInTheDocument());
  });

  it('retains queued drafts and blocks unauthorized writes when manage right is removed', async () => {
    const user = userEvent.setup();
    const view = wrapAdmin();
    await screen.findByTestId('document-category-c-inv');
    await stageNewCategory(user, 'Restricted category');
    state.canManage = false;
    view.rerenderAdmin(view);
    const draft = screen.getByTestId(/document-category-draft-/);
    expect(within(draft).getByLabelText('Category name')).toBeDisabled();
    expect(within(draft).getByRole('checkbox', { name: /Finance/ })).toBeDisabled();
    expect(within(draft).queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
    expect(state.create).not.toHaveBeenCalled();
    state.canManage = true;
    view.rerenderAdmin(view);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledExactlyOnceWith('Restricted category', ['Admin']));
  });

  it('lets a restricted editor discard a local creation without writing', async () => {
    const user = userEvent.setup();
    const view = wrapAdmin();
    await screen.findByTestId('document-category-c-inv');
    await stageNewCategory(user, 'Discard this');
    state.canManage = false;
    view.rerenderAdmin(view);
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByTestId(/document-category-draft-/)).toBeNull();
    expect(state.create).not.toHaveBeenCalled();
  });

  it('withholds cached categories after an access refusal while keeping local Reset available', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    wrapAdmin(client);
    await screen.findByTestId('document-category-c-inv');
    await stageNewCategory(user, 'Private draft');
    vi.mocked(repositories.documentCategory.list).mockRejectedValueOnce(Object.assign(new Error('Denied'), { code: '42501' }));
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
    expect(screen.queryByTestId('document-category-c-inv')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByTestId(/document-category-draft-/)).toBeNull();
    expect(state.create).not.toHaveBeenCalled();
  });

  it('keeps the draft visible and disables Save until the failed category read recovers', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    wrapAdmin(client);
    await screen.findByTestId('document-category-c-inv');
    await stageNewCategory(user, 'Review first');
    vi.mocked(repositories.documentCategory.list).mockRejectedValueOnce(new Error('Unavailable'));
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
    expect(within(screen.getByTestId(/document-category-draft-/)).getByLabelText('Category name')).toHaveValue('Review first');
    expect(state.create).not.toHaveBeenCalled();
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledExactlyOnceWith('Review first', ['Admin']));
  });

  it('stops queued creates when the first refresh fails without replaying the saved category', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    wrapAdmin(client);
    await screen.findByTestId('document-category-c-inv');
    await stageNewCategory(user, 'Alpha');
    await stageNewCategory(user, 'Beta');
    vi.mocked(repositories.documentCategory.list).mockRejectedValueOnce(new Error('Unavailable'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.getByText(/Some changes were not saved/i)).toBeVisible());
    expect(state.create).toHaveBeenCalledExactlyOnceWith('Alpha', ['Admin']);
    expect(within(screen.getByTestId(/document-category-draft-/)).getByLabelText('Category name')).toHaveValue('Beta');
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledTimes(2));
    expect(state.create).toHaveBeenLastCalledWith('Beta', ['Admin']);
  });

  it('does not send a queued create if manage right is removed during an earlier role write', async () => {
    const user = userEvent.setup();
    let finishAccess!: () => void;
    state.setAccess.mockImplementationOnce(() => new Promise<void>((resolve) => { finishAccess = resolve; }));
    const view = wrapAdmin();
    const card = await screen.findByTestId('document-category-c-inv');
    await user.click(within(card).getByRole('checkbox', { name: /Finance/ }));
    await stageNewCategory(user, 'Late category');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.setAccess).toHaveBeenCalled());
    state.canManage = false;
    view.rerenderAdmin(view);
    finishAccess();
    await waitFor(() => expect(screen.getByText(/Some changes were not saved/i)).toBeInTheDocument());
    expect(state.create).not.toHaveBeenCalled();
    expect(screen.getByTestId(/document-category-draft-/)).toBeInTheDocument();
  });

  it('completes a queued create followed by a role edit in the same Save pass', async () => {
    const user = userEvent.setup();
    wrapAdmin();
    const card = await screen.findByTestId('document-category-c-inv');
    await stageNewCategory(user, 'Combined category', [/Executive/]);
    await user.click(within(card).getByRole('checkbox', { name: /Finance/ }));
    expect(state.create).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledExactlyOnceWith('Combined category', ['Executive', 'Admin']));
    await waitFor(() => expect(state.setAccess).toHaveBeenCalledExactlyOnceWith('c-inv', ['Admin'], [], ['Finance', 'Admin']));
  });
});

describe('Administration › Document categories (deferred archive and restore)', () => {
  const archivedCat: DocumentCategory = {
    id: 'c-old',
    name: 'Legacy',
    is_system: false,
    sort_order: 30,
    archived_at: '2026-12-01T00:00:00Z',
    roles: ['Admin'],
  };
  const catsWithArchived: DocumentCategory[] = [...cats, archivedCat];

  const wrapAdmin = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => {
    const tree = () => (
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <ToastProvider>
            <SettingsSaveProvider administration>
              <SettingsSaveAction />
              <AdministrationDocumentCategories />
            </SettingsSaveProvider>
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>
    );
    return { ...render(tree()), rerenderAdmin: (view: ReturnType<typeof render>) => view.rerender(tree()) };
  };

  const confirmArchive = async (user: ReturnType<typeof userEvent.setup>, card: HTMLElement) => {
    await user.click(within(card).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Archive$/ }));
    await user.click(within(await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'))).getByRole('button', { name: /^Archive$/ }));
  };

  const clickRestore = async (user: ReturnType<typeof userEvent.setup>, card: HTMLElement) => {
    await user.click(within(card).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Restore$/ }));
  };

  it('saves an archived category rename without restoring it', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(catsWithArchived);
    wrapAdmin();
    const card = await screen.findByTestId('document-category-c-old');
    await user.click(within(card).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    const input = within(card).getByLabelText('Category name');
    await user.clear(input);
    await user.type(input, 'Prior agreements');
    expect(state.rename).not.toHaveBeenCalled();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue([...cats, { ...archivedCat, name: 'Prior agreements' }]);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.rename).toHaveBeenCalledExactlyOnceWith('c-old', 'Prior agreements'));
    expect(await within(card).findByRole('heading', { name: 'Prior agreements' })).toBeVisible();
    expect(within(card).getByText('Archived')).toBeVisible();
    expect(state.restore).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });

  it('holds both status drafts on read failure and lets Reset discard them', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(catsWithArchived);
    wrapAdmin(client);
    await confirmArchive(user, await screen.findByTestId('document-category-c-inv'));
    await clickRestore(user, screen.getByTestId('document-category-c-old'));
    vi.mocked(repositories.documentCategory.list).mockRejectedValueOnce(new Error('Unavailable'));
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
    expect(screen.getByText('Pending archive')).toBeVisible();
    expect(screen.getByText('Pending restore')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByText('Pending archive')).toBeNull();
    expect(screen.queryByText('Pending restore')).toBeNull();
    expect(state.archive).not.toHaveBeenCalled();
    expect(state.restore).not.toHaveBeenCalled();
  });

  it('stages archive after confirmation until shared section Save', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(catsWithArchived);
    wrapAdmin();
    const card = await screen.findByTestId('document-category-c-inv');
    await confirmArchive(user, card);
    expect(state.archive).not.toHaveBeenCalled();
    expect(within(card).getByText('Pending archive')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.archive).toHaveBeenCalledExactlyOnceWith('c-inv'));
    await waitFor(() => expect(within(card).queryByText('Pending archive')).not.toBeInTheDocument());
  });

  it('stages restore until shared section Save while keeping the saved Archived badge visible', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(catsWithArchived);
    wrapAdmin();
    const card = await screen.findByTestId('document-category-c-old');
    await clickRestore(user, card);
    expect(state.restore).not.toHaveBeenCalled();
    expect(within(card).getByText('Archived')).toBeInTheDocument();
    expect(within(card).getByText('Pending restore')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.restore).toHaveBeenCalledExactlyOnceWith('c-old'));
    await waitFor(() => expect(within(card).queryByText('Pending restore')).not.toBeInTheDocument());
  });

  it('supports undoing a staged archive or restore and resetting all pending status changes', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(catsWithArchived);
    wrapAdmin();
    const liveCard = await screen.findByTestId('document-category-c-inv');
    const oldCard = await screen.findByTestId('document-category-c-old');
    await confirmArchive(user, liveCard);
    await clickRestore(user, oldCard);
    await user.click(within(liveCard).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Undo archive$/ }));
    expect(within(liveCard).queryByText('Pending archive')).not.toBeInTheDocument();
    expect(within(oldCard).getByText('Pending restore')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(within(oldCard).queryByText('Pending restore')).not.toBeInTheDocument();
    expect(state.archive).not.toHaveBeenCalled();
    expect(state.restore).not.toHaveBeenCalled();
  });

  it('recovers from partial archive and restore failure without replaying succeeded writes', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(catsWithArchived);
    state.archive.mockResolvedValueOnce(undefined);
    state.restore
      .mockRejectedValueOnce(new Error('Restore refused'))
      .mockResolvedValueOnce(undefined);
    wrapAdmin();
    const liveCard = await screen.findByTestId('document-category-c-inv');
    const oldCard = await screen.findByTestId('document-category-c-old');
    await confirmArchive(user, liveCard);
    await clickRestore(user, oldCard);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.archive).toHaveBeenCalledExactlyOnceWith('c-inv'));
    await waitFor(() => expect(state.restore).toHaveBeenCalledExactlyOnceWith('c-old'));
    expect(within(liveCard).queryByText('Pending archive')).not.toBeInTheDocument();
    expect(within(oldCard).getByText('Pending restore')).toBeInTheDocument();
    expect(within(oldCard).getByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.restore).toHaveBeenCalledTimes(2));
    expect(state.archive).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(within(oldCard).queryByText('Pending restore')).not.toBeInTheDocument());
  });

  it('retains pending archive and restore drafts and blocks unauthorized writes when manage right is removed', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(catsWithArchived);
    const view = wrapAdmin();
    const liveCard = await screen.findByTestId('document-category-c-inv');
    const oldCard = await screen.findByTestId('document-category-c-old');
    await confirmArchive(user, liveCard);
    await clickRestore(user, oldCard);
    state.canManage = false;
    view.rerenderAdmin(view);
    expect(within(liveCard).getByText('Pending archive')).toBeInTheDocument();
    expect(within(oldCard).getByText('Pending restore')).toBeInTheDocument();
    expect(within(liveCard).queryByRole('button', { name: /More actions/ })).not.toBeInTheDocument();
    expect(within(oldCard).queryByRole('button', { name: /More actions/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
    expect(state.archive).not.toHaveBeenCalled();
    expect(state.restore).not.toHaveBeenCalled();
    state.canManage = true;
    view.rerenderAdmin(view);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.archive).toHaveBeenCalledExactlyOnceWith('c-inv'));
    await waitFor(() => expect(state.restore).toHaveBeenCalledExactlyOnceWith('c-old'));
  });

  it('does not send a queued archive if manage right is removed during an earlier role write', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(catsWithArchived);
    let finishAccess!: () => void;
    state.setAccess.mockImplementationOnce(() => new Promise<void>((resolve) => { finishAccess = resolve; }));
    const view = wrapAdmin();
    const drawCard = await screen.findByTestId('document-category-c-draw');
    const liveCard = await screen.findByTestId('document-category-c-inv');
    await user.click(within(drawCard).getByRole('checkbox', { name: /Finance/ }));
    await confirmArchive(user, liveCard);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.setAccess).toHaveBeenCalled());
    state.canManage = false;
    view.rerenderAdmin(view);
    finishAccess();
    await waitFor(() => expect(screen.getByText(/Some changes were not saved/i)).toBeInTheDocument());
    expect(state.archive).not.toHaveBeenCalled();
    expect(within(liveCard).getByText('Pending archive')).toBeInTheDocument();
  });

  it('runs role, rename, create, archive, and restore together in one Save pass', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(catsWithArchived);
    wrapAdmin();
    const drawCard = await screen.findByTestId('document-category-c-draw');
    const liveCard = await screen.findByTestId('document-category-c-inv');
    const oldCard = await screen.findByTestId('document-category-c-old');
    await user.click(within(drawCard).getByRole('checkbox', { name: /Finance/ }));
    await user.click(within(liveCard).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Rename$/ }));
    const input = within(liveCard).getByLabelText('Category name');
    await user.clear(input);
    await user.type(input, 'Bills');
    await confirmArchive(user, liveCard);
    await clickRestore(user, oldCard);
    await user.click(screen.getByRole('button', { name: 'New category' }));
    const form = await screen.findByTestId('document-category-new');
    await user.type(within(form).getByLabelText(/Category name/i), 'Legal');
    await user.click(screen.getByRole('button', { name: /Create category/i }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.setAccess).toHaveBeenCalledExactlyOnceWith('c-draw', ['Executive', 'Project Manager', 'Engineer', 'Admin'], [], ALL));
    await waitFor(() => expect(state.rename).toHaveBeenCalledExactlyOnceWith('c-inv', 'Bills'));
    await waitFor(() => expect(state.create).toHaveBeenCalledExactlyOnceWith('Legal', ['Admin']));
    await waitFor(() => expect(state.archive).toHaveBeenCalledExactlyOnceWith('c-inv'));
    await waitFor(() => expect(state.restore).toHaveBeenCalledExactlyOnceWith('c-old'));
  });

  it('restores immediately in standalone mode', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(catsWithArchived);
    wrap();
    const oldCard = await screen.findByTestId('document-category-c-old');
    await clickRestore(user, oldCard);
    await waitFor(() => expect(state.restore).toHaveBeenCalledExactlyOnceWith('c-old'));
  });
});

describe('Administration › Document categories (deferred reorder)', () => {
  const thirdCat: DocumentCategory = {
    id: 'c-con',
    name: 'Contract',
    is_system: false,
    sort_order: 30,
    archived_at: null,
    roles: ['Executive', 'Admin'],
  };
  const archivedCat: DocumentCategory = {
    id: 'c-old',
    name: 'Legacy',
    is_system: false,
    sort_order: 40,
    archived_at: '2026-12-01T00:00:00Z',
    roles: ['Admin'],
  };
  const threeLive: DocumentCategory[] = [...cats, thirdCat];
  const threeLiveWithArchived: DocumentCategory[] = [...threeLive, archivedCat];

  const wrapAdmin = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => {
    const tree = () => (
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <ToastProvider>
            <SettingsSaveProvider administration>
              <SettingsSaveAction />
              <AdministrationDocumentCategories />
            </SettingsSaveProvider>
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>
    );
    return { ...render(tree()), rerenderAdmin: (view: ReturnType<typeof render>) => view.rerender(tree()) };
  };

  const liveOrder = () => {
    const list = screen.getByRole('list', { name: 'Document categories' });
    return within(list).getAllByRole('listitem').map((el) => el.getAttribute('data-testid'));
  };

  const moveRow = async (user: ReturnType<typeof userEvent.setup>, id: string, dir: 'Move up' | 'Move down') => {
    const card = screen.getByTestId(`document-category-${id}`);
    await user.click(within(card).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(`^${dir}$`) }));
  };

  it('stages move up and move down without writing until shared section Save', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(threeLive);
    wrapAdmin();
    await screen.findByTestId('document-category-c-con');
    expect(liveOrder()).toEqual(['document-category-c-draw', 'document-category-c-inv', 'document-category-c-con']);

    await moveRow(user, 'c-inv', 'Move up');
    expect(liveOrder()).toEqual(['document-category-c-inv', 'document-category-c-draw', 'document-category-c-con']);
    expect(state.reorder).not.toHaveBeenCalled();

    await moveRow(user, 'c-draw', 'Move down');
    expect(liveOrder()).toEqual(['document-category-c-inv', 'document-category-c-con', 'document-category-c-draw']);
    expect(state.reorder).not.toHaveBeenCalled();

    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.reorder).toHaveBeenCalledExactlyOnceWith(['c-inv', 'c-con', 'c-draw']));
  });

  it('supports undo via reverse moves and Reset without writing', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(threeLive);
    wrapAdmin();
    await screen.findByTestId('document-category-c-con');

    await moveRow(user, 'c-inv', 'Move up');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await moveRow(user, 'c-inv', 'Move down');
    expect(liveOrder()).toEqual(['document-category-c-draw', 'document-category-c-inv', 'document-category-c-con']);
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(state.reorder).not.toHaveBeenCalled();

    await moveRow(user, 'c-inv', 'Move up');
    expect(liveOrder()).toEqual(['document-category-c-inv', 'document-category-c-draw', 'document-category-c-con']);
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(liveOrder()).toEqual(['document-category-c-draw', 'document-category-c-inv', 'document-category-c-con']);
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(state.reorder).not.toHaveBeenCalled();
  });

  it('recovers from reorder failure without losing staged order and clears after retry', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(threeLive);
    state.reorder
      .mockRejectedValueOnce(new Error('Reorder refused'))
      .mockResolvedValueOnce(undefined);
    wrapAdmin();
    await screen.findByTestId('document-category-c-con');

    await moveRow(user, 'c-inv', 'Move up');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.reorder).toHaveBeenCalledTimes(1));
    expect(liveOrder()).toEqual(['document-category-c-inv', 'document-category-c-draw', 'document-category-c-con']);
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();

    vi.mocked(repositories.documentCategory.list).mockResolvedValue([threeLive[1], threeLive[0], threeLive[2]]);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.reorder).toHaveBeenCalledTimes(2));
    expect(state.reorder).toHaveBeenNthCalledWith(2, ['c-inv', 'c-draw', 'c-con']);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument());
  });

  it('does not replay a succeeded reorder when another queued change fails on Save', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(threeLive);
    state.create
      .mockRejectedValueOnce(new Error('Duplicate category'))
      .mockResolvedValueOnce('id-legal');
    wrapAdmin();
    await screen.findByTestId('document-category-c-con');

    await user.click(screen.getByRole('button', { name: 'New category' }));
    const form = await screen.findByTestId('document-category-new');
    await user.type(within(form).getByLabelText(/Category name/i), 'Legal');
    await user.click(screen.getByRole('button', { name: /Create category/i }));
    await moveRow(user, 'c-inv', 'Move up');

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(state.reorder).toHaveBeenCalledExactlyOnceWith(['c-inv', 'c-draw', 'c-con']));
    expect(screen.getByTestId(/document-category-draft-/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledTimes(2));
    expect(state.reorder).toHaveBeenCalledTimes(1);
  });

  it('holds staged reorder on read failure or access refusal while keeping Reset available', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(threeLive);
    wrapAdmin(client);
    await screen.findByTestId('document-category-c-con');

    await moveRow(user, 'c-inv', 'Move up');
    vi.mocked(repositories.documentCategory.list).mockRejectedValueOnce(new Error('Unavailable'));
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
    expect(liveOrder()).toEqual(['document-category-c-inv', 'document-category-c-draw', 'document-category-c-con']);
    expect(state.reorder).not.toHaveBeenCalled();

    vi.mocked(repositories.documentCategory.list).mockRejectedValueOnce(Object.assign(new Error('Denied'), { code: '42501' }));
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(screen.queryByTestId('document-category-c-inv')).toBeNull());
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(state.reorder).not.toHaveBeenCalled();
  });

  it('retains staged order and blocks unauthorized writes when manage right is removed', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(threeLive);
    const view = wrapAdmin();
    await screen.findByTestId('document-category-c-con');

    await moveRow(user, 'c-inv', 'Move up');
    state.canManage = false;
    view.rerenderAdmin(view);
    expect(liveOrder()).toEqual(['document-category-c-inv', 'document-category-c-draw', 'document-category-c-con']);
    expect(within(screen.getByTestId('document-category-c-inv')).queryByRole('button', { name: /More actions/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
    expect(state.reorder).not.toHaveBeenCalled();

    state.canManage = true;
    view.rerenderAdmin(view);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.reorder).toHaveBeenCalledExactlyOnceWith(['c-inv', 'c-draw', 'c-con']));
  });

  it('stops a queued reorder if manage right is removed during an earlier write', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(threeLive);
    let finishAccess!: () => void;
    state.setAccess.mockImplementationOnce(() => new Promise<void>((resolve) => { finishAccess = resolve; }));
    const view = wrapAdmin();
    const drawCard = await screen.findByTestId('document-category-c-draw');
    await user.click(within(drawCard).getByRole('checkbox', { name: /Finance/ }));
    await moveRow(user, 'c-inv', 'Move up');

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.setAccess).toHaveBeenCalled());
    state.canManage = false;
    view.rerenderAdmin(view);
    finishAccess();
    await waitFor(() => expect(screen.getByText(/Some changes were not saved/i)).toBeInTheDocument());
    expect(state.reorder).not.toHaveBeenCalled();
    expect(liveOrder()).toEqual(['document-category-c-inv', 'document-category-c-draw', 'document-category-c-con']);
  });

  it('stops a queued reorder when an earlier write refresh fails', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(threeLive);
    wrapAdmin(client);
    const drawCard = await screen.findByTestId('document-category-c-draw');
    await user.click(within(drawCard).getByRole('checkbox', { name: /Finance/ }));
    await moveRow(user, 'c-inv', 'Move up');

    vi.mocked(repositories.documentCategory.list).mockRejectedValueOnce(new Error('Unavailable'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.getByText(/Some changes were not saved/i)).toBeVisible());
    expect(state.setAccess).toHaveBeenCalledTimes(1);
    expect(state.reorder).not.toHaveBeenCalled();
    expect(liveOrder()).toEqual(['document-category-c-inv', 'document-category-c-draw', 'document-category-c-con']);
  });

  it('reconciles staged order with changed live membership', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(threeLive);
    wrapAdmin(client);
    await screen.findByTestId('document-category-c-con');

    await moveRow(user, 'c-con', 'Move up');
    expect(liveOrder()).toEqual(['document-category-c-draw', 'document-category-c-con', 'document-category-c-inv']);

    const changedLive: DocumentCategory[] = [
      { ...threeLive[0], archived_at: '2026-12-02T00:00:00Z' },
      threeLive[1],
      threeLive[2],
      { id: 'c-new', name: 'Permits', is_system: false, sort_order: 40, archived_at: null, roles: ['Admin'] },
    ];
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(changedLive);
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(liveOrder()).toEqual(['document-category-c-con', 'document-category-c-inv', 'document-category-c-new']));

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.reorder).toHaveBeenCalledExactlyOnceWith(['c-con', 'c-inv', 'c-new']));
  });

  it('runs role, rename, create, archive, restore, and reorder together in one Save pass', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(threeLiveWithArchived);
    wrapAdmin();
    const drawCard = await screen.findByTestId('document-category-c-draw');
    const invCard = screen.getByTestId('document-category-c-inv');
    const oldCard = screen.getByTestId('document-category-c-old');

    await user.click(within(drawCard).getByRole('checkbox', { name: /Finance/ }));
    await user.click(within(invCard).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Rename$/ }));
    const input = within(invCard).getByLabelText('Category name');
    await user.clear(input);
    await user.type(input, 'Bills');
    await user.click(within(invCard).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Archive$/ }));
    await user.click(within(await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'))).getByRole('button', { name: /^Archive$/ }));
    await user.click(within(oldCard).getByRole('button', { name: /More actions/ }));
    await user.click(await screen.findByRole('menuitem', { name: /^Restore$/ }));
    await user.click(screen.getByRole('button', { name: 'New category' }));
    const form = await screen.findByTestId('document-category-new');
    await user.type(within(form).getByLabelText(/Category name/i), 'Legal');
    await user.click(screen.getByRole('button', { name: /Create category/i }));
    await moveRow(user, 'c-con', 'Move up');

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.setAccess).toHaveBeenCalledExactlyOnceWith('c-draw', ['Executive', 'Project Manager', 'Engineer', 'Admin'], [], ALL));
    await waitFor(() => expect(state.rename).toHaveBeenCalledExactlyOnceWith('c-inv', 'Bills'));
    await waitFor(() => expect(state.create).toHaveBeenCalledExactlyOnceWith('Legal', ['Admin']));
    await waitFor(() => expect(state.archive).toHaveBeenCalledExactlyOnceWith('c-inv'));
    await waitFor(() => expect(state.restore).toHaveBeenCalledExactlyOnceWith('c-old'));
    await waitFor(() => expect(state.reorder).toHaveBeenCalledExactlyOnceWith(['c-draw', 'c-con', 'c-inv']));
  });

  it('reorders immediately in standalone mode', async () => {
    const user = userEvent.setup();
    vi.mocked(repositories.documentCategory.list).mockResolvedValue(threeLive);
    wrap();
    await screen.findByTestId('document-category-c-con');
    await moveRow(user, 'c-draw', 'Move down');
    await waitFor(() => expect(state.reorder).toHaveBeenCalledExactlyOnceWith(['c-inv', 'c-draw', 'c-con']));
  });
});
