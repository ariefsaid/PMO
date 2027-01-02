import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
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
import { jobTap, resetJobTap } from '@/src/test/jobTap';

const card = () => render(<OrgSwitchSetting setting="stockWoTransfers" label="Transfer stock to work orders" helper="Helper text" />);

describe('OrgSwitchSetting (#2746)', () => {
  beforeEach(() => { canManage = true; state.data = false; mutate.mockReset(); mutateAsync.mockClear(); mutation.isError = false; mutation.error = null; });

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

describe('E13 ADM-6: one visit of module changes is one job', () => {
  const page = () => render(
    <SettingsSaveProvider>
      <OrgSwitchSetting setting="modulePeopleCrews" label="People" helper="Helper" deferSave />
      <OrgSwitchSetting setting="moduleStock" label="Stock" helper="Helper" deferSave />
      <SettingsSaveAction />
    </SettingsSaveProvider>,
  );
  const changeBoth = async () => {
    await userEvent.click(screen.getByRole('switch', { name: 'People' }));
    expect(jobTap()).toEqual(['started:ADM-6']);
    await userEvent.click(screen.getByRole('switch', { name: 'Stock' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  };
  const started = ['started:ADM-6'];

  beforeEach(() => { canManage = true; state.data = false; mutation.isError = false; mutateAsync.mockReset(); mutateAsync.mockResolvedValue(undefined); resetJobTap(); });

  it('sends one start at the first change and one done after the last save', async () => {
    const release: Array<() => void> = [];
    mutateAsync.mockImplementation(() => new Promise<void>((resolve) => { release.push(resolve); }));
    page();
    await changeBoth();
    await waitFor(() => expect(release).toHaveLength(1));
    await act(async () => release[0]());
    await waitFor(() => expect(release).toHaveLength(2));
    expect(jobTap()).toEqual(started);
    await act(async () => release[1]());
    await waitFor(() => expect(jobTap()).toEqual([...started, 'done:ADM-6']));
  });

  it('waits for the retry when one of the two saves fails', async () => {
    mutateAsync.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('refused'));
    page();
    await changeBoth();
    expect(await screen.findByText('Some changes were not saved. Try again.')).toBeInTheDocument();
    expect(jobTap()).toEqual(started);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(jobTap()).toEqual([...started, 'done:ADM-6']));
    expect(mutateAsync).toHaveBeenCalledTimes(3);
  });

  it('starts again on the next visit after an abandoned change', async () => {
    const { unmount } = page();
    await userEvent.click(screen.getByRole('switch', { name: 'People' }));
    unmount();
    page();
    await userEvent.click(screen.getByRole('switch', { name: 'Stock' }));
    expect(jobTap()).toEqual(['started:ADM-6', 'started:ADM-6']);
  });
});
