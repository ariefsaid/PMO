import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';

const state = vi.hoisted(() => ({ isAdmin: true, mayView: false, enabledArg: undefined as boolean | undefined, enabled: false, isLoading: false, isError: false, isLoadError: false, isSaveError: false, isSaving: false, setEnabledAsync: vi.fn(), refetch: vi.fn(), reset: vi.fn() }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string) => action === 'view' ? state.mayView : state.isAdmin }));
vi.mock('@/src/hooks/useSetupWorkflows', () => ({ useSetupWorkflows: (enabled?: boolean) => { state.enabledArg = enabled; return state; } }));
import { SetupWorkflowSetting } from './SetupWorkflowSetting';

beforeEach(() => { state.isAdmin = true; state.mayView = false; state.enabledArg = undefined; state.enabled = false; state.isLoading = false; state.isError = false; state.isLoadError = false; state.isSaveError = false; state.isSaving = false; state.setEnabledAsync.mockReset(); state.setEnabledAsync.mockResolvedValue(undefined); state.refetch.mockReset(); state.reset.mockReset(); });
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
  it('hides the control and reads nothing for a role that may not view it', () => { state.isAdmin = false; setup(); expect(screen.queryByRole('switch')).toBeNull(); expect(state.enabledArg).toBe(false); });
  it('shows an Executive the saved value on a locked switch, with the notice and no save bar', () => {
    state.isAdmin = false; state.mayView = true; state.enabled = true; setup();
    const control = screen.getByRole('switch', { name: 'Work order import and opening balances' });
    expect(control).toBeDisabled();
    expect(control).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(state.enabledArg).toBe(true);
  });
  it('lets an Admin change the switch', () => { setup(); expect(screen.getByRole('switch')).toBeEnabled(); });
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
