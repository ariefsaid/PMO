const jobs = vi.hoisted(() => ({ trackJobStarted: vi.fn(), trackJobDone: vi.fn() }));
vi.mock('@/src/lib/analytics', async (original) => ({ ...await original<typeof import('@/src/lib/analytics')>(), ...jobs }));
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

let canManage = true;
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => canManage }));
const state = { data: false as boolean | undefined, isError: false };
const mutate = vi.fn();
const mutateAsync = vi.fn().mockResolvedValue(undefined);
const mutation = { mutate, mutateAsync, reset: vi.fn(), isPending: false, isError: false, error: null as unknown };
vi.mock('@/src/hooks/useOrgSwitch', () => ({
  useOrgSwitch: () => ({ ...state, refetch: vi.fn() }),
  useSetOrgSwitch: () => mutation,
}));

import { OrgSwitchSetting } from './OrgSwitchSetting';
import { SettingsSaveAction, SettingsSaveProvider } from './SettingsSave';

const card = () => render(<OrgSwitchSetting setting="stockWoTransfers" label="Transfer stock to work orders" helper="Helper text" />);

describe('OrgSwitchSetting (#2746)', () => {
  beforeEach(() => { canManage = true; state.data = false; mutate.mockReset(); mutateAsync.mockClear(); mutation.isError = false; mutation.error = null; });

  it('measures a module change only when the staged value saves successfully', async () => {
    jobs.trackJobStarted.mockClear(); jobs.trackJobDone.mockClear();
    mutateAsync.mockRejectedValueOnce(new Error('refused'));
    render(<SettingsSaveProvider><OrgSwitchSetting setting="managementViews" label="Management views" helper="Helper text" deferSave /><SettingsSaveAction /></SettingsSaveProvider>);
    await userEvent.click(screen.getByRole('switch'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(/Some changes were not saved/);
    expect(jobs.trackJobStarted.mock.calls).toEqual([['ADM-6']]);
    expect(jobs.trackJobDone).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(jobs.trackJobDone.mock.calls).toEqual([['ADM-6']]));
  });

  it('stages a page switch until Save and discards it on Reset', async () => {
    render(<SettingsSaveProvider><OrgSwitchSetting setting="stockWoTransfers" label="Transfer stock to work orders" helper="Helper text" deferSave /><SettingsSaveAction /></SettingsSaveProvider>);
    const sw = screen.getByRole('switch', { name: 'Transfer stock to work orders' });
    await userEvent.click(sw);
    expect(mutate).not.toHaveBeenCalled();
    expect(mutateAsync).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(sw);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith(true));
  });

  it('AC-OSM-004 a refusal shows under the switch and the switch keeps the stored value', () => {
    mutation.isError = true;
    mutation.error = Object.assign(new Error('STK_OWNED_BY_ERP: the ERP owns stock for this organisation'), { code: 'P0001' });
    card();
    expect(screen.getByRole('switch', { name: 'Transfer stock to work orders' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/Stock is managed in your accounting system/)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/Stock is managed in your accounting system/);
  });

  it('AC-OSM-004 an Admin flipping the switch sends the new value once', async () => {
    card();
    await userEvent.click(screen.getByRole('switch', { name: 'Transfer stock to work orders' }));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith(true);
  });

  it('AC-OSM-005 a person who may not change it sees it disabled with who can, and sends nothing', async () => {
    canManage = false;
    card();
    const sw = screen.getByRole('switch', { name: 'Transfer stock to work orders' });
    expect(sw).toBeDisabled();
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
    await userEvent.click(sw);
    expect(mutate).not.toHaveBeenCalled();
  });
});
