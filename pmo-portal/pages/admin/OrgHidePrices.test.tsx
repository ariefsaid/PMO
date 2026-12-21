import { MemoryRouter } from 'react-router';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
/** AC-010 (#2699) — Administration › Hide prices from requesters: one setting, off by default, Admin-only, English and Bahasa labels. */
import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import en from '@/public/locales/en/administration.json';
import id from '@/public/locales/id/administration.json';

const h = vi.hoisted(() => ({ canManage: true, get: vi.fn(), set: vi.fn() }));
vi.mock('@/src/lib/repositories/hidePrices', () => ({ hidePricesRepository: { getEnabled: h.get, setEnabled: h.set } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'fixture-admin', org_id: 'fixture-org' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
import OrgHidePrices from './OrgHidePrices';

beforeEach(() => {
  vi.clearAllMocks();
  h.canManage = true;
  h.get.mockResolvedValue(false);
  h.set.mockResolvedValue(undefined);
});

function renderSetting() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ToastProvider><OrgHidePrices /></ToastProvider></QueryClientProvider>);
}

it('AC-010 reads Off by default and an Admin turns it on', async () => {
  renderSetting();
  const user = userEvent.setup();
  expect(await screen.findByText('Off')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Hide prices from requesters' }));
  expect(h.set).toHaveBeenCalledWith(true);
});

it('AC-010 an Admin can turn it off again', async () => {
  h.get.mockResolvedValue(true);
  renderSetting();
  const user = userEvent.setup();
  expect(await screen.findByText('On')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Show prices to requesters again' }));
  expect(h.set).toHaveBeenCalledWith(false);
});

it('AC-010 a person who cannot change it reads the state and has no button', async () => {
  h.canManage = false;
  renderSetting();
  expect(await screen.findByText('Off')).toBeInTheDocument();
  expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /prices/i })).not.toBeInTheDocument();
});

it('AC-010 every label exists in English and Bahasa Indonesia', () => {
  const keys = Object.keys((en as { admin: { hidePrices: object } }).admin.hidePrices).sort();
  expect(keys.length).toBeGreaterThan(5);
  expect(Object.keys((id as { admin: { hidePrices: object } }).admin.hidePrices).sort()).toEqual(keys);
});

it('stages price visibility until the Admin saves', async () => {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ToastProvider>
    <SettingsSaveProvider administration><OrgHidePrices /><SettingsSaveAction /></SettingsSaveProvider>
  </ToastProvider></QueryClientProvider></MemoryRouter>);
  await userEvent.click(await screen.findByRole('button', { name: 'Hide prices from requesters' }));
  expect(h.set).not.toHaveBeenCalled();
  expect(screen.getByText('On')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(h.set).toHaveBeenCalledWith(true);
});

it('shows the live saved value and a held-draft notice when Admin access is lost', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Panel = ({ tick }: { tick: number }) => (
    <MemoryRouter><QueryClientProvider client={client}><ToastProvider>
      <div data-tick={tick}><SettingsSaveProvider administration><OrgHidePrices /><SettingsSaveAction /></SettingsSaveProvider></div>
    </ToastProvider></QueryClientProvider></MemoryRouter>
  );
  const view = render(<Panel tick={0} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Hide prices from requesters' }));
  expect(screen.getByText('On')).toBeVisible();
  h.canManage = false;
  view.rerender(<Panel tick={1} />);
  expect(screen.getByText('Off')).toBeVisible();
  expect(screen.getByText(/unsaved change is kept/i)).toHaveAttribute('role', 'status');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
  expect(h.set).not.toHaveBeenCalled();
});

it('exposes a remote conflict with Reset when the saved setting changes under a dirty draft', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><ToastProvider>
    <SettingsSaveProvider administration><OrgHidePrices /><SettingsSaveAction /></SettingsSaveProvider>
  </ToastProvider></QueryClientProvider></MemoryRouter>);
  await userEvent.click(await screen.findByRole('button', { name: 'Hide prices from requesters' }));
  h.get.mockResolvedValue(true);
  await client.invalidateQueries();
  expect((await screen.findByText(/saved setting changed/i)).closest('[role="status"]')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.click(screen.getAllByRole('button', { name: 'Reset' })[0]);
  expect(screen.getByText('On')).toBeVisible();
  expect(screen.queryByText(/saved setting changed/i)).not.toBeInTheDocument();
  expect(h.set).not.toHaveBeenCalled();
});
