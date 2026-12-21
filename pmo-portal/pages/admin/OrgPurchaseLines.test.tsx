import { MemoryRouter } from "react-router";
import { SettingsSaveProvider, SettingsSaveAction } from "@/src/components/admin/SettingsSave";
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  get: vi.fn(), set: vi.fn(), list: vi.fn(), save: vi.fn(), archive: vi.fn(), canManage: true,
}));
vi.mock('@/src/lib/db/procurementLinePlanning', () => ({
  getPurchaseLinePlanning: h.get, setPurchaseLinePlanning: h.set, listPurchaseLineCategories: h.list,
  savePurchaseLineCategory: h.save, archivePurchaseLineCategory: h.archive,
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o' } }) }));

import OrgPurchaseLines from './OrgPurchaseLines';

const cat = (id: string, name: string, archived_at: string | null = null) => ({ id, name, archived_at, org_id: 'o', position: 1, created_at: '' });
const renderIt = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><OrgPurchaseLines /></QueryClientProvider>,
);

describe('AC-PLP-011 OrgPurchaseLines', () => {
  beforeEach(() => { vi.clearAllMocks(); h.canManage = true; h.list.mockResolvedValue([]); });

  it('offers no switch: line planning is on for everyone (#2746) and the category list shows', async () => {
    h.get.mockResolvedValue(true);
    renderIt();
    expect(await screen.findByTestId('line-category-list')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('while line planning reads off (the module is off) no category list shows', async () => {
    h.get.mockResolvedValue(false);
    renderIt();
    await waitFor(() => expect(h.get).toHaveBeenCalled());
    expect(screen.queryByTestId('line-category-list')).toBeNull();
  });

  it('an Admin adds, renames and retires a category', async () => {
    h.get.mockResolvedValue(true);
    h.list.mockResolvedValue([cat('c1', 'Alpha'), cat('c2', 'Gone', '2026-01-01')]);
    h.save.mockResolvedValue('c3');
    h.archive.mockResolvedValue(undefined);
    renderIt();
    await screen.findByText('Alpha');
    expect(screen.queryByText('Gone')).toBeNull();

    await userEvent.type(screen.getByRole('textbox', { name: 'Category name' }), 'Beta');
    await userEvent.click(screen.getByRole('button', { name: 'Add category' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith(null, 'Beta'));

    await userEvent.click(screen.getByRole('button', { name: 'Rename' }));
    const box = screen.getAllByRole('textbox', { name: 'Category name' })[0];
    await userEvent.clear(box);
    await userEvent.type(box, 'Alpha 2');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith('c1', 'Alpha 2'));

    await userEvent.click(screen.getByRole('button', { name: 'Retire' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retire category' }));
    await waitFor(() => expect(h.archive).toHaveBeenCalledWith('c1'));
  });

  it('a non-Admin sees no controls', async () => {
    h.canManage = false;
    h.get.mockResolvedValue(true);
    h.list.mockResolvedValue([cat('c1', 'Alpha')]);
    renderIt();
    await screen.findByText('Alpha');
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rename' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add category' })).toBeNull();
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
  });

  it('a refused save shows the reason', async () => {
    h.get.mockResolvedValue(true);
    h.save.mockRejectedValue(new Error('Only an Admin can change purchase rules.'));
    renderIt();
    await userEvent.type(await screen.findByRole('textbox', { name: 'Category name' }), 'Beta');
    await userEvent.click(screen.getByRole('button', { name: 'Add category' }));
    expect(await screen.findByText(/Only an Admin can change purchase rules/)).toBeInTheDocument();
  });
});

it('defers category additions and retirements and resets unfinished edits', async () => {
  vi.clearAllMocks();
  h.canManage = true;
  h.get.mockResolvedValue(true);
  h.list.mockResolvedValue([cat('c1', 'Alpha')]);
  h.save.mockResolvedValue('c2');
  h.archive.mockResolvedValue(undefined);
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <SettingsSaveProvider administration><OrgPurchaseLines /><SettingsSaveAction /></SettingsSaveProvider>
  </QueryClientProvider></MemoryRouter>);
  await userEvent.click(await screen.findByRole('button', { name: 'Rename' }));
  await userEvent.type(screen.getAllByRole('textbox')[0], ' draft');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByText('Alpha')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Retire' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Retire category' }));
  await userEvent.type(screen.getByLabelText('Category name'), 'Beta{Enter}');
  expect(screen.getAllByText('Changed').length).toBeGreaterThan(0);
  expect(h.archive).not.toHaveBeenCalled();
  expect(h.save).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.save).toHaveBeenCalledWith(null, 'Beta'));
  expect(h.archive).toHaveBeenCalledWith('c1');
});

