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
  getPoNeededByRequired: async () => h.on,
  setPoNeededByRequired: h.set,
} } }));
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
