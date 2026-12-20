import React from 'react';
import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
const h = vi.hoisted(() => ({ create: vi.fn(), archive: vi.fn(), role: vi.fn(), allowed: true, currentRole: null as string | null, failed: false, refetch: vi.fn() }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.allowed }));
vi.mock('@/src/hooks/useLeave', () => ({ useLeaveTypes: () => ({ data: [{ id: 'a', name: 'Annual', archived_at: null }], isPending: false, isError: h.failed, refetch: h.refetch }), useLeaveSettingsMutations: () => ({ createType: { mutateAsync: h.create }, archiveType: { mutateAsync: h.archive } }) }));
vi.mock('@/src/hooks/usePhoneCheckIn', () => ({ useSupervisorRole: () => ({ data: h.currentRole, isPending: false, isError: false }), useSetSupervisorRole: () => ({ mutateAsync: h.role, isPending: false }) }));
import PeopleSettings from './PeopleSettings';
it('stages leave types and the phone supervisor until save and retries a refusal', async () => {
 h.create.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(undefined); h.role.mockResolvedValue(undefined);
 render(<MemoryRouter><SettingsSaveProvider administration><PeopleSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 await userEvent.type(screen.getByLabelText('New type'), 'Medical');
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Who decides outside-area check-ins' }), 'administrator');
 expect(h.create).not.toHaveBeenCalled(); expect(h.role).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
 expect(h.role).toHaveBeenCalledTimes(1);
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect(h.create).toHaveBeenCalledTimes(2); expect(h.role).toHaveBeenCalledTimes(1);
});

it('does not offer edits to a restricted role', () => {
 h.allowed = false;
 render(<MemoryRouter><SettingsSaveProvider administration><PeopleSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 expect(screen.queryByLabelText('New type')).not.toBeInTheDocument();
 expect(screen.getByRole('combobox', { name: 'Who decides outside-area check-ins' })).toBeDisabled();
 expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
 h.allowed = true;
});

it('shows the fixed route and retries a failed type load', async () => {
 h.failed = true; h.refetch.mockReset();
 render(<MemoryRouter><SettingsSaveProvider administration><PeopleSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 expect(screen.getByText(/active manager on the person record/)).toBeInTheDocument();
 await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
 expect(h.refetch).toHaveBeenCalledOnce();
 h.failed = false;
});
it('holds an archived leave type until save', async () => {
 h.archive.mockReset().mockResolvedValue(undefined);
 render(<MemoryRouter><SettingsSaveProvider administration><PeopleSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
 expect(h.archive).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect(h.archive).toHaveBeenCalledWith('a');
});

it('saves the default phone supervisor choice', async () => {
 h.currentRole = 'engineer'; h.role.mockReset().mockResolvedValue(undefined);
 render(<MemoryRouter><SettingsSaveProvider administration><PeopleSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Who decides outside-area check-ins' }), '');
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect(h.role).toHaveBeenCalledWith(null);
 h.currentRole = null;
});
