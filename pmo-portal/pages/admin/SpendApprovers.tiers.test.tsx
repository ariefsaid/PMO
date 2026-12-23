import { pickOption } from '@/src/test/pickCombobox';
/**
 * AC-TIER-012 — Administration › Spend approvers, amount tiers (#2695). UX only (ADR-0016): the
 * spend_approval_settings and spend_approvers RLS are the authority (supabase/tests/spend_approval_tiers.test.sql).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { toast as sonnerToast } from 'sonner';

const m = vi.hoisted(() => ({
  listSpendApprovers: vi.fn(),
  addSpendApprover: vi.fn(),
  removeSpendApprover: vi.fn(),
  getSpendApprovalTiersEnabled: vi.fn(),
  setSpendApprovalTiersEnabled: vi.fn(),
  listOrgProfiles: vi.fn(),
  org: { current: { data: { currency: 'IDR', timezone: 'UTC' } as { currency: string; timezone: string } | undefined, isPlaceholderData: false, isError: false, refetch: vi.fn() } },
}));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => m.org.current }));

vi.mock('@/src/lib/db/spendApproverPeople', () => ({
  searchSpendApproverPeople: async () => ({ rows: [{ id: 'u-exec', full_name: 'Eve Exec', email: null }], hasMore: false }),
}));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    orgSettings: {
      listSpendApprovers: m.listSpendApprovers,
      addSpendApprover: m.addSpendApprover,
      removeSpendApprover: m.removeSpendApprover,
    },
    profile: { listOrgProfiles: m.listOrgProfiles },
  },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-admin', org_id: 'org-1' } }) }));
let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole: realRole }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => ({ data: [], isError: false, refetch: async () => undefined }),
}));

vi.mock('@/src/lib/repositories/spendApprovalSettings', () => ({
  spendApprovalSettingsRepository: {
    getTiersEnabled: m.getSpendApprovalTiersEnabled,
    setTiersEnabled: m.setSpendApprovalTiersEnabled,
  },
}));

import SpendApprovers from './SpendApprovers';

const renderPanel = (role: Role) => {
  realRole = role;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <SpendApprovers />
      </ToastProvider>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  m.listSpendApprovers.mockReset().mockResolvedValue([
    { id: 'sa-1', projectId: null, projectName: null, profileId: 'u-fin', fullName: 'Fiona Finance' },
    { id: 'sa-2', projectId: null, projectName: null, profileId: 'u-exec', fullName: 'Eve Exec', minAmount: 100000 },
  ]);
  m.addSpendApprover.mockReset().mockResolvedValue(undefined);
  m.removeSpendApprover.mockReset().mockResolvedValue(undefined);
  m.getSpendApprovalTiersEnabled.mockReset().mockResolvedValue(false);
  m.setSpendApprovalTiersEnabled.mockReset().mockResolvedValue(undefined);
  m.listOrgProfiles.mockReset().mockResolvedValue([
    { id: 'u-exec', full_name: 'Eve Exec', role: 'Executive', status: 'active' },
  ]);
  m.org.current = { data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() };
});
afterEach(() => {
  act(() => { sonnerToast.dismiss(); });
});

describe('AC-TIER-012 amount tiers on the spend approvers card', () => {
  it('AC-TIER-012: an Admin turns the approver-by-amount setting on', async () => {
    renderPanel('Admin');
    const box = await screen.findByRole('checkbox', { name: 'Choose the approver by amount' });
    await waitFor(() => expect(box).not.toBeDisabled());
    await userEvent.click(box);
    await waitFor(() => expect(m.setSpendApprovalTiersEnabled).toHaveBeenCalledWith(true));
  });

  it('AC-TIER-012: with tiers off, rows show no tier label', async () => {
    renderPanel('Admin');
    await screen.findByText('Fiona Finance');
    expect(screen.queryByTestId('spend-approver-tier')).not.toBeInTheDocument();
  });

  it('AC-TIER-012: with tiers on, each row names its tier', async () => {
    m.getSpendApprovalTiersEnabled.mockResolvedValue(true);
    renderPanel('Admin');
    await screen.findByText('Fiona Finance');
    await waitFor(() => expect(screen.getAllByTestId('spend-approver-tier')).toHaveLength(2));
    const labels = screen.getAllByTestId('spend-approver-tier').map((n) => n.textContent);
    expect(labels).toEqual(['Base tier', expect.stringMatching(/^From .*100.*000/)]);
  });

  it('AC-TIER-012: an Admin adds an approver with a from-amount', async () => {
    renderPanel('Admin');
    await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
    await pickOption(screen.findByLabelText('Person'), 'Eve Exec');
    const amount = screen.getByLabelText(/From amount/);
    expect(amount.parentElement).toHaveTextContent('IDR');
    await userEvent.type(amount, '250000');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(m.addSpendApprover).toHaveBeenCalledWith('u-exec', null, 250000));
  });

  it('shows no guessed currency on the from-amount while the organisation currency loads, and keeps the field usable', async () => {
    m.org.current = { data: undefined, isPlaceholderData: false, isError: false, refetch: vi.fn() };
    renderPanel('Admin');
    await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
    await pickOption(screen.findByLabelText('Person'), 'Eve Exec');
    const amount = screen.getByLabelText(/From amount/);
    expect(amount.parentElement).not.toHaveTextContent('USD');
    expect(amount).toBeEnabled();
    await userEvent.type(amount, '250000');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(m.addSpendApprover).toHaveBeenCalledWith('u-exec', null, 250000));
  });

  it('AC-TIER-012: an empty from-amount adds the base tier (null)', async () => {
    renderPanel('Admin');
    await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
    await pickOption(screen.findByLabelText('Person'), 'Eve Exec');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(m.addSpendApprover).toHaveBeenCalledWith('u-exec', null));
  });

  it('AC-TIER-012: a negative from-amount is refused before it is sent', async () => {
    renderPanel('Admin');
    await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
    await pickOption(screen.findByLabelText('Person'), 'Eve Exec');
    await userEvent.type(screen.getByLabelText(/From amount/), '-5');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Enter an amount of zero or more.')).toBeInTheDocument();
    expect(m.addSpendApprover).not.toHaveBeenCalled();
  });

  it.each([
    ['id-ID', '85.000', 85000], ['id-ID', '85.000,50', 85000.5], ['en-US', '85,000.50', 85000.5], ['en-US', '85,000', 85000], ['en-US', '0', 0],
  ])('reads a from-amount typed in %s as "%s" as %d', async (numberLocale, typed, amount) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
    try {
      renderPanel('Admin');
      await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
      await pickOption(screen.findByLabelText('Person'), 'Eve Exec');
      await userEvent.type(screen.getByLabelText(/From amount/), typed);
      await userEvent.click(screen.getByRole('button', { name: 'Add' }));
      await waitFor(() => expect(m.addSpendApprover).toHaveBeenCalledWith('u-exec', null, amount));
    } finally { resetActiveLocale(); }
  });

  it.each([['id-ID', '85,000.50'], ['id-ID', '85.5'], ['en-US', '85.000,50']])('refuses a from-amount typed in %s as "%s"', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
    try {
      renderPanel('Admin');
      await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
      await pickOption(screen.findByLabelText('Person'), 'Eve Exec');
      await userEvent.type(screen.getByLabelText(/From amount/), typed);
      await userEvent.click(screen.getByRole('button', { name: 'Add' }));
      expect(await screen.findByText('Enter an amount of zero or more.')).toBeInTheDocument();
      expect(m.addSpendApprover).not.toHaveBeenCalled();
    } finally { resetActiveLocale(); }
  });

  it('AC-TIER-012: a non-Admin sees no switch', async () => {
    renderPanel('Finance');
    await screen.findByText('Fiona Finance');
    expect(screen.queryByRole('checkbox', { name: 'Choose the approver by amount' })).not.toBeInTheDocument();
  });

  it('AC-TIER-012: the Bahasa Indonesia strings exist beside the English ones', async () => {
    const en = (await import('../../public/locales/en/administration.json')).default as { admin: { spendApprovers: { tiers: Record<string, string> } } };
    const id = (await import('../../public/locales/id/administration.json')).default as { admin: { spendApprovers: { tiers: Record<string, string> } } };
    expect(Object.keys(id.admin.spendApprovers.tiers).sort()).toEqual(Object.keys(en.admin.spendApprovers.tiers).sort());
  });
});

it('explains an unavailable tier setting with retry alongside loaded approvers', async () => {
  m.getSpendApprovalTiersEnabled.mockRejectedValue(new Error('offline'));
  renderPanel('Admin');
  expect(await screen.findByRole('button', { name: /Retry/i })).toBeInTheDocument();
  expect(screen.getByText('Fiona Finance')).toBeInTheDocument();
});

it('stages the amount switch in Administration and resets it without a write', async () => {
  realRole = 'Admin';
  const { MemoryRouter } = await import('react-router');
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ToastProvider>
    <SettingsSaveProvider administration><SpendApprovers /><SettingsSaveAction /></SettingsSaveProvider>
  </ToastProvider></QueryClientProvider></MemoryRouter>);
  const box = await screen.findByRole('checkbox', { name: 'Choose the approver by amount' });
  await waitFor(() => expect(box).toBeEnabled());
  await userEvent.click(box);
  expect(m.setSpendApprovalTiersEnabled).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(box).not.toBeChecked();
  await userEvent.click(box);
  m.getSpendApprovalTiersEnabled.mockResolvedValue(true);
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(m.setSpendApprovalTiersEnabled).toHaveBeenCalledWith(true));
  expect(m.setSpendApprovalTiersEnabled).toHaveBeenCalledTimes(1);
});
