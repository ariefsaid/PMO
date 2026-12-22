import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * MP 3.12: the organisation's work-order cost categories — the list every work-order plan cost picker
 * offers. An active Admin adds, renames, archives and restores one; everyone else reads it. RLS and the
 * guarded RPCs of migration 3039 are the authority; the write gate is UX only.
 */
const h = vi.hoisted(() => ({
  role: 'Admin' as string,
  rows: [] as Array<Record<string, string | null>>,
  state: 'ready' as 'ready' | 'loading' | 'error',
  refetch: vi.fn(),
  create: vi.fn(), rename: vi.fn(), archive: vi.fn(), restore: vi.fn(),
}));
vi.mock('@/src/hooks/useWorkOrderCostCategories', () => ({
  WORK_ORDER_COST_CATEGORIES_KEY: ['work-order-cost-categories'],
  useWorkOrderCostCategories: () => ({
    data: h.state === 'ready' ? h.rows : undefined,
    isPending: h.state === 'loading',
    isError: h.state === 'error',
    isFetching: false,
    refetch: h.refetch,
  }),
  useCanManageWorkOrderCostCategories: () => h.role === 'Admin',
}));
vi.mock('@/src/lib/repositories/workOrderCostCategories', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/repositories/workOrderCostCategories')>()),
  workOrderCostCategoryRepository: { create: h.create, rename: h.rename, archive: h.archive, restore: h.restore },
}));
import CostCategories from './CostCategories';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'c1', org_id: 'org-1', code: 'LAB', name: 'Labour', archived_at: null,
  created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', ...over,
});

const setup = () => {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ToastProvider><CostCategories /></ToastProvider></QueryClientProvider></MemoryRouter>);
  return userEvent.setup();
};

const setupShared = async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ToastProvider>
    <SettingsSaveProvider administration><CostCategories /><SettingsSaveAction /></SettingsSaveProvider>
  </ToastProvider></QueryClientProvider></MemoryRouter>);
  return userEvent.setup();
};

const openArchived = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByText(/^Archived \(/));
};

beforeEach(() => {
  h.role = 'Admin'; h.state = 'ready';
  h.rows = [row(), row({ id: 'c2', code: 'MAT', name: 'Materials' })];
  h.refetch.mockReset();
  h.create.mockReset().mockResolvedValue(undefined);
  h.rename.mockReset().mockResolvedValue(undefined);
  h.archive.mockReset().mockResolvedValue(undefined);
  h.restore.mockReset().mockResolvedValue(undefined);
});

