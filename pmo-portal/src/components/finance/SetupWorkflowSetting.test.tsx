import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';

const state = vi.hoisted(() => ({ isAdmin: true, enabled: false, isLoading: false, isError: false, isSaving: false, setEnabledAsync: vi.fn(), refetch: vi.fn(), reset: vi.fn() }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => state.isAdmin }));
vi.mock('@/src/hooks/useSetupWorkflows', () => ({ useSetupWorkflows: () => state }));
import { SetupWorkflowSetting } from './SetupWorkflowSetting';

beforeEach(() => { state.isAdmin = true; state.enabled = false; state.isLoading = false; state.isError = false; state.isSaving = false; state.setEnabledAsync.mockReset(); state.setEnabledAsync.mockResolvedValue(undefined); state.refetch.mockReset(); state.reset.mockReset(); });
const setup = () => render(<MemoryRouter><SettingsSaveProvider administration><SetupWorkflowSetting /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);

describe('setup workflow setting', () => {
  it('holds the switch until save and persists the requested value', async () => {
    setup(); fireEvent.click(screen.getByRole('switch', { name: 'Enable setup workflows' }));
    expect(state.setEnabledAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.setEnabledAsync).toHaveBeenCalledWith(true));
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
  it('hides the control from non-Admins', () => { state.isAdmin = false; setup(); expect(screen.queryByRole('switch')).toBeNull(); });
  it('offers retry when loading fails', () => { state.isError = true; setup(); fireEvent.click(screen.getByRole('button', { name: /retry|try again/i })); expect(state.refetch).toHaveBeenCalled(); });
});
