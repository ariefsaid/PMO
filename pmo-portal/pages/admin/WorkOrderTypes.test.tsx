/** #3952 — Administration › Project setup › Work order types: an Admin adds, renames, archives and restores; everyone else sees nothing. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ canManage: true, update: vi.fn(), list: vi.fn(), add: vi.fn(), rename: vi.fn(), archive: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: { dailySiteReport: { conditionalUpdateListItem: h.update, listListItems: h.list, addListItem: h.add, renameListItem: h.rename, setListItemArchived: h.archive } },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u', org_id: 'o' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, resource: string) => resource === 'workOrderTypes' && action === 'manage' && h.canManage }));
import WorkOrderTypes from './WorkOrderTypes';

beforeEach(() => {
  vi.clearAllMocks();
  h.canManage = true;
  h.update.mockImplementation(async (kind, expected, patch) => {
    if ('label' in patch) await h.rename(kind, expected.id, patch.label);
    else await h.archive(kind, expected.id, Boolean(patch.archived_at));
    return { ...expected, ...patch };
  });
  h.list.mockResolvedValue([{ id: 't1', label: 'Fabrication', archived_at: null }, { id: 't2', label: 'Retired type', archived_at: '2026-11-01T00:00:00Z' }]);
  h.add.mockResolvedValue(undefined); h.rename.mockResolvedValue(undefined); h.archive.mockResolvedValue(undefined);
});
const renderTypes = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><WorkOrderTypes /></ToastProvider></QueryClientProvider>);

describe('work order types', () => {
  it('an Admin adds a type to the work order type list', async () => {
    renderTypes();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('New work order type'), ' Civil ');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(h.add).toHaveBeenCalledWith('work-order-type', ' Civil ');
    expect(h.list).toHaveBeenCalledWith('work-order-type');
  });
  it('an Admin archives a type and restores an archived one', async () => {
    renderTypes();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Archive Fabrication' }));
    expect(h.archive).toHaveBeenCalledWith('work-order-type', 't1', true);
    await user.click(screen.getByRole('button', { name: 'Restore Retired type' }));
    expect(h.archive).toHaveBeenCalledWith('work-order-type', 't2', false);
  });
  it('an Admin renames a type', async () => {
    renderTypes();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Rename Fabrication' }));
    const input = screen.getByLabelText('Name for Fabrication');
    await user.clear(input); await user.type(input, 'Fabrication works');
    await user.click(within(input.closest('form') as HTMLElement).getByRole('button', { name: 'Save' }));
    expect(h.rename).toHaveBeenCalledWith('work-order-type', 't1', 'Fabrication works');
  });
  it('anyone else sees no editor and reads nothing', () => {
    h.canManage = false;
    renderTypes();
    expect(screen.queryByText('Work order types')).toBeNull();
    expect(h.list).not.toHaveBeenCalled();
  });
});
