import React from 'react';
import { beforeEach, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
const h = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), allowed: true, itemsPending: false, itemsError: false, refetch: vi.fn(),
  items: [] as Array<{ id: string; name: string; is_required: boolean; sort_order: number; document_type_id: string | null; target_days: number | null }>,
  types: [] as Array<{ id: string; name: string; applies_to: 'person'; is_medical: boolean }> }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: true, isPending: false, isError: false }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.allowed }));
vi.mock('@/src/hooks/useClearance', () => ({
  useClearanceItems: () => ({ data: h.items, isPending: h.itemsPending, isError: h.itemsError, refetch: h.refetch }),
  useClearanceItemMutations: () => ({ create: { mutateAsync: h.create }, update: { mutateAsync: h.update } }),
}));
vi.mock('@/src/hooks/useDocumentExpiry', () => ({ useDocumentTypes: () => ({ data: h.types }) }));
import ClearanceSettings from './ClearanceSettings';

beforeEach(() => {
  h.create.mockReset();
  h.update.mockReset();
  h.refetch.mockReset();
  h.allowed = true;
  h.itemsPending = false;
  h.itemsError = false;
  h.items = [];
  h.types = [];
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => { resolve = res; });
  return { promise, resolve };
}

function Harness({ tick = 0 }: { tick?: number }) {
  return <MemoryRouter><SettingsSaveProvider administration><ClearanceSettings data-tick={tick} /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>;
}
it('stages an item and retains it on failure for retry', async () => {
 h.create.mockReset().mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(undefined);
 render(<MemoryRouter><SettingsSaveProvider administration><ClearanceSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 await userEvent.type(screen.getByLabelText('Item name'), 'Induction');
 await userEvent.click(screen.getByRole('button', { name: 'Add item' }));
 expect(h.create).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
 expect(screen.getByDisplayValue('Induction')).toBeInTheDocument();
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect(h.create).toHaveBeenCalledTimes(2);
});

it('retries only the failed checklist row', async () => {
 h.create.mockReset().mockRejectedValueOnce(new Error('failed')).mockResolvedValue(undefined);
 render(<MemoryRouter><SettingsSaveProvider administration><ClearanceSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 const add = async (name: string) => { await userEvent.type(screen.getAllByLabelText('Item name').at(-1)!, name); await userEvent.click(screen.getByRole('button', { name: 'Add item' })); };
 await add('First'); await add('Second');
 expect(screen.getByText('2 unsaved changes')).toBeInTheDocument();
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
 expect(h.create).toHaveBeenCalledTimes(2);
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect(h.create).toHaveBeenCalledTimes(3);
 expect(h.create.mock.calls[2][0].name).toBe('First');
});

it('hides item editing for a restricted role', () => {
 h.allowed = false;
 render(<MemoryRouter><SettingsSaveProvider administration><ClearanceSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 expect(screen.queryByRole('button', { name: 'Add item' })).not.toBeInTheDocument();
 expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
 h.allowed = true;
});

it('stops queued checklist writes when permission is lost mid-save and preserves remaining drafts', async () => {
 const first = deferred();
 h.create.mockImplementationOnce(() => first.promise).mockResolvedValue(undefined);
 const view = render(<Harness />);
 const add = async (name: string) => {
  await userEvent.type(screen.getAllByLabelText('Item name').at(-1)!, name);
  await userEvent.click(screen.getByRole('button', { name: 'Add item' }));
 };
 await add('First');
 await add('Second');
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 await waitFor(() => expect(h.create).toHaveBeenCalledTimes(1));

 h.allowed = false;
 view.rerender(<Harness tick={1} />);
 first.resolve();

 expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
 expect(h.create).toHaveBeenCalledTimes(1);
 expect(h.create.mock.calls[0][0].name).toBe('First');
 expect(screen.getByRole('status')).toBeVisible();
 expect(screen.getByDisplayValue('Second')).toBeInTheDocument();
 expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
 expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
});

it('stops queued checklist writes when list readiness is lost mid-save', async () => {
 const first = deferred();
 h.create.mockImplementationOnce(() => first.promise).mockResolvedValue(undefined);
 const view = render(<Harness />);
 const add = async (name: string) => {
  await userEvent.type(screen.getAllByLabelText('Item name').at(-1)!, name);
  await userEvent.click(screen.getByRole('button', { name: 'Add item' }));
 };
 await add('First');
 await add('Second');
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 await waitFor(() => expect(h.create).toHaveBeenCalledTimes(1));

 h.itemsError = true;
 view.rerender(<Harness tick={1} />);
 first.resolve();

 expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
 expect(h.create).toHaveBeenCalledTimes(1);
 expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
 expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
});

it('preserves a held checklist draft when permission is lost before save and allows reset', async () => {
 const view = render(<Harness />);
 await userEvent.type(screen.getByLabelText('Item name'), 'Induction');
 h.allowed = false;
 view.rerender(<Harness tick={1} />);

 expect(screen.getByRole('status')).toBeVisible();
 expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
 expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
 await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
 expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
 expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('marks an edited checklist item and clears the mark on Reset without writing', async () => {
 h.items = [{ id: 'i1', name: 'Induction', is_required: true, sort_order: 1, document_type_id: null, target_days: 7 }];
 render(<MemoryRouter><SettingsSaveProvider administration><ClearanceSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 const name = screen.getAllByLabelText('Item name')[0];
 await userEvent.clear(name);
 await userEvent.type(name, 'Site induction');
 expect(screen.getByText('Changed')).toBeVisible();
 expect(h.update).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
 expect(screen.queryByText('Changed')).not.toBeInTheDocument();
 expect(name).toHaveValue('Induction');
 expect(h.update).not.toHaveBeenCalled();
});

it('#3856 an Admin links an item to a medical document type, listed beside the others', async () => {
 h.items = [{ id: 'i1', name: 'Medical', is_required: true, sort_order: 1, document_type_id: null, target_days: null }];
 h.types = [{ id: 't1', name: 'Site pass', applies_to: 'person', is_medical: false }, { id: 't2', name: 'Medical check', applies_to: 'person', is_medical: true }];
 h.update.mockResolvedValue(undefined);
 render(<Harness />);
 const link = screen.getByLabelText('Takes its dates from this document');
 expect(within(link).getAllByRole('option').map((o) => o.textContent)).toEqual(['None: record the date on the checklist', 'Site pass', 'Medical check']);
 await userEvent.selectOptions(link, 't2');
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 await waitFor(() => expect(h.update).toHaveBeenCalledWith({ id: 'i1', patch: expect.objectContaining({ document_type_id: 't2' }) }));
});