it('identifies a held draft if line planning is switched off', async () => {
  h.canManage = true; h.get.mockResolvedValue(true); h.list.mockResolvedValue([]);
  const client = new QueryClient();
  render(<MemoryRouter><QueryClientProvider client={client}><SettingsSaveProvider administration>
    <OrgPurchaseLines /><SettingsSaveAction />
  </SettingsSaveProvider></QueryClientProvider></MemoryRouter>);
  await userEvent.type(await screen.findByLabelText('Category name'), 'Draft{Enter}');
  client.setQueryData(['org-purchase-line-planning', 'o'], false);
  expect(await screen.findByText(/unsaved changes are held/i)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

it('waits for category invalidation before completing a shared save', async () => {
  h.canManage = true; h.get.mockResolvedValue(true); h.list.mockResolvedValue([]); h.save.mockResolvedValue('c1');
  const client = new QueryClient();
  let finish!: () => void;
  const invalidate = vi.spyOn(client, 'invalidateQueries').mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
  render(<MemoryRouter><QueryClientProvider client={client}><SettingsSaveProvider administration>
    <OrgPurchaseLines /><SettingsSaveAction />
  </SettingsSaveProvider></QueryClientProvider></MemoryRouter>);
  await userEvent.type(await screen.findByLabelText('Category name'), 'New{Enter}');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(invalidate).toHaveBeenCalled());
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  finish();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Saving…' })).not.toBeInTheDocument());
});

it('holds a rename when the preceding add refreshes a changed category', async () => {
  vi.clearAllMocks(); h.canManage = true; h.get.mockResolvedValue(true);
  h.list.mockResolvedValueOnce([cat('c1', 'Alpha')]).mockResolvedValue([cat('c1', 'Remote name')]);
  h.save.mockResolvedValue('c2');
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SettingsSaveProvider administration>
    <OrgPurchaseLines /><SettingsSaveAction />
  </SettingsSaveProvider></QueryClientProvider></MemoryRouter>);
  await userEvent.type(await screen.findByLabelText('Category name'), 'Beta{Enter}');
  await userEvent.click(screen.getByRole('button', { name: 'Rename' }));
  await userEvent.type(screen.getAllByLabelText('Category name')[0], ' revised');
  await userEvent.click(screen.getByRole('button', { name: 'Apply name' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText(/This row changed/)).toBeVisible();
  expect(h.save).toHaveBeenCalledTimes(1);
  expect(h.save).toHaveBeenCalledWith(null, 'Beta');
  expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

it('keeps the draft and disables section Save until a background read settles', async () => {
  vi.clearAllMocks(); h.canManage = true; h.get.mockResolvedValue(true);
  const rows = [cat('c1', 'Alpha')];
  h.list.mockResolvedValue(rows);
  const client = new QueryClient();
  render(<MemoryRouter><QueryClientProvider client={client}><SettingsSaveProvider administration>
    <OrgPurchaseLines /><SettingsSaveAction />
  </SettingsSaveProvider></QueryClientProvider></MemoryRouter>);
  await userEvent.type(await screen.findByLabelText('Category name'), 'New{Enter}');
  const save = screen.getByRole('button', { name: 'Save changes' });
  expect(save).toBeEnabled();
  let finish!: () => void;
  h.list.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(rows); }));
  const refresh = client.invalidateQueries();
  try {
    await waitFor(() => expect(save).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
    expect(h.save).not.toHaveBeenCalled();
  } finally {
    finish();
    await refresh;
  }
  await waitFor(() => expect(save).toBeEnabled());
  await userEvent.click(save);
  await waitFor(() => expect(h.save).toHaveBeenCalledExactlyOnceWith(null, 'New'));
});
