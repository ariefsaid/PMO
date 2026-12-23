import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';

const state = vi.hoisted(() => ({ isAdmin: true, mayReadUsers: false, mayReadSetting: true, admins: [] as { id: string; full_name: string | null; role: string; status: string }[], enabledArg: undefined as boolean | undefined, enabled: false, isLoading: false, isError: false, isLoadError: false, isSaveError: false, isSaving: false, setEnabledAsync: vi.fn(), refetch: vi.fn(), reset: vi.fn() }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, subject: string) => subject === 'user' ? state.mayReadUsers : action === 'view' && subject === 'setupWorkflowSettings' ? state.mayReadSetting : state.isAdmin }));
vi.mock('@/src/hooks/useSetupWorkflows', () => ({ useSetupWorkflows: (enabled?: boolean) => { state.enabledArg = enabled; return state; } }));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: (opts?: { enabled?: boolean; role?: string }) => ({ data: opts?.enabled === false ? undefined : state.admins.filter((p) => !opts?.role || p.role === opts.role) }) }));
import { SetupWorkflowSetting } from './SetupWorkflowSetting';

beforeEach(() => { state.isAdmin = true; state.mayReadUsers = false; state.mayReadSetting = true; state.admins = []; state.enabledArg = undefined; state.enabled = false; state.isLoading = false; state.isError = false; state.isLoadError = false; state.isSaveError = false; state.isSaving = false; state.setEnabledAsync.mockReset(); state.setEnabledAsync.mockResolvedValue(undefined); state.refetch.mockReset(); state.reset.mockReset(); });
function Location() { return <span data-testid="location">{useLocation().pathname}</span>; }
const setup = () => render(<MemoryRouter initialEntries={['/administration/setup-workflows']}><SettingsSaveProvider administration><Link to="/administration/users">Users</Link><Location /><SetupWorkflowSetting /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);

describe('setup workflow setting', () => {
  it('holds the switch until save and persists the requested value', async () => {
    state.setEnabledAsync.mockImplementation(async (value: boolean) => { state.enabled = value; });
    setup(); fireEvent.click(screen.getByRole('switch', { name: 'Work order import and opening balances' }));
    expect(state.setEnabledAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.setEnabledAsync).toHaveBeenCalledWith(true));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull());
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  });
  it('clears a draft switched back to its saved value', () => {
    setup(); fireEvent.click(screen.getByRole('switch')); fireEvent.click(screen.getByRole('switch'));
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(state.setEnabledAsync).not.toHaveBeenCalled();
  });
  it('keeps the draft after rejection and retries it', async () => {
    state.setEnabledAsync.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(undefined);
    setup(); fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText(/Some changes were not saved/);
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.setEnabledAsync).toHaveBeenCalledTimes(2));
  });
  it('guards navigation until the draft is discarded', async () => {
    setup(); fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByRole('link', { name: 'Users' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stay on this page' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/administration/setup-workflows');
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('link', { name: 'Users' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/administration/users'));
    expect(state.setEnabledAsync).not.toHaveBeenCalled();
  });
  it('shows a non-Admin a read-only row with a locked switch, the notice and no save bar', () => {
    state.isAdmin = false; state.enabled = true; setup();
    const row = screen.getByRole('switch', { name: 'Work order import and opening balances' });
    expect(row).toBeDisabled();
    expect(row).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(state.enabledArg).toBe(true);
  });
  it('does not read the setting for a role that cannot already read it, and hides the switch', () => {
    state.isAdmin = false; state.mayReadSetting = false; setup();
    expect(state.enabledArg).toBe(false);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByText('Work order import and opening balances')).toBeInTheDocument();
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
  });
  it('names the Admin only when the role can already read the user directory', () => {
    state.isAdmin = false; state.admins = [{ id: 'a', full_name: 'Ratna Pertiwi', role: 'Admin', status: 'active' }, { id: 'b', full_name: 'Someone Else', role: 'Executive', status: 'active' }];
    const first = setup();
    expect(screen.queryByText(/Ratna Pertiwi/)).toBeNull();
    first.unmount();
    state.mayReadUsers = true; setup();
    expect(screen.getByText('Only an Admin can change this. Admin to ask: Ratna Pertiwi.')).toBeInTheDocument();
  });
  it('lets an Admin change the switch', () => { setup(); expect(screen.getByRole('switch')).toBeEnabled(); });
  it('describes the section as drawn', () => {
    setup();
    expect(screen.getByText('When on: work-order import from a file and the opening balances overview in Finance.')).toBeInTheDocument();
  });
  it('marks a held change with a dot and the word Changed', () => {
    setup(); fireEvent.click(screen.getByRole('switch'));
    expect(screen.getByText('Changed')).toBeInTheDocument();
  });
  it('offers retry when loading fails', () => { state.isError = true; setup(); fireEvent.click(screen.getByRole('button', { name: /retry|try again/i })); expect(state.refetch).toHaveBeenCalled(); });
  it('names the section in a load failure and keeps it apart from a save failure', () => {
    state.isLoadError = true; state.isError = true;
    setup();
    expect(screen.getByText('Work order import and opening balances could not be loaded.')).toBeInTheDocument();
    expect(screen.getByText('Check the connection or the server.')).toBeInTheDocument();
    expect(screen.queryByText(/could not load or save/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(state.refetch).toHaveBeenCalled();
  });
  it('shows a save failure as its own message on the row', () => {
    state.isSaveError = true; state.isError = true;
    setup();
    expect(screen.getByText('This setting was not saved. Try again.')).toBeInTheDocument();
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
  });
});
