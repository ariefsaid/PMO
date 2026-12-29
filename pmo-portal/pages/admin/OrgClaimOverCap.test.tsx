import { MemoryRouter } from 'react-router';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
/** AC-SCS-011 (survey-cap-stop) — Administration › Claims over the claimable quantity: warn by default, Admin-only, English and Bahasa labels. */
import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import en from '@/public/locales/en/administration.json';
import id from '@/public/locales/id/administration.json';

const h = vi.hoisted(() => ({ canManage: true, get: vi.fn(), set: vi.fn() }));
vi.mock('@/src/lib/repositories/claimOverCap', () => ({ claimOverCapRepository: { set: h.set } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'fixture-admin', org_id: 'fixture-org' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
vi.mock('@/src/lib/db/orgSettingsBatch', async (original) => ({ ...(await original<typeof import('@/src/lib/db/orgSettingsBatch')>()),
  readOrgColumnsStrict: async () => ({ data: { claim_quantity_over_cap: await h.get() }, error: null }) }));
import OrgClaimOverCap from './OrgClaimOverCap';

beforeEach(() => {
  vi.clearAllMocks();
  h.canManage = true;
  h.get.mockResolvedValue('warn');
  h.set.mockResolvedValue(undefined);
});

function renderSetting() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ToastProvider><OrgClaimOverCap /></ToastProvider></QueryClientProvider>);
}

it('AC-SCS-011 reads Warn by default and an Admin switches to Refuse', async () => {
  renderSetting();
  const user = userEvent.setup();
  // #1126: one switch, off = warn only, on = refuse.
  const refuse = await screen.findByRole('switch', { name: 'Refuse claims over the claimable quantity' });
  expect(refuse).not.toBeChecked();
  await user.click(refuse);
  expect(h.set).toHaveBeenCalledWith('block');
});

it('AC-SCS-011 an Admin can go back to warning only', async () => {
  h.get.mockResolvedValue('block');
  renderSetting();
  const user = userEvent.setup();
  const refuse = await screen.findByRole('switch', { name: 'Refuse claims over the claimable quantity' });
  await waitFor(() => expect(refuse).toBeChecked());
  await user.click(refuse);
  expect(h.set).toHaveBeenCalledWith('warn');
});

it('AC-SCS-011 a person who cannot change it reads the state, no button, and is told why', async () => {
  h.canManage = false;
  renderSetting();
  const refuse = await screen.findByRole('switch', { name: 'Refuse claims over the claimable quantity' });
  expect(refuse).not.toBeChecked();
  expect(refuse).toBeDisabled();
  expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
});

it('AC-SCS-011 every label exists in English and Bahasa Indonesia', () => {
  const keys = Object.keys((en as { admin: { claimOverCap: object } }).admin.claimOverCap).sort();
  expect(keys.length).toBeGreaterThan(5);
  expect(Object.keys((id as { admin: { claimOverCap: object } }).admin.claimOverCap).sort()).toEqual(keys);
});

it('stages the switch, supports reset and keeps the draft for retry', async () => {
  const user = userEvent.setup();
  h.set.mockRejectedValueOnce(new Error('offline'));
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ToastProvider>
    <SettingsSaveProvider administration><OrgClaimOverCap /><SettingsSaveAction /></SettingsSaveProvider>
  </ToastProvider></QueryClientProvider></MemoryRouter>);
  const control = await screen.findByRole('switch');
  await user.click(control);
  expect(control).toBeChecked();
  expect(h.set).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(control).not.toBeChecked();
  await user.click(control);
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText('Some changes were not saved. Try again.');
  expect(control).toBeChecked();
  expect(h.set).toHaveBeenCalledWith('block');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument());
  expect(h.set).toHaveBeenCalledTimes(2);
});

it('shows the live saved switch state and a held-draft notice when Admin access is lost', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Panel = ({ tick }: { tick: number }) => (
    <MemoryRouter><QueryClientProvider client={client}><ToastProvider>
      <div data-tick={tick}><SettingsSaveProvider administration><OrgClaimOverCap /><SettingsSaveAction /></SettingsSaveProvider></div>
    </ToastProvider></QueryClientProvider></MemoryRouter>
  );
  const view = render(<Panel tick={0} />);
  const control = await screen.findByRole('switch');
  await userEvent.click(control);
  expect(control).toBeChecked();
  h.canManage = false;
  view.rerender(<Panel tick={1} />);
  expect(control).not.toBeChecked();
  expect(control).toBeDisabled();
  expect(screen.getByText(/unsaved change is kept/i)).toHaveAttribute('role', 'status');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
  expect(h.set).not.toHaveBeenCalled();
});

it('exposes a remote conflict with Reset when the saved setting changes under a dirty draft', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><ToastProvider>
    <SettingsSaveProvider administration><OrgClaimOverCap /><SettingsSaveAction /></SettingsSaveProvider>
  </ToastProvider></QueryClientProvider></MemoryRouter>);
  const control = await screen.findByRole('switch');
  await userEvent.click(control);
  h.get.mockResolvedValue('block');
  await client.invalidateQueries();
  expect((await screen.findByText(/saved setting changed/i)).closest('[role="status"]')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.click(screen.getAllByRole('button', { name: 'Reset' })[0]);
  expect(control).toBeChecked();
  expect(screen.queryByText(/saved setting changed/i)).not.toBeInTheDocument();
  expect(h.set).not.toHaveBeenCalled();
});
