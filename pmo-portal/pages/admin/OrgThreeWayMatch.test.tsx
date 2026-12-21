import { useContext } from "react";
import { SettingsSaveContext } from "@/src/components/admin/settingsSaveContext";
import { MemoryRouter } from "react-router";
import { SettingsSaveProvider, SettingsSaveAction } from "@/src/components/admin/SettingsSave";
import { fireEvent } from "@testing-library/react";
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** #2634 (AC-TWM-022): the Admin's three-way match setting in Accounting setup, over 1018's writer. */
const h = vi.hoisted(() => ({ settings: vi.fn(), save: vi.fn(), held: vi.fn(), canManage: true }));
vi.mock('@/src/lib/repositories/threeWayMatch', () => ({
  threeWayMatchRepository: { settings: h.settings, saveSettings: h.save, saveSettingsGuarded: h.save, heldCount: h.held },
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, entity: string) => h.canManage && action === 'manage' && entity === 'threeWayMatchSettings' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o' } }) }));

import OrgThreeWayMatch from './OrgThreeWayMatch';

const renderIt = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><OrgThreeWayMatch /></QueryClientProvider>,
);
const SWITCH = 'Check vendor bills against the order and receipts before payment';

describe('OrgThreeWayMatch (AC-TWM-022)', () => {
  beforeEach(() => { vi.clearAllMocks(); h.canManage = true; h.held.mockResolvedValue(0); });

  it('shows the match off, with zero tolerances, when it was never saved', async () => {
    h.settings.mockResolvedValue(null);
    renderIt();
    expect(await screen.findByRole('switch', { name: SWITCH })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByLabelText('Quantity tolerance (%)')).toHaveValue('0');
    expect(screen.getByLabelText('Amount tolerance (%)')).toHaveValue('0');
    expect(screen.getByText('Bills recorded before you switch this on are not matched.')).toBeInTheDocument();
    expect(h.held).not.toHaveBeenCalled();
  });

  it('an Admin switches it on with tolerances and the screen sends on/off and both tolerances with the missing-row precondition', async () => {
    h.settings.mockResolvedValue(null);
    h.save.mockResolvedValue({ enabled: true, quantityTolerancePct: '5.00', amountTolerancePct: '2.50' });
    renderIt();
    await userEvent.click(await screen.findByRole('switch', { name: SWITCH }));
    const qty = screen.getByLabelText('Quantity tolerance (%)');
    await userEvent.clear(qty); await userEvent.type(qty, '5');
    const amt = screen.getByLabelText('Amount tolerance (%)');
    await userEvent.clear(amt); await userEvent.type(amt, '2.5');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.save).toHaveBeenCalledWith({ expected: null, enabled: true, quantityTolerancePct: 5, amountTolerancePct: 2.5 });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
  });

  it('refuses a tolerance outside 0 to 100 before sending', async () => {
    h.settings.mockResolvedValue(null);
    renderIt();
    await userEvent.click(await screen.findByRole('switch', { name: SWITCH }));
    const qty = screen.getByLabelText('Quantity tolerance (%)');
    await userEvent.clear(qty); await userEvent.type(qty, '101');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a percentage from 0 to 100 with at most 2 decimal places.')).toBeInTheDocument();
    expect(h.save).not.toHaveBeenCalled();
  });

  it('switching an enabled match off names how many bills are held now, then sends the off', async () => {
    h.settings.mockResolvedValue({ enabled: true, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' });
    h.held.mockResolvedValue(3);
    h.save.mockResolvedValue({ enabled: false, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' });
    renderIt();
    const toggle = await screen.findByRole('switch', { name: SWITCH });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByTestId('three-way-match-held-notice')).not.toBeInTheDocument();
    await userEvent.click(toggle);
    expect(await screen.findByTestId('three-way-match-held-notice')).toHaveTextContent('3 bills are held now. Switching the match off releases their holds.');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.save).toHaveBeenCalledWith({ expected: { enabled: true, quantityTolerancePct: "5.00", amountTolerancePct: "2.00" }, enabled: false, quantityTolerancePct: 5, amountTolerancePct: 2 });
  });

  it('a non-Admin sees the saved values read-only, with no Save and no held-count read', async () => {
    h.canManage = false;
    h.settings.mockResolvedValue({ enabled: true, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' });
    renderIt();
    expect(await screen.findByRole('switch', { name: SWITCH })).toBeDisabled();
    expect(screen.getByLabelText('Quantity tolerance (%)')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
    expect(h.held).not.toHaveBeenCalled();
  });

  it('a refused save explains itself and keeps the form', async () => {
    h.settings.mockResolvedValue(null);
    h.save.mockRejectedValue(Object.assign(new Error('only an Admin sets the three-way match'), { code: '42501' }));
    renderIt();
    await userEvent.click(await screen.findByRole('switch', { name: SWITCH }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByText(/Only an Admin can change the three-way match|only an Admin sets/i)).toBeInTheDocument());
    expect(screen.getByRole('switch', { name: SWITCH })).toHaveAttribute('aria-checked', 'true');
  });
});

it.each(['pending', 'failed'])('keeps switching off unsavable while the held count is %s', async (state) => {
  h.settings.mockResolvedValue({ enabled: true, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' });
  h.held.mockImplementation(() => state === 'pending' ? new Promise(() => {}) : Promise.reject(new Error('offline')));
  renderIt();
  await userEvent.click(await screen.findByRole('switch', { name: SWITCH }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  expect(h.save).not.toHaveBeenCalled();
});

it('stages the match rule, protects Enter and keeps the held-bill check on the section save', async () => {
  h.canManage = true;
  h.settings.mockResolvedValue({ enabled: true, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' });
  h.held.mockResolvedValue(3);
  h.save.mockReset().mockResolvedValue({ enabled: false, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <SettingsSaveProvider administration><OrgThreeWayMatch /><SettingsSaveAction /></SettingsSaveProvider>
  </QueryClientProvider></MemoryRouter>);
  const toggle = await screen.findByRole('switch', { name: SWITCH });
  await userEvent.click(toggle);
  expect(await screen.findByTestId('three-way-match-held-notice')).toHaveTextContent('3 bills');
  fireEvent.submit(toggle.closest('form')!);
  expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  expect(h.save).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(toggle).toBeChecked();
  await userEvent.click(toggle);
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
  expect(h.save).toHaveBeenCalledWith({ expected: { enabled: true, quantityTolerancePct: "5.00", amountTolerancePct: "2.00" }, enabled: false, quantityTolerancePct: 5, amountTolerancePct: 2 });
});

it('protects an edited tolerance across refresh and resets to the latest saved rule', async () => {
  h.canManage = true;
  h.save.mockClear();
  const client = new QueryClient();
  const initial = { enabled: false, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' };
  h.settings.mockResolvedValue(initial);
  render(<MemoryRouter><QueryClientProvider client={client}>
    <SettingsSaveProvider administration><OrgThreeWayMatch /><SettingsSaveAction /></SettingsSaveProvider>
  </QueryClientProvider></MemoryRouter>);
  const quantity = await screen.findByLabelText('Quantity tolerance (%)');
  fireEvent.change(quantity, { target: { value: '10' } });
  client.setQueryData(['three-way-match-settings', 'o'], { ...initial, amountTolerancePct: '3.00' });
  await waitFor(() => expect(screen.getByLabelText('Amount tolerance (%)')).toHaveValue('3'));
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  client.setQueryData(['three-way-match-settings', 'o'], { ...initial, quantityTolerancePct: '7.00' });
  expect(await screen.findByText(/saved tolerance changed/i)).toBeVisible();
  expect(quantity).toHaveValue('10');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(quantity).toHaveValue('7');
  expect(h.save).not.toHaveBeenCalled();
});

it('still guards navigation and allows discard after losing edit rights', async () => {
  h.canManage = true;
  h.save.mockClear();
  h.settings.mockResolvedValue({ enabled: false, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' });
  const client = new QueryClient();
  const leave = vi.fn();
  function Navigate() {
    const section = useContext(SettingsSaveContext)!;
    return <button onClick={() => section.guard(leave)}>Leave</button>;
  }
  const section = () => <MemoryRouter><QueryClientProvider client={client}>
    <SettingsSaveProvider administration><OrgThreeWayMatch /><SettingsSaveAction /><Navigate /></SettingsSaveProvider>
  </QueryClientProvider></MemoryRouter>;
  const { rerender } = render(section());
  const quantity = await screen.findByLabelText('Quantity tolerance (%)');
  fireEvent.change(quantity, { target: { value: '10' } });
  h.canManage = false;
  rerender(section());
  expect(quantity).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Leave' }));
  expect(leave).not.toHaveBeenCalled();
  await userEvent.click(await screen.findByRole('button', { name: 'Stay on this page' }));
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(quantity).toHaveValue('5');
  await userEvent.click(screen.getByRole('button', { name: 'Leave' }));
  expect(leave).toHaveBeenCalledTimes(1);
  expect(h.save).not.toHaveBeenCalled();
  h.canManage = true;
});

it('reloads after a concurrent save and keeps the refused draft until explicit reset', async () => {
  h.canManage = true;
  const first = { enabled: false, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' };
  const latest = { ...first, quantityTolerancePct: '7.00' };
  h.settings.mockReset().mockResolvedValueOnce(first).mockResolvedValue(latest);
  h.save.mockReset().mockRejectedValueOnce(Object.assign(new Error('concurrent update'), { code: 'three-way-match-stale' }))
    .mockResolvedValue({ ...latest, quantityTolerancePct: '9.00' });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <SettingsSaveProvider administration><OrgThreeWayMatch /><SettingsSaveAction /></SettingsSaveProvider>
  </QueryClientProvider></MemoryRouter>);
  const quantity = await screen.findByLabelText('Quantity tolerance (%)');
  fireEvent.change(quantity, { target: { value: '10' } });
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.settings).toHaveBeenCalledTimes(2));
  expect(h.save).toHaveBeenCalledWith({ expected: first, enabled: false, quantityTolerancePct: 10, amountTolerancePct: 2 });
  expect(quantity).toHaveValue('10');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(quantity).toHaveValue('7');
  fireEvent.change(quantity, { target: { value: '9' } });
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(h.save).toHaveBeenLastCalledWith({ expected: latest, enabled: false, quantityTolerancePct: 9, amountTolerancePct: 2 });
});

it.each([
  ['switch tolerance change', { enabled: false, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' }, { enabled: false, quantityTolerancePct: '5.00', amountTolerancePct: '50.00' }, 'switch'],
  ['switch matching remote toggle', { enabled: false, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' }, { enabled: true, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' }, 'switch'],
  ['missing row becomes explicit off', null, { enabled: false, quantityTolerancePct: '0.00', amountTolerancePct: '0.00' }, 'switch'],
  ['enabled changes while editing tolerance', { enabled: false, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' }, { enabled: true, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' }, 'quantity'],
] as const)('blocks a stale draft after %s and resets to latest', async (_name, initial, latest, edit) => {
  h.canManage = true;
  h.save.mockReset();
  h.settings.mockResolvedValue(initial);
  const client = new QueryClient();
  render(<MemoryRouter><QueryClientProvider client={client}>
    <SettingsSaveProvider administration><OrgThreeWayMatch /><SettingsSaveAction /></SettingsSaveProvider>
  </QueryClientProvider></MemoryRouter>);
  const toggle = await screen.findByRole('switch', { name: SWITCH });
  if (edit === 'switch') await userEvent.click(toggle);
  else fireEvent.change(screen.getByLabelText('Quantity tolerance (%)'), { target: { value: '10' } });
  client.setQueryData(['three-way-match-settings', 'o'], latest);
  expect(await screen.findByText('The match rule changed before you saved. Reset to review the latest settings.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(toggle).toHaveAttribute('aria-checked', String(latest.enabled));
  expect(screen.getByLabelText('Amount tolerance (%)')).toHaveValue(String(Number(latest.amountTolerancePct)));
  expect(h.save).not.toHaveBeenCalled();
});

it('blocks a stale switch in standalone mode and resets to the latest rule', async () => {
  h.canManage = true;
  h.save.mockReset();
  const initial = { enabled: false, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' };
  h.settings.mockResolvedValue(initial);
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><OrgThreeWayMatch /></QueryClientProvider>);
  const toggle = await screen.findByRole('switch', { name: SWITCH });
  await userEvent.click(toggle);
  client.setQueryData(['three-way-match-settings', 'o'], { ...initial, amountTolerancePct: '50.00' });
  expect(await screen.findByText('The match rule changed before you saved. Reset to review the latest settings.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(screen.getByLabelText('Amount tolerance (%)')).toHaveValue('50');
  expect(h.save).not.toHaveBeenCalled();
});

it('allows undoing a staged switch before any remote change', async () => {
  h.canManage = true;
  h.settings.mockResolvedValue({ enabled: false, quantityTolerancePct: '5.00', amountTolerancePct: '2.00' });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <SettingsSaveProvider administration><OrgThreeWayMatch /><SettingsSaveAction /></SettingsSaveProvider>
  </QueryClientProvider></MemoryRouter>);
  const toggle = await screen.findByRole('switch', { name: SWITCH });
  await userEvent.click(toggle);
  await userEvent.click(toggle);
  expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
});
