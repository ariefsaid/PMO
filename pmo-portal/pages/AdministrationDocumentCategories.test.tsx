import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import { MemoryRouter } from 'react-router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { DocumentCategory } from '@/src/lib/db/documentCategories';

const state = vi.hoisted(() => ({ canManage: true, setAccess: vi.fn(), create: vi.fn(), archive: vi.fn(), rename: vi.fn() }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => state.canManage }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    documentCategory: {
      list: vi.fn(),
      setAccess: (...a: unknown[]) => state.setAccess(...a),
      create: (...a: unknown[]) => state.create(...a),
      archive: (...a: unknown[]) => state.archive(...a),
      rename: (...a: unknown[]) => state.rename(...a), restore: vi.fn(), reorder: vi.fn(),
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
    await waitFor(() => expect(state.setAccess).toHaveBeenCalledWith('c-inv', ['Executive', 'Admin'], []));
  });

  it('saves role and name drafts after a slow role write', async () => {
    const user = userEvent.setup();
    let resolveAccess!: () => void;
    state.setAccess.mockImplementation(() => new Promise<void>((resolve) => { resolveAccess = resolve; }));
    state.rename.mockResolvedValue(undefined);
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
    await waitFor(() => expect(state.setAccess).toHaveBeenCalledWith('c-inv', ['Admin'], []));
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
    expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
    expect(state.create).not.toHaveBeenCalled();
    state.canManage = true;
    view.rerenderAdmin(view);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledExactlyOnceWith('Restricted category', ['Admin']));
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
    await waitFor(() => expect(state.setAccess).toHaveBeenCalledExactlyOnceWith('c-inv', ['Admin'], []));
  });
});
