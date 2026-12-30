import { ToastProvider } from '@/src/components/blocks/Toast';
import { MemoryRouter } from 'react-router';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ on: false, can: true, set: vi.fn(async () => true) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.can }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { procurement: {
  setPoNeededByRequired: h.set,
} } }));
vi.mock('@/src/lib/db/orgSettingsBatch', async (original) => ({ ...(await original<typeof import('@/src/lib/db/orgSettingsBatch')>()),
  readOrgColumnsStrict: async () => ({ data: { po_needed_by_required_from: h.on ? '2026-12-01T00:00:00Z' : null }, error: null }) }));
import OrgOrderNeededBy from './OrgOrderNeededBy';

beforeEach(() => { h.on = false; h.can = true; h.set.mockClear(); });
const renderIt = () => render(<QueryClientProvider client={new QueryClient()}><OrgOrderNeededBy /></QueryClientProvider>);

describe('OrgOrderNeededBy (1124d)', () => {
  it('AC-NBY-010 reads off by default and an Admin turns it on', async () => {
    renderIt();
    const box = await screen.findByRole('switch', { name: /Require a needed-by date/ });
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    await waitFor(() => expect(h.set).toHaveBeenCalledWith(true));
  });
  it('AC-NBY-010 a role that may not manage sees it read-only', async () => {
    h.can = false;
    renderIt();
    expect(await screen.findByRole('switch', { name: /Require a needed-by date/ })).toBeDisabled();
  });
});

it('stages the switch, supports reset and keeps the draft for retry', async () => {
  const user = userEvent.setup();
  h.set.mockRejectedValueOnce(new Error('offline'));
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ToastProvider>
    <SettingsSaveProvider administration><OrgOrderNeededBy /><SettingsSaveAction /></SettingsSaveProvider>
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
  expect(h.set).toHaveBeenCalledWith(true);
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument());
  expect(h.set).toHaveBeenCalledTimes(2);
});

it('shows the live saved switch state and a held-draft notice when Admin access is lost', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Panel = ({ tick }: { tick: number }) => (
    <MemoryRouter><QueryClientProvider client={client}><ToastProvider>
      <div data-tick={tick}><SettingsSaveProvider administration><OrgOrderNeededBy /><SettingsSaveAction /></SettingsSaveProvider></div>
    </ToastProvider></QueryClientProvider></MemoryRouter>
  );
  const view = render(<Panel tick={0} />);
  const control = await screen.findByRole('switch');
  await userEvent.click(control);
  expect(control).toBeChecked();
  h.can = false;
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
    <SettingsSaveProvider administration><OrgOrderNeededBy /><SettingsSaveAction /></SettingsSaveProvider>
  </ToastProvider></QueryClientProvider></MemoryRouter>);
  const control = await screen.findByRole('switch');
  await userEvent.click(control);
  h.on = true;
  await client.invalidateQueries();
  expect((await screen.findByText(/saved setting changed/i)).closest('[role="status"]')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.click(screen.getAllByRole('button', { name: 'Reset' })[0]);
  expect(control).toBeChecked();
  expect(screen.queryByText(/saved setting changed/i)).not.toBeInTheDocument();
  expect(h.set).not.toHaveBeenCalled();
});
