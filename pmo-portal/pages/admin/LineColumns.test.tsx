/** #3952 (REQ-11) — Administration › Project setup › Report columns: an Admin adds, edits and archives; everyone else sees nothing. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ canManage: true, list: vi.fn(), create: vi.fn(), update: vi.fn(), setArchived: vi.fn() }));
vi.mock('@/src/lib/repositories/dsrLineColumns', async (original) => ({
  ...(await original<typeof import('@/src/lib/repositories/dsrLineColumns')>()),
  lineColumnRepository: { list: h.list, create: h.create, update: h.update, setArchived: h.setArchived },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u', org_id: 'o' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, resource: string) => resource === 'lineColumns' && action === 'manage' && h.canManage }));
import LineColumns from './LineColumns';

const col = (id: string, label: string, kind: string, over: Record<string, unknown> = {}) => ({ id, label, kind, options: null, sort_order: 1, archived_at: null, ...over });
const live = (n: number) => Array.from({ length: n }, (_, i) => col(`c${i}`, `Column ${i}`, 'text'));
beforeEach(() => {
  vi.clearAllMocks();
  h.canManage = true;
  h.list.mockResolvedValue([col('c1', 'Weld diameter (inch)', 'number'), col('c2', 'Joint type', 'choice', { options: ['Butt', 'Socket'] }), col('c3', 'Old note', 'text', { archived_at: '2026-12-01T00:00:00Z' })]);
  h.create.mockResolvedValue(undefined); h.update.mockResolvedValue(undefined); h.setArchived.mockResolvedValue(undefined);
});
const renderColumns = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><LineColumns /></ToastProvider></QueryClientProvider>);

describe('report columns', () => {
  it('lists the columns with their type and choices, and marks an archived one', async () => {
    renderColumns();
    const weld = await screen.findByTestId('line-column-c1');
    expect(within(weld).getByText('Number')).toBeInTheDocument();
    expect(within(screen.getByTestId('line-column-c2')).getByText('Butt, Socket')).toBeInTheDocument();
    expect(within(screen.getByTestId('line-column-c3')).getByText('Archived')).toBeInTheDocument();
    expect(screen.getByText('2 of 12 active columns')).toBeInTheDocument();
  });

  it('an Admin adds a number column', async () => {
    renderColumns();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add column' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Name/), ' Pipe diameter ');
    await user.selectOptions(within(dialog).getByLabelText('Type'), 'number');
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(h.create).toHaveBeenCalledWith({ label: 'Pipe diameter', kind: 'number', options: null, sortOrder: 3 });
  });

  it('a choice column needs at least one choice', async () => {
    renderColumns();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add column' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Name/), 'Grade');
    await user.selectOptions(within(dialog).getByLabelText('Type'), 'choice');
    expect(within(dialog).getByRole('button', { name: 'Add' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Choices, one per line'), 'A\n\nB');
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(h.create).toHaveBeenCalledWith({ label: 'Grade', kind: 'choice', options: ['A', 'B'], sortOrder: 3 });
  });

  it('an edit cannot change the type and sends name, choices and order only', async () => {
    renderColumns();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit Joint type' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Type')).toBeDisabled();
    await user.clear(within(dialog).getByLabelText('Choices, one per line'));
    await user.type(within(dialog).getByLabelText('Choices, one per line'), 'Butt\nSocket\nFlange');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(h.update).toHaveBeenCalledWith('c2', { label: 'Joint type', options: ['Butt', 'Socket', 'Flange'], sortOrder: 1 });
  });

  it('an Admin archives a column and restores an archived one', async () => {
    renderColumns();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Archive Weld diameter (inch)' }));
    expect(h.setArchived).toHaveBeenCalledWith('c1', true);
    await user.click(screen.getByRole('button', { name: 'Restore Old note' }));
    expect(h.setArchived).toHaveBeenCalledWith('c3', false);
  });

  it('at 12 active columns the add and restore actions are off and the limit is said', async () => {
    h.list.mockResolvedValue([...live(12), col('old', 'Old note', 'text', { archived_at: '2026-12-01T00:00:00Z' })]);
    renderColumns();
    expect(await screen.findByRole('button', { name: 'Add column' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Restore Old note' })).toBeDisabled();
    expect(screen.getByText('The limit is reached. Archive a column to add another.')).toBeInTheDocument();
  });

  it('anyone else sees nothing and reads nothing', () => {
    h.canManage = false;
    renderColumns();
    expect(screen.queryByText('Report columns')).toBeNull();
    expect(h.list).not.toHaveBeenCalled();
  });

  it('L3 a failed read shows the error with a retry, no "No columns yet" and no Add button', async () => {
    h.list.mockRejectedValue(new Error('down'));
    renderColumns();
    expect(await screen.findByText('The columns could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('No columns yet')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add column' })).toBeNull();
  });

  it('L5 an order outside 0 to 9999 is refused with a normal message', async () => {
    renderColumns();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add column' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Name/), 'Grade');
    await user.clear(within(dialog).getByLabelText('Order'));
    await user.type(within(dialog).getByLabelText('Order'), '99999999999');
    expect(within(dialog).getByText('Enter a whole number from 0 to 9999.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add' })).toBeDisabled();
  });

  it('L5 a restore that meets a live column with the same name says the name is taken', async () => {
    h.setArchived.mockRejectedValue(Object.assign(new Error('duplicate key'), { code: '23505' }));
    renderColumns();
    await userEvent.click(await screen.findByRole('button', { name: 'Restore Old note' }));
    expect((await screen.findAllByText(/Another active column already has this name/)).length).toBeGreaterThan(0);
  });
});
