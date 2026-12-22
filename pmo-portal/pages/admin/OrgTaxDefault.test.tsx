/**
 * `OD-TAX-1` / #548 — Administration › Default tax treatment.
 *
 * Two things are under test and they are not the same thing: that an Admin can move the org's
 * pre-selection, and that everyone ELSE sees the value without a control. `can('manage',
 * 'orgAccounting')` reads the REAL JWT role, mirroring migration 0207's Admin-only RLS policy
 * exactly — the FE may be stricter than RLS, never looser, and this gate is UX while RLS is the
 * authority (ADR-0016).
 *
 * Mirrors BudgetAccountMap.test.tsx's idiom: react-query + the repository seam mocked directly,
 * `usePermission` driven through the mocked `useEffectiveRole`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';
import { AccountingHelp } from './AccountingHelp';
import { findPageAnnouncement, queryPageAnnouncement } from '@/src/components/ui/__tests__/announcementTestQueries';

const { getTaxDefault, setTaxDefault } = vi.hoisted(() => ({
  getTaxDefault: vi.fn(),
  setTaxDefault: vi.fn(),
}));

vi.mock('@/src/lib/repositories', () => ({
  repositories: { orgSettings: { getTaxDefault, setTaxDefault } },
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }),
}));

let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

import OrgTaxDefault from './OrgTaxDefault';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';

const renderPanel = (role: Role = 'Admin') => {
  realRole = role;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <OrgTaxDefault />
      </ToastProvider>
    </QueryClientProvider>,
  );
};

const select = () => screen.getByTestId('org-tax-default-select') as HTMLSelectElement;

beforeEach(() => {
  getTaxDefault.mockReset().mockResolvedValue('exclusive');
  setTaxDefault.mockReset().mockResolvedValue(undefined);
});

describe('OrgTaxDefault — the org-wide pre-selection (OD-TAX-1, migration 0207)', () => {
  it('stages the tax choice for the settings footer and resets without writing', async () => {
    realRole = 'Admin';
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><SettingsSaveProvider><OrgTaxDefault /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
    await waitFor(() => expect(select().value).toBe('exclusive'));
    await userEvent.selectOptions(select(), 'inclusive');
    expect(screen.getByText('Changed')).toBeVisible();
    expect(setTaxDefault).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByText('Changed')).not.toBeInTheDocument();
    expect(select()).toHaveValue('exclusive');
    await userEvent.selectOptions(select(), 'inclusive');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(setTaxDefault).toHaveBeenCalledWith('inclusive'));
  });
  it('#548: an Admin sees the current default in an editable control', async () => {
    renderPanel('Admin');
    await waitFor(() => expect(select().value).toBe('exclusive'));
    expect(select()).toBeEnabled();
  });

  it('#548: the control shows what the ORG holds — an inclusive org reads inclusive', async () => {
    getTaxDefault.mockResolvedValue('inclusive');
    renderPanel('Admin');
    await waitFor(() => expect(select().value).toBe('inclusive'));
  });

  it('#548: changing it writes through the repository seam', async () => {
    renderPanel('Admin');
    await waitFor(() => expect(select().value).toBe('exclusive'));
    await userEvent.selectOptions(select(), 'inclusive');
    await waitFor(() => expect(setTaxDefault).toHaveBeenCalledWith('inclusive'));
  });

  it('#548: a failed write surfaces a classified warning rather than a silent no-op', async () => {
    setTaxDefault.mockRejectedValue(Object.assign(new Error('denied'), { code: '42501' }));
    renderPanel('Admin');
    await waitFor(() => expect(select().value).toBe('exclusive'));
    await userEvent.selectOptions(select(), 'inclusive');
    await waitFor(() => expect(setTaxDefault).toHaveBeenCalled());
    expect(await findToastAnnouncement('alert', /permission|not allowed|access/i)).toBeInTheDocument();
  });

  it.each<Role>(['Project Manager', 'Finance', 'Executive', 'Engineer'])(
    '#548: %s sees the value but NO control — an accounting posture is an Admin decision',
    async (role) => {
      renderPanel(role);
      expect(await screen.findByTestId('org-tax-default-readonly')).toBeInTheDocument();
      expect(screen.queryByTestId('org-tax-default-select')).not.toBeInTheDocument();
      expect(setTaxDefault).not.toHaveBeenCalled();
    },
  );

  it('#548: the Accounting help states, before anyone changes it, that existing records are untouched', async () => {
    // The single most important sentence on this screen: the setting pre-selects, it does not
    // restate history. The panel no longer prints it: the page's one help popover (AccountingHelp)
    // holds it under this section's name, so the panel shows the field only.
    renderPanel('Admin');
    await waitFor(() => expect(select().value).toBe('exclusive'));
    expect(screen.queryByText(/existing records keep theirs/i)).not.toBeInTheDocument();
    render(<AccountingHelp />);
    expect(screen.getByText('Default tax treatment', { selector: 'dt' })).toBeInTheDocument();
    expect(screen.getByText(/existing records keep theirs/i)).toBeInTheDocument();
  });

  it('#695: a rejected default read shows an error with Retry, not a skeleton that never resolves', async () => {
    getTaxDefault.mockRejectedValue(new Error('network down'));
    renderPanel('Admin');
    expect(await findPageAnnouncement('alert', /The default tax treatment could not be loaded/i)).toHaveTextContent(/The default tax treatment could not be loaded/i);
    expect(screen.queryByTestId('org-tax-default-loading')).not.toBeInTheDocument();
    expect(screen.queryByTestId('org-tax-default-select')).not.toBeInTheDocument();

    // Retry re-runs the read; a recovered read replaces the error with the control.
    getTaxDefault.mockResolvedValue('inclusive');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(select().value).toBe('inclusive'));
    expect(queryPageAnnouncement('alert', /The default tax treatment could not be loaded/i)).toBeNull();
  });

  it('#695: a failed BACKGROUND refetch after a good read keeps the working control — the error replaces nothing', async () => {
    renderPanel('Admin');
    await waitFor(() => expect(select().value).toBe('exclusive'));
    // The save succeeds, the invalidation refetch that follows it fails.
    getTaxDefault.mockRejectedValue(new Error('network down'));
    await userEvent.selectOptions(select(), 'inclusive');
    await waitFor(() => expect(getTaxDefault).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(setTaxDefault).toHaveBeenCalledWith('inclusive'));
    expect(screen.queryByText(/The default tax treatment could not be loaded/i)).not.toBeInTheDocument();
    expect(select()).toBeInTheDocument();
  });

  it('#695: a read that resolves with NO value is an error with Retry, not a skeleton that never resolves', async () => {
    getTaxDefault.mockResolvedValue(null);
    renderPanel('Admin');
    expect(await findPageAnnouncement('alert', /The default tax treatment could not be loaded/i)).toHaveTextContent(/The default tax treatment could not be loaded/i);
    expect(screen.queryByTestId('org-tax-default-loading')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('AC-RAM-005: while the new default is being written, the control is disabled so a second change cannot race it', async () => {
    let finishWrite: () => void = () => {};
    setTaxDefault.mockReturnValue(
      new Promise<void>((resolve) => {
        finishWrite = resolve;
      }),
    );
    renderPanel('Admin');
    await waitFor(() => expect(select().value).toBe('exclusive'));

    await userEvent.selectOptions(select(), 'inclusive');
    await waitFor(() => expect(select()).toBeDisabled());

    finishWrite();
    await waitFor(() => expect(select()).toBeEnabled());
  });
});
