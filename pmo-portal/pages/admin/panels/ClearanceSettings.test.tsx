import React from 'react';
import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
const h = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), allowed: true }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: true, isPending: false, isError: false }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.allowed }));
vi.mock('@/src/hooks/useClearance', () => ({ useClearanceItems: () => ({ data: [], isPending: false, isError: false }), useClearanceItemMutations: () => ({ create: { mutateAsync: h.create }, update: { mutateAsync: h.update } }) }));
vi.mock('@/src/hooks/useDocumentExpiry', () => ({ useDocumentTypes: () => ({ data: [] }) }));
import ClearanceSettings from './ClearanceSettings';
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
