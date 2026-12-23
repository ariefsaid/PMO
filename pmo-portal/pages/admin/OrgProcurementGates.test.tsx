import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), getLimit: vi.fn(), setLimit: vi.fn(), canManage: true, imprestOn: true, limitRole: 'Admin' as string }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { orgSettings: { getProcurementGates: h.get, setProcurementGates: h.set }, imprest: { getProcurementLimit: h.getLimit, setProcurementLimit: h.setLimit } } }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => h.imprestOn }));
vi.mock('@/src/auth/impersonation', () => ({ useOptionalRealRole: () => h.limitRole }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o' } }) }));

import OrgProcurementGates from './OrgProcurementGates';

const OFF = { request_before_order: false, approval_before_order: false, approval_before_payment: false, receipt_before_invoice: false };
const renderIt = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><OrgProcurementGates /></QueryClientProvider>,
);

describe('OrgProcurementGates', () => {
  beforeEach(() => { vi.clearAllMocks(); h.canManage = true; h.imprestOn = true; h.limitRole = 'Admin'; h.getLimit.mockResolvedValue(null); });

  it('AC-PFE-014: an Admin turns on approval before payment', async () => {
    h.get.mockResolvedValue(OFF);
    h.set.mockResolvedValue({ ...OFF, approval_before_payment: true });
    renderIt();
    const toggle = await screen.findByRole('switch', { name: 'Approval required before payment' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(toggle);
    expect(h.set).toHaveBeenCalledWith({ approval_before_payment: true });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Approval required before payment' })).toHaveAttribute('aria-checked', 'true'));
  });

  it('turning an enabled rule off sends only that rule', async () => {
    h.get.mockResolvedValue({ ...OFF, receipt_before_invoice: true });
    h.set.mockResolvedValue(OFF);
    renderIt();
    await userEvent.click(await screen.findByRole('switch', { name: 'Receipt required before invoice' }));
    expect(h.set).toHaveBeenCalledWith({ receipt_before_invoice: false });
  });

  it('AC-PFE-014: a non-Admin sees the rules read-only', async () => {
    h.canManage = false;
    h.get.mockResolvedValue(OFF);
    renderIt();
    expect(await screen.findByRole('switch', { name: 'Approval required before payment' })).toBeDisabled();
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
  });

  it('shows all four rules, each named', async () => {
    h.get.mockResolvedValue(OFF);
    renderIt();
    expect(await screen.findAllByRole('switch')).toHaveLength(4);
    for (const name of ['Request required before order', 'Approval required before order', 'Receipt required before invoice', 'Approval required before payment']) {
      expect(screen.getByRole('switch', { name })).toBeInTheDocument();
    }
  });

  it('a refused save shows the reason and leaves the rule as it was', async () => {
    h.get.mockResolvedValue(OFF);
    h.set.mockRejectedValue(new Error('Only an Admin can change purchase rules.'));
    renderIt();
    await userEvent.click(await screen.findByRole('switch', { name: 'Approval required before order' }));
    expect(await screen.findByText(/Only an Admin can change purchase rules/)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Approval required before order' })).toHaveAttribute('aria-checked', 'false');
  });

  it('shows a loading state, then an error with retry when the rules cannot be read', async () => {
    h.get.mockRejectedValueOnce(new Error('boom')).mockResolvedValue(OFF);
    renderIt();
    expect(await screen.findByText('Purchase rules could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findAllByRole('switch')).toHaveLength(4);
  });

  it('JOB-PU20 an Admin sets the site cash limit that site cash needs', async () => {
    h.get.mockResolvedValue(OFF);
    h.setLimit.mockResolvedValue(undefined);
    renderIt();
    expect(await screen.findByText(/Not set yet/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Limit per spend'), '5000000');
    await userEvent.click(screen.getByRole('button', { name: 'Save limit' }));
    await waitFor(() => expect(h.setLimit).toHaveBeenCalledWith(5000000));
  });

  it('JOB-PU20 a role that may manage accounting but is not an Admin sees the limit and cannot change it', async () => {
    h.get.mockResolvedValue(OFF);
    h.getLimit.mockResolvedValue(5000000);
    h.limitRole = 'Executive';
    renderIt();
    expect(await screen.findByLabelText('Limit per spend')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save limit' })).toBeNull();
  });

  it('the limit field is not shown when Site cash is off', async () => {
    h.get.mockResolvedValue(OFF);
    h.imprestOn = false;
    renderIt();
    await screen.findByRole('switch', { name: 'Approval required before payment' });
    expect(screen.queryByText('Site cash limit')).toBeNull();
  });
});

describe('Purchase rules in Administration', () => {
  async function openSection() {
    const { MemoryRouter } = await import('react-router');
    const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
    h.get.mockResolvedValue(OFF);
    h.getLimit.mockResolvedValue(100);
    h.canManage = true;
    h.imprestOn = true;
    h.limitRole = 'Admin';
    vi.clearAllMocks();
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <SettingsSaveProvider administration><OrgProcurementGates /><SettingsSaveAction /></SettingsSaveProvider>
    </QueryClientProvider></MemoryRouter>);
    const toggle = await screen.findByRole('switch', { name: 'Approval required before payment' });
    const limit = await screen.findByLabelText('Limit per spend');
    await waitFor(() => expect(limit).toHaveValue('100'));
    return { toggle, limit };
  }

  it('resets both drafts without a write and blocks an invalid limit', async () => {
    const { toggle, limit } = await openSection();
    await userEvent.click(toggle);
    await userEvent.clear(limit);
    expect(h.set).not.toHaveBeenCalled();
    expect(h.setLimit).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Save limit' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(limit).toHaveValue('100');
  });

  it('keeps refused rules staged and omits reverted switches on retry', async () => {
    const { toggle } = await openSection();
    const receipt = screen.getByRole('switch', { name: 'Receipt required before invoice' });
    h.set.mockRejectedValueOnce(new Error('Rules refused')).mockResolvedValueOnce({ ...OFF, approval_before_payment: true });
    await userEvent.click(toggle);
    await userEvent.click(receipt);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Rules refused')).toBeVisible();
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(h.set).toHaveBeenCalledWith({ approval_before_payment: true, receipt_before_invoice: true });
    await userEvent.click(receipt);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull());
    expect(h.set).toHaveBeenLastCalledWith({ approval_before_payment: true });
  });

  it('retries only the failed limit and keeps the successful switch', async () => {
    const { toggle, limit } = await openSection();
    h.set.mockResolvedValue({ ...OFF, approval_before_payment: true });
    h.setLimit.mockRejectedValueOnce(new Error('Limit refused')).mockResolvedValueOnce(undefined);
    await userEvent.click(toggle);
    await userEvent.clear(limit);
    await userEvent.type(limit, '200');
    expect(h.set).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Limit refused')).toBeVisible();
    expect(limit).toHaveValue('200');
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    h.getLimit.mockResolvedValue(200);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull());
    expect(h.setLimit).toHaveBeenCalledTimes(2);
    expect(h.set).toHaveBeenCalledTimes(1);
    expect(h.set).toHaveBeenCalledWith({ approval_before_payment: true });
  });
});