describe('MP 3.12 cost categories (Admin settings)', () => {
  it('lists the live categories by code and name with the archived group beside them', async () => {
    h.rows = [...h.rows, row({ id: 'c3', code: 'SIT', name: 'Site overheads', archived_at: '2026-11-12T00:00:00Z' })];
    const user = setup();
    const section = screen.getByRole('region', { name: 'Cost categories' });
    expect(within(section).getByText('Your organisation\'s cost kinds for work-order plans')).toBeVisible();
    expect(within(section).getByText('LAB')).toBeVisible();
    expect(within(section).getByText('Labour')).toBeVisible();
    expect(within(within(section).getAllByRole('table')[0]).getByRole('columnheader', { name: 'Code' })).toBeVisible();
    expect(within(section).getByText('Archived (1)')).toBeVisible();
    await openArchived(user);
    expect(within(section).getByText('SIT')).toBeVisible();
    expect(within(section).getByText(/^Archived .*2026/)).toBeVisible();
  });

  it('an Admin adds a category with a trimmed code and name', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Add cost category' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Code/), '  EQP ');
    await user.type(within(dialog).getByLabelText(/Name/), ' Equipment ');
    await user.click(within(dialog).getByRole('button', { name: 'Add cost category' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith({ code: 'EQP', name: 'Equipment' }));
  });

  it('an Admin renames a category; the code stays fixed', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Edit Labour' }));
    const dialog = screen.getByRole('dialog');
    const code = within(dialog).getByLabelText(/Code/) as HTMLInputElement;
    expect(code).toHaveValue('LAB');
    expect(code).toHaveAttribute('readonly');
    const name = within(dialog).getByLabelText(/Name/);
    await user.clear(name); await user.type(name, 'Labour revised');
    await user.click(within(dialog).getByRole('button', { name: 'Save category' }));
    await waitFor(() => expect(h.rename).toHaveBeenCalledWith({ id: 'c1', updated_at: '2026-11-01T00:00:00Z' }, 'Labour revised'));
  });

  it('an Admin can edit an archived row, so a refused restore has a way out', async () => {
    h.rows = [row({ id: 'c2', code: 'SIT', name: 'Site overheads', archived_at: '2026-11-12T00:00:00Z', updated_at: '2026-11-12T00:00:00Z' })];
    const user = setup();
    await openArchived(user);
    await user.click(screen.getByRole('button', { name: 'Edit Site overheads' }));
    const dialog = screen.getByRole('dialog');
    const name = within(dialog).getByLabelText(/Name/);
    await user.clear(name); await user.type(name, 'Site overhead');
    await user.click(within(dialog).getByRole('button', { name: 'Save category' }));
    await waitFor(() => expect(h.rename).toHaveBeenCalledWith({ id: 'c2', updated_at: '2026-11-12T00:00:00Z' }, 'Site overhead'));
  });

  it('an Admin archives a category after confirming; existing plan lines keep it', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Archive Labour' }));
    const confirm = screen.getByRole('dialog');
    expect(confirm).toHaveTextContent(/Plan lines that already name it keep it/);
    await user.click(within(confirm).getByRole('button', { name: 'Archive category' }));
    await waitFor(() => expect(h.archive).toHaveBeenCalledWith({ id: 'c1', updated_at: '2026-11-01T00:00:00Z' }));
  });

  it('an Admin restores an archived category without a confirmation', async () => {
    h.rows = [row({ id: 'c2', code: 'SIT', name: 'Site overheads', archived_at: '2026-11-12T00:00:00Z', updated_at: '2026-11-12T00:00:00Z' })];
    const user = setup();
    await openArchived(user);
    await user.click(screen.getByRole('button', { name: 'Restore Site overheads' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(h.restore).toHaveBeenCalledWith({ id: 'c2', updated_at: '2026-11-12T00:00:00Z' }));
  });

  it('a duplicate live code or name is refused with its reason, in the form', async () => {
    const { AppError } = await import('@/src/lib/appError');
    h.create.mockRejectedValue(new AppError('an active work order cost category already uses this name', '23505'));
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Add cost category' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Code/), 'EQP');
    await user.type(within(dialog).getByLabelText(/Name/), 'Materials');
    await user.click(within(dialog).getByRole('button', { name: 'Add cost category' }));
    expect(await screen.findAllByText('Another live category already uses this code or name.')).not.toHaveLength(0);
  });

  it('a code over 20 or a name over 120 characters is flagged and cannot be saved', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Add cost category' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Code/), 'X'.repeat(21));
    await user.type(within(dialog).getByLabelText(/Name/), 'Long');
    expect(within(dialog).getByText('Use 20 characters or fewer.')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Add cost category' })).toBeDisabled();
  });

  it('a non-Admin sees the list without add, edit, archive or restore', async () => {
    for (const role of ['Finance', 'Project Manager', 'Executive']) {
      h.role = role;
      h.rows = [row(), row({ id: 'c2', code: 'SIT', name: 'Site overheads', archived_at: '2026-11-12T00:00:00Z' })];
      const { unmount } = render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ToastProvider><CostCategories /></ToastProvider></QueryClientProvider></MemoryRouter>);
      const user = userEvent.setup();
      expect(screen.getByText('Labour')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Add cost category' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Edit Labour' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Archive Labour' })).toBeNull();
      await openArchived(user);
      expect(screen.queryByRole('button', { name: 'Restore Site overheads' })).toBeNull();
      expect(screen.getByText('Only an Admin can change the cost category list.')).toBeVisible();
      unmount();
    }
  });

  it('a failed read offers a retry, never an empty list', async () => {
    h.state = 'error';
    const user = setup();
    expect(screen.queryByText('No cost categories yet')).toBeNull();
    // The approved failed-section wording, named by the section.
    expect(screen.getByText('Cost categories could not be loaded.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.refetch).toHaveBeenCalled();
  });

  it('the strings are translated — Bahasa Indonesia has every key', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const read = (lng: string) => JSON.parse(readFileSync(join(process.cwd(), `public/locales/${lng}/workOrderCost.json`), 'utf8')) as Record<string, Record<string, unknown>>;
    expect(Object.keys(read('id').categories ?? {}).sort()).toEqual(Object.keys(read('en').categories ?? {}).sort());
    expect(read('id').categories?.title).toBe('Kategori biaya');
    expect(read('id').disciplines?.subline).toBe('Bidang dan jenis pekerjaan pada baris biaya');
    expect(read('en').disciplines?.subline).toBe('Trades and work types on cost lines');
  });
});

describe('MP 3.12 starter set (ruling 3)', () => {
  it('an empty list offers the starter set once, staged for the shared save', async () => {
    h.rows = [];
    const user = await setupShared();
    expect(screen.getByText('No cost categories yet')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Add the starter set' })).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Add cost category' }).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Add the starter set' }));
    expect(screen.queryByRole('button', { name: 'Add the starter set' })).toBeNull();
    for (const code of ['LAB', 'MAT', 'CON', 'SUB', 'EQP', 'SIT']) expect(screen.getByText(code)).toBeVisible();
    expect(h.create).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledTimes(6));
    expect(h.create).toHaveBeenNthCalledWith(1, { code: 'LAB', name: 'Labour' });
    expect(h.create).toHaveBeenNthCalledWith(2, { code: 'MAT', name: 'Materials' });
    expect(h.create).toHaveBeenNthCalledWith(3, { code: 'CON', name: 'Consumables' });
    expect(h.create).toHaveBeenNthCalledWith(4, { code: 'SUB', name: 'Subcontract' });
    expect(h.create).toHaveBeenNthCalledWith(5, { code: 'EQP', name: 'Equipment' });
    expect(h.create).toHaveBeenNthCalledWith(6, { code: 'SIT', name: 'Site overheads' });
  });

  it('the starter offer stays away once any category exists, live or archived', () => {
    h.rows = [row({ id: 'c9', code: 'OLD', name: 'Old', archived_at: '2026-11-12T00:00:00Z' })];
    setup();
    expect(screen.queryByText('No cost categories yet')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add the starter set' })).toBeNull();
  });
});

describe('MP 3.12 staged save and refusals', () => {
  it('holds list changes until the shared save and retains refused rows for retry', async () => {
    const user = await setupShared();
    await user.click(screen.getByRole('button', { name: 'Edit Labour' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText(/Name/), ' revised');
    await user.click(dialog.getByRole('button', { name: 'Save category' }));
    expect(h.rename).not.toHaveBeenCalled();
    expect(screen.getByText('Labour revised')).toBeVisible();
    h.rename.mockRejectedValueOnce(new Error('Update refused'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Update refused')).toBeVisible();
    expect(screen.getByText('Labour revised')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull());
    expect(h.rename).toHaveBeenCalledTimes(2);
    expect(h.rename).toHaveBeenLastCalledWith({ id: 'c1', updated_at: '2026-11-01T00:00:00Z' }, 'Labour revised');
  });

  it('a refused restore shows on the row and keeps Edit, so the clash can be fixed', async () => {
    const { AppError } = await import('@/src/lib/appError');
    h.rows = [row(), row({ id: 'c2', code: 'SIT', name: 'Site overheads', archived_at: '2026-11-12T00:00:00Z', updated_at: '2026-11-12T00:00:00Z' })];
    const user = await setupShared();
    await openArchived(user);
    await user.click(screen.getByRole('button', { name: 'Restore Site overheads' }));
    expect(screen.getByText('Will be restored')).toBeVisible();
    expect(h.restore).not.toHaveBeenCalled();
    h.restore.mockRejectedValueOnce(new AppError('an active work order cost category already uses this code', '23505'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Another record already uses one of these values. Change it and try again.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit Site overheads' })).toBeVisible();
  });

  it('saves a new category only once when an archive fails and is retried', async () => {
    const user = await setupShared();
    await user.click(screen.getByRole('button', { name: 'Add cost category' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText(/Code/), 'EQP');
    await user.type(dialog.getByLabelText(/Name/), 'Equipment');
    await user.click(dialog.getByRole('button', { name: 'Add cost category' }));
    await user.click(screen.getByRole('button', { name: 'Archive Labour' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Archive category' }));
    expect(h.create).not.toHaveBeenCalled();
    expect(h.archive).not.toHaveBeenCalled();
    expect(screen.getByText('Will be archived')).toBeVisible();
    h.archive.mockRejectedValueOnce(new Error('Archive refused'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Archive refused')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull());
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.archive).toHaveBeenCalledTimes(2);
    expect(h.archive).toHaveBeenLastCalledWith({ id: 'c1', updated_at: '2026-11-01T00:00:00Z' });
  });
});
