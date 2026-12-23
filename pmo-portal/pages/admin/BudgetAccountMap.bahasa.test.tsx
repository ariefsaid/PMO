const ledgerMock = vi.hoisted(() => vi.fn().mockResolvedValue([{ external_tier: 'erpnext', status: 'active' }]));
vi.mock('@/src/lib/repositories', () => ({ repositories: { integrations: { listBindings: ledgerMock } } }));
/**
 * #693 (F-1) — Administration › Budget account map shipped hard-coded English. Rendered under the
 * real `id` catalogue the heading, column headers, unmapped pill, row actions, dialogs and
 * validation must read as Bahasa. Budget category NAMES (domain vocabulary shared with the budget
 * tabs) stay as they are.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';

const { listMock, catalogueMock } = vi.hoisted(() => ({ listMock: vi.fn(), catalogueMock: vi.fn() }));
vi.mock('@/src/lib/repositories/budgetProjection', () => ({
  listBudgetCategoryAccountMap: listMock,
  listBudgetPostingAccountCatalogue: catalogueMock,
  createBudgetCategoryAccountMapRow: vi.fn(),
  updateBudgetCategoryAccountMapRow: vi.fn(),
  deleteBudgetCategoryAccountMapRow: vi.fn(),
  setBudgetPushAccount: vi.fn(),
}));

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' } }) }));
vi.mock('@/src/hooks/useErpnextBinding', () => ({ useErpnextBinding: () => ({ data: { status: 'active' }, isError: false }) }));
let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

import BudgetAccountMap from './BudgetAccountMap';

const renderPage = () =>
  render(
    <BahasaProvider>
      <MemoryRouter initialEntries={['/administration/accounting']}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ToastProvider>
            <BudgetAccountMap />
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>
    </BahasaProvider>,
  );

beforeEach(() => {
  realRole = 'Admin';
  listMock.mockReset();
  catalogueMock.mockReset();
  catalogueMock.mockResolvedValue({ source: 'mirror', accounts: [
    { account: '5100 - Direct Costs', accountName: 'Labor', accountNumber: '5100', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    { account: '5200 - Materials', accountName: 'Materials', accountNumber: '5200', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
    { account: '5400 - Travel Expenses', accountName: 'Travel expenses', accountNumber: '5400', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false },
  ] });
});

describe('Budget account map in Bahasa (#693 F-1)', () => {
  it('AC-CAT-005: translates the new category in the row and mapping dialog and the original seven use the same Bahasa names as the budget lists (#2497)', async () => {
    listMock.mockResolvedValue([{ id: 'm-labor', category: 'Labor', erpAccount: '5100 - Direct Costs', isPushTarget: true }]);
    renderPage();
    expect(await screen.findByText('Biaya khusus')).toBeInTheDocument();
    expect(screen.getByText('Tenaga kerja')).toBeInTheDocument();
    const row = (await screen.findByText('Biaya khusus')).closest('tr')!;
    await userEvent.click(within(row).getByLabelText('Opsi akun'));
    await userEvent.click(within(row).getByRole('button', { name: 'Petakan Biaya khusus' }));
    expect(await screen.findByRole('dialog', { name: 'Petakan Biaya khusus' })).toBeInTheDocument();
  });

  it('AC-TVC-001: translates Travel & accommodation and Vehicle from the finance catalogue', async () => {
    listMock.mockResolvedValue([{ id: 'm-labor', category: 'Labor', erpAccount: '5100 - Direct Costs', isPushTarget: true }]);
    renderPage();
    expect(await screen.findByText('Perjalanan & akomodasi')).toBeInTheDocument();
    expect(screen.getByText('Kendaraan')).toBeInTheDocument();
    const row = screen.getByText('Kendaraan').closest('tr')!;
    await userEvent.click(within(row).getByLabelText('Opsi akun'));
    await userEvent.click(within(row).getByRole('button', { name: 'Petakan Kendaraan' }));
    expect(await screen.findByRole('dialog', { name: 'Petakan Kendaraan' })).toBeInTheDocument();
  });

  it('AC-BUD-OVERHEADS-001: labels Overheads as project operating costs and explains the mapping basis', async () => {
    listMock.mockResolvedValue([]);
    renderPage();

    const row = (await screen.findByText('Biaya operasional proyek')).closest('tr')!;
    expect(within(row).getByText('Biaya operasional proyek')).toBeInTheDocument();
    expect(within(row).getByText('Biaya langsung proyek, bukan biaya overhead perusahaan.')).toBeInTheDocument();
  });

  it('#693: heading, column headers, unmapped pill and row actions are Bahasa', async () => {
    listMock.mockResolvedValue([{ id: 'm-labor', category: 'Labor', erpAccount: '5100 - Direct Costs', isPushTarget: true }]);
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Peta akun anggaran' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Peta kategori anggaran ke akun ERP' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Kategori' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Akun ERP' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Aksi' })).toBeInTheDocument();
    expect(screen.getAllByText('Belum dipetakan').length).toBe(9);
    const labor = (await screen.findByText('Tenaga kerja')).closest('tr')!;
    expect(within(labor).getByLabelText('Opsi akun')).toBeInTheDocument();
    await userEvent.click(within(labor).getByLabelText('Opsi akun'));
    expect(within(labor).getByRole('button', { name: 'Edit 5100 - Direct Costs' })).toBeInTheDocument();
    expect(within(labor).getByRole('button', { name: 'Hapus 5100 - Direct Costs' })).toBeInTheDocument();
  });

  it('#693: the load-error state is Bahasa', async () => {
    listMock.mockRejectedValue(new Error('boom'));
    renderPage();
    expect(await screen.findByText('Peta akun tidak dapat dimuat.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeInTheDocument();
  });

  it('#693: the map form uses the searchable catalogue and excludes an account already assigned elsewhere', async () => {
    listMock.mockResolvedValue([{ id: 'm-labor', category: 'Labor', erpAccount: '5100 - Direct Costs', isPushTarget: true }]);
    renderPage();
    const materials = (await screen.findByText('Material')).closest('tr')!;
    await userEvent.click(within(materials).getByLabelText('Opsi akun'));
    await userEvent.click(within(materials).getByRole('button', { name: 'Petakan Material' }));
    const dialog = await screen.findByRole('dialog', { name: 'Petakan Material' });
    expect(within(dialog).getByRole('combobox', { name: /Akun ERP/ })).toHaveTextContent('mis. 5100 - Biaya Langsung');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Akun ERP/ }));
    const search = await screen.findByRole('combobox', { name: /^(search|cari) /i });
    await userEvent.type(search, '5100 - Direct Costs');
    expect(screen.queryByRole('option', { name: /5100 - Direct Costs/i })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Simpan pemetaan' })).toBeDisabled();
  });

  it('#693: the unmap confirm is Bahasa', async () => {
    listMock.mockResolvedValue([{ id: 'm-labor', category: 'Labor', erpAccount: '5100 - Direct Costs', isPushTarget: true }]);
    renderPage();
    const labor = (await screen.findByText('Tenaga kerja')).closest('tr')!;
    await userEvent.click(within(labor).getByLabelText('Opsi akun'));
    await userEvent.click(within(labor).getByRole('button', { name: 'Hapus 5100 - Direct Costs' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Hapus pemetaan Tenaga kerja?' });
    expect(within(confirm).getByRole('button', { name: 'Hapus pemetaan' })).toBeInTheDocument();
    expect(
      within(confirm).getByText(
        'Kategori ini tidak akan memiliki akun ERP. Pengiriman anggaran dengan jumlah bukan nol pada kategori ini akan ditolak hingga dipetakan kembali.',
      ),
    ).toBeInTheDocument();
  });
});
