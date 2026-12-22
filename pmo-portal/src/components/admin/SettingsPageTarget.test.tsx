import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router';

// The approved settings page: held changes, one bar, and the row, leave and read-only wording.
const h = vi.hoisted(() => ({ can: true, saveFails: false }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.can }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
const mutation = vi.hoisted(() => ({ mutate: vi.fn(), mutateAsync: vi.fn(), reset: vi.fn(), isPending: false, isError: false, error: null as unknown }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({
  useOrgSwitch: () => ({ data: false, isError: false, refetch: vi.fn() }),
  useSetOrgSwitch: () => mutation,
}));

import { OrgSwitchSetting } from './OrgSwitchSetting';
import { SettingsSaveAction, SettingsSaveProvider } from './SettingsSave';
import { useSettingsSaveEntry } from './settingsSaveContext';
import { SettingsGroups } from './SettingsGroup';

beforeEach(() => {
  h.can = true; mutation.isError = false; mutation.error = null;
  mutation.mutateAsync.mockReset().mockResolvedValue(undefined);
});

const page = (children: React.ReactNode) => render(<MemoryRouter><SettingsSaveProvider administration>{children}<SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
const sw = () => <OrgSwitchSetting setting="stockWoTransfers" label="Transfer stock" helper="Helper" deferSave controlPosition="end" />;

describe('Settings page: held changes', () => {
  it('a switch holds its change, shows one Changed mark with a dot, and the bar counts it', async () => {
    page(sw());
    expect(screen.queryByTestId('form-footer')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: 'Transfer stock' }));
    expect(mutation.mutateAsync).not.toHaveBeenCalled();
    const mark = document.querySelector('[data-slot="status-badge"]')!;
    expect(mark).toHaveTextContent('Changed');
    expect(mark.querySelector('[aria-hidden]')).not.toBeNull();
    // The mark sits beside the switch, as drawn, not under the helper text.
    expect(screen.getByRole('switch', { name: 'Transfer stock' }).parentElement).toContainElement(mark as HTMLElement);
    expect(screen.getByTestId('form-footer')).toHaveTextContent('1 unsaved change');
    const bar = screen.getByTestId('form-footer');
    expect(bar).toHaveClass('sticky', 'mt-4', 'px-4');
    expect(within(bar).getByText(/^1 unsaved change/).tagName).toBe('STRONG');
  });

  it('saving locks both buttons and shows Saving…', async () => {
    let finish!: () => void;
    mutation.mutateAsync.mockImplementation(() => new Promise<void>((r) => { finish = r; }));
    page(sw());
    await userEvent.click(screen.getByRole('switch', { name: 'Transfer stock' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
    await React.act(async () => finish());
  });

  it('a failed row names its own error and the bar stays', async () => {
    mutation.mutateAsync.mockImplementation(async () => { mutation.isError = true; mutation.error = new Error('boom'); throw new Error('boom'); });
    page(sw());
    await userEvent.click(screen.getByRole('switch', { name: 'Transfer stock' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.getByText('Some changes were not saved. Try again.')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  it('the row that failed says so under the switch', () => {
    mutation.isError = true; mutation.error = new Error('boom');
    page(sw());
    expect(screen.getByText(/This setting was not saved. Try again./)).toBeInTheDocument();
  });
});

describe('Settings page: leave guard', () => {
  function Held() { useSettingsSaveEntry({ dirty: true, count: 3, reset: () => {}, save: async () => {} }); return null; }
  it('asks to leave with the held count and offers Stay or Discard', async () => {
    const router = createMemoryRouter([
      { path: '/previous', element: <p>Previous page</p> },
      { path: '/administration/modules', element: <SettingsSaveProvider administration><Held /></SettingsSaveProvider> },
    ], { initialEntries: ['/previous', '/administration/modules'], initialIndex: 1 });
    render(<RouterProvider router={router} />);
    await React.act(async () => { await router.navigate(-1); });
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Leave this page?')).toBeInTheDocument();
    expect(within(dialog).getByText('3 unsaved changes will be lost.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Stay on this page' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
    expect(await screen.findByText('Previous page')).toBeVisible();
  });
});

describe('Settings page: read-only line', () => {
  it('names the roles that can edit equipment targets', async () => {
    h.can = false;
    vi.doMock('@/src/hooks/useEquipmentTargets', () => ({ useEquipmentTargets: () => ({ isPending: false, isError: false, refetch: vi.fn() }) }));
    vi.doMock('../../../pages/equipment/EquipmentTargets', () => ({ EquipmentTargetsProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>, EquipmentTargetSettings: () => null }));
    const { default: Panel } = await import('@/pages/admin/panels/EquipmentTargets');
    render(<Panel />);
    const line = screen.getByText(/can change these targets/);
    expect(line).toHaveTextContent('Only an Admin, an Equipment Manager or a Project Manager can change these targets.');
    expect(line).toHaveAttribute('data-slot', 'settings-readonly-notice');
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(line.closest('[data-slot="setting-row"]')).not.toBeNull();
  });
});

describe('Settings page: width', () => {
  it('the stack of setting groups runs to the same right edge as the other settings pages', () => {
    const { container } = render(<SettingsGroups><p>group</p></SettingsGroups>);
    expect((container.firstElementChild as HTMLElement).className).not.toMatch(/max-w-/);
  });
});
