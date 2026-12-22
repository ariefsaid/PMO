import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';

const h = vi.hoisted(() => ({ setEnabled: vi.fn(), refetch: vi.fn(), data: false, error: false, can: true }));
vi.mock('@/src/hooks/useOrderReceiving', () => ({ useOrderReceivingEnabled: () => ({ data: h.data, isPending: false, isError: h.error, refetch: h.refetch }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.can }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/lib/repositories/orderReceiving', () => ({ orderReceivingRepository: { setEnabled: h.setEnabled } }));
vi.mock('@/src/lib/refusals', () => ({ useRefusalLine: () => () => 'Save failed' }));
import StockReceiving from './StockReceiving';

const mount = () => render(<QueryClientProvider client={new QueryClient()}><SettingsSaveProvider><StockReceiving /><SettingsSaveAction /></SettingsSaveProvider></QueryClientProvider>);
describe('Stock receiving settings', () => {
  beforeEach(() => { h.data = false; h.error = false; h.can = true; h.setEnabled.mockReset().mockResolvedValue(undefined); h.refetch.mockReset(); });
  it('stages, retries a failed save and persists successfully', async () => {
    h.setEnabled.mockRejectedValueOnce(new Error('no'));
    mount();
    await userEvent.click(screen.getByRole('switch'));
    expect(h.setEnabled).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Save failed')).toBeInTheDocument();
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.setEnabled).toHaveBeenCalledTimes(2));
    expect(h.setEnabled).toHaveBeenLastCalledWith(true);
  });
  it('draws one Settings card with the control in a padded setting row and a shared read-only line', () => {
    h.can = false; mount();
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByRole('switch').closest('[data-slot="setting-row"]')).not.toBeNull();
    expect(screen.getByText('Only an Admin can change this.')).toHaveAttribute('data-slot', 'settings-readonly-notice');
  });
  it('keeps the control read-only without the existing manage gate', () => {
    h.can = false; mount(); expect(screen.getByRole('switch')).toBeDisabled();
  });
  it('offers retry on load failure', async () => {
    h.error = true; mount(); await userEvent.click(screen.getByRole('button', { name: /retry/i })); expect(h.refetch).toHaveBeenCalled();
  });
});
