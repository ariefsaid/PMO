import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import i18next from 'i18next';
import idFinanceHub from '../../public/locales/id/financeHub.json';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
// The real derivation: the page, the home selectors and this test all read the same pack.
import { buildManagementPack, selectLeftToBillTotals, type ManagementPack as Pack } from '@/src/lib/reports/managementPack';
import { selectLeftToBillByProject } from '@/src/components/dashboard/restructure/useCompanyFigures';
import type { ManagementPackFacts } from '@/src/lib/db/managementPack';

const h = vi.hoisted(() => ({ pack: undefined as unknown }));

vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
vi.mock('@/src/hooks/useManagementPack', () => ({
  useManagementPack: () => ({ data: h.pack, isPending: false, isError: false, error: null, refetch: vi.fn() }),
  useRecordProjectProgress: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({ useProjectsDelivery: () => ({ data: {} }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => { throw new Error('useProjects must not be called'); } }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useRevenuePerProject: () => { throw new Error('useRevenuePerProject must not be called'); },
  useSalesInvoices: () => ({ data: [], isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportTable: vi.fn(), exportXlsx: vi.fn(), busy: false }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-fin', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: 'Finance', realRole: 'Finance', canImpersonate: false, viewAs: vi.fn() }),
}));

import ManagementPack from '../ManagementPack';

// One IDR contract of 1,000,000: 60% complete (600,000 recognised) but only 200,000 invoiced.
const facts: ManagementPackFacts = {
  from: '2026-03-01', to: '2026-04-01', timezone: 'Asia/Jakarta', org_currency: 'IDR', undated_invoice_count: 0,
  projects: [{
    id: 'p1', name: 'Alpha', pmo_project_number: null, code: null, status: 'Ongoing Project', on_hand: true, currency: 'IDR',
    contract_net: 1_000_000, start_date: null, end_date: null, project_manager_id: 'u-pm', project_manager_name: 'Test Manager', client_name: null,
  }],
  invoiced: [{ project_id: 'p1', currency: 'IDR', month: '2026-03-01', net: 200_000, invoice_count: 1 }],
  invoiced_before: [],
  invoice_counts: [{ project_id: 'p1', currency: 'IDR', invoice_count: 1 }],
  progress: [{ project_id: 'p1', month: '2026-03-01', pct_complete: 60, entered_at: '2026-03-31T10:00:00Z', entered_by_name: 'Fin' }],
};

const renderPage = () => render(<MemoryRouter><ToastProvider><ManagementPack /></ToastProvider></MemoryRouter>);
const alphaRow = () => screen.getAllByRole('row').find((r) => within(r).queryByTestId('pack-cell-contract')?.textContent?.includes('1,000,000'))!;
const leftToBillTile = () =>
  within(screen.getByRole('region', { name: 'Report figures' })).getByTestId('pack-figure-leftToBill');

beforeEach(() => { h.pack = buildManagementPack(facts); });
afterEach(async () => { await act(async () => { await i18next.changeLanguage('en'); }); });

describe('#2203 Left to bill reads one derivation in the report tile, rows and home', () => {
  it('AC-LTB-001: progress ahead of invoicing gives the same Left to bill on the tile, the row and home', () => {
    const pack = h.pack as Pack;
    renderPage();
    // Contract less invoiced (800,000), not contract less recognised (400,000).
    expect(leftToBillTile()).toHaveTextContent(/800/);
    expect(leftToBillTile()).not.toHaveTextContent(/400/);
    expect(within(alphaRow()).getByTestId('pack-cell-leftToBill')).toHaveTextContent('800,000');
    expect(selectLeftToBillTotals(pack, 'IDR')).toEqual([{ currency: 'IDR', amount: 800_000, noValueCount: 0 }]);
    expect(selectLeftToBillByProject(pack, 'IDR')).toEqual([{ id: 'p1', name: 'Alpha', amount: 800_000 }]);
    // Every held contract has a value: no note anywhere.
    expect(screen.queryByText(/with no value/)).not.toBeInTheDocument();
  });

  it('AC-LTB-002: an invoice awaiting reconciliation keeps the tile as an unknown dash, the row explained and home unknown', () => {
    h.pack = buildManagementPack({
      ...facts,
      invoiced: [...facts.invoiced, { project_id: 'p1', currency: 'USD', month: '2026-03-01', net: 10, invoice_count: 1 }],
    });
    const pack = h.pack as Pack;
    renderPage();
    const figures = screen.getByRole('region', { name: 'Report figures' });
    const tile = within(figures).getByTestId('pack-figure-leftToBill');
    expect(tile).toHaveTextContent('—');
    expect(tile).toHaveTextContent('Unknown');
    expect(screen.getByTestId('figures-hidden')).toHaveTextContent('1 figure unknown: Left to bill.');
    expect(within(alphaRow()).getByTestId('pack-cell-leftToBill')).toHaveTextContent(/^—/);
    expect(selectLeftToBillTotals(pack, 'IDR')).toEqual([{ currency: 'IDR', amount: null, noValueCount: 0 }]);
    expect(selectLeftToBillByProject(pack, 'IDR')).toEqual([]);
  });

  it('AC-LTB-004: an archived project billed in the window shows no Left to bill and adds nothing on the tile, row total or home', () => {
    h.pack = buildManagementPack({
      ...facts,
      projects: [...facts.projects, {
        id: 'p9', name: 'Archived', pmo_project_number: null, code: null, status: 'Ongoing Project', currency: 'IDR',
        contract_net: 3_000_000, start_date: null, end_date: null, project_manager_id: null, client_name: null, on_hand: false,
      }],
      invoiced: [...facts.invoiced, { project_id: 'p9', currency: 'IDR', month: '2026-03-01', net: 1_000_000, invoice_count: 1 }],
    });
    const pack = h.pack as Pack;
    renderPage();
    expect(leftToBillTile()).toHaveTextContent(/800/);
    const archivedRow = screen.getAllByRole('row').find((r) => within(r).queryByTestId('pack-cell-contract')?.textContent?.includes('3,000,000'))!;
    const cell = within(archivedRow).getByTestId('pack-cell-leftToBill');
    expect(cell).toHaveTextContent(/^—$/);
    expect(cell.querySelector('[title]')).toBeNull();
    expect(within(alphaRow()).getByTestId('pack-cell-leftToBill')).toHaveTextContent('800,000');
    expect(selectLeftToBillTotals(pack, 'IDR')).toEqual([{ currency: 'IDR', amount: 800_000, noValueCount: 0 }]);
    expect(selectLeftToBillByProject(pack, 'IDR')).toEqual([{ id: 'p1', name: 'Alpha', amount: 800_000 }]);
    // Nothing awaits reconciliation, so the page has no hidden-figures line: no "Left to bill excludes
    // unreconciled foreign-currency invoices" reason and no Review invoices link.
    expect(screen.queryByTestId('figures-hidden')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Review invoices' })).not.toBeInTheDocument();
  });

  // Ruling: a held contract with no value is counted and said beside the total, which stays a number.
  const withNoValue = (): ManagementPackFacts => ({
    ...facts,
    projects: [...facts.projects, {
      id: 'p6', name: 'Zeta', pmo_project_number: null, code: null, status: 'Won, Pending KoM', currency: 'IDR',
      contract_net: 0, start_date: null, end_date: null, project_manager_id: null, client_name: null, on_hand: true,
    }],
    invoiced: [...facts.invoiced, { project_id: 'p6', currency: 'IDR', month: '2026-03-01', net: 50_000, invoice_count: 1 }],
  });
  const totalRow = () => screen.getAllByRole('row').find((r) => r.textContent?.includes('Total · IDR'))!;

  it('AC-LTB-005: a held contract with no value is said beside the tile and the row total, which stay 800,000', () => {
    h.pack = buildManagementPack(withNoValue());
    renderPage();
    const note = '1 contract with no value, not in the total';
    expect(leftToBillTile()).toHaveTextContent(/800/);
    expect(leftToBillTile()).toHaveTextContent(note);
    expect(totalRow()).toHaveTextContent('800,000');
    expect(totalRow()).toHaveTextContent(note);
    // The no-value row is a plain dash, not the reconciliation reason, and raises no hidden-figure line.
    const zeta = screen.getAllByRole('row').find((r) => r.textContent?.includes('Zeta'))!;
    expect(within(zeta).getByTestId('pack-cell-leftToBill')).toHaveTextContent(/^—$/);
    expect(screen.queryByTestId('figures-hidden')).not.toBeInTheDocument();
  });

  it('AC-LTB-005: the note is plural-correct', () => {
    const two = withNoValue();
    h.pack = buildManagementPack({ ...two, projects: [...two.projects, { ...two.projects[1], id: 'p7', name: 'Eta' }] });
    renderPage();
    expect(leftToBillTile()).toHaveTextContent('2 contracts with no value, not in the total');
  });

  it('AC-LTB-005: the note reads in Bahasa Indonesia', async () => {
    i18next.addResourceBundle('id', 'financeHub', idFinanceHub, true, true);
    await act(async () => { await i18next.changeLanguage('id'); });
    h.pack = buildManagementPack(withNoValue());
    renderPage();
    expect(screen.getAllByText('1 kontrak tanpa nilai, tidak termasuk total').length).toBeGreaterThanOrEqual(2);
  });
});

describe('figure states on Reports: names, basis captions and real zeros', () => {
  const tileOf = (key: string) => within(screen.getByRole('region', { name: 'Report figures' })).getByTestId(`pack-figure-${key}`);
  const progress = (pct: number): ManagementPackFacts['progress'] => [{ project_id: 'p1', month: '2026-03-01', pct_complete: pct, entered_at: '2026-03-31T10:00:00Z', entered_by_name: 'Fin' }];

  it('earned ahead of billing keeps the name "Done, not yet billed" with a basis caption', () => {
    renderPage();
    expect(tileOf('earnedNotInvoiced')).toHaveTextContent('Done, not yet billed');
    expect(tileOf('earnedNotInvoiced')).toHaveTextContent('Recognised less invoiced');
    expect(tileOf('earnedToDate')).toHaveTextContent('Recognised revenue');
    expect(tileOf('earnedToDate')).not.toHaveTextContent('Earned to date');
    expect(tileOf('earnedToDate')).toHaveTextContent(/By progress, /);
  });

  it('billing ahead of earned revenue is named "Billed ahead" and shows the positive amount', () => {
    h.pack = buildManagementPack({ ...facts, progress: progress(10) });
    renderPage();
    const tile = tileOf('earnedNotInvoiced');
    expect(tile).toHaveTextContent('Billed ahead');
    expect(tile).not.toHaveTextContent('Done, not yet billed');
    expect(tile).toHaveTextContent('Invoiced exceeds recognised revenue');
    expect(tile).toHaveTextContent(/100,000/);
    expect(tile.textContent).not.toMatch(/[-−]\s?(Rp|IDR)?\s?100/);
  });

  it('a recorded 0% progress is a real zero: Recognised revenue reads 0 with its progress basis, never a dash', () => {
    h.pack = buildManagementPack({ ...facts, progress: progress(0) });
    renderPage();
    const tile = tileOf('earnedToDate');
    expect(tile).toHaveTextContent(/IDR 0/);
    expect(tile).not.toHaveTextContent('—');
    expect(tile).toHaveTextContent('Recorded progress 0%');
  });

  it('every tile carries a caption and the opening figure that is zero says why', () => {
    renderPage();
    for (const key of ['earnedNotInvoiced', 'earnedToDate', 'billedWorkInPeriod', 'invoicedToDate', 'openingBilledWork', 'leftToBill']) {
      expect(tileOf(key).querySelector('[data-kpi-footer]')?.textContent?.trim()).toBeTruthy();
    }
    expect(tileOf('openingBilledWork')).toHaveTextContent(/No invoices before /);
  });

  it('names the tile in Indonesian', async () => {
    await act(async () => { await i18next.changeLanguage('id'); });
    h.pack = buildManagementPack({ ...facts, progress: progress(10) });
    renderPage();
    const idTile = (key: string) => within(screen.getByRole('region', { name: 'Angka laporan' })).getByTestId(`pack-figure-${key}`);
    expect(idTile('earnedNotInvoiced')).toHaveTextContent('Ditagih di muka');
    expect(idTile('earnedToDate')).toHaveTextContent('Pendapatan diakui');
  });

  it('every real zero says why in its own caption', () => {
    h.pack = buildManagementPack({ ...facts, invoiced: [], progress: progress(0) });
    renderPage();
    expect(tileOf('earnedNotInvoiced')).toHaveTextContent('Recognised equals invoiced');
    expect(tileOf('earnedToDate')).toHaveTextContent('Recorded progress 0%');
    expect(tileOf('billedWorkInPeriod')).toHaveTextContent('No invoices in period');
    expect(tileOf('invoicedToDate')).toHaveTextContent('No invoices yet');
    expect(tileOf('openingBilledWork')).toHaveTextContent('No invoices before ');
  });

  it('the zero captions are in Indonesian and stay within 6 words', async () => {
    await act(async () => { await i18next.changeLanguage('id'); });
    h.pack = buildManagementPack({ ...facts, invoiced: [], progress: progress(0) });
    renderPage();
    const region = within(screen.getByRole('region', { name: 'Angka laporan' }));
    for (const [key, text] of [['earnedNotInvoiced', 'Diakui sama dengan ditagih'], ['earnedToDate', 'Progres tercatat 0%'], ['billedWorkInPeriod', 'Tidak ada invoice dalam periode'], ['invoicedToDate', 'Belum ada invoice']] as const) {
      expect(region.getByTestId(`pack-figure-${key}`)).toHaveTextContent(text);
      expect(text.split(/\s+/).length).toBeLessThanOrEqual(6);
    }
  });

  it('"Contract fully invoiced" shows only for a held contract with a value that is fully invoiced', () => {
    h.pack = buildManagementPack({ ...facts, invoiced: [{ project_id: 'p1', currency: 'IDR', month: '2026-03-01', net: 1_000_000, invoice_count: 1 }] });
    renderPage();
    expect(tileOf('leftToBill')).toHaveTextContent('Contract fully invoiced');
    cleanup();
    // A zero with no held contract value does not claim it.
    h.pack = buildManagementPack({
      ...facts,
      projects: [{ ...facts.projects[0]!, on_hand: false }],
    });
    renderPage();
    expect(tileOf('leftToBill')).not.toHaveTextContent('Contract fully invoiced');
    expect(tileOf('leftToBill')).toHaveTextContent('Contract less invoiced');
  });

  it('a shown tile with an invoice that has no amount is a caveat on the page line, not a hidden figure', () => {
    h.pack = buildManagementPack({
      ...facts,
      unpriced: [{ currency: 'EUR', month: '2026-03-01', invoice_count: 1 }],
    } as ManagementPackFacts);
    renderPage();
    expect(tileOf('billedWorkInPeriod')).not.toHaveTextContent('—');
    const line = screen.getByTestId('figures-hidden');
    expect(line).toHaveTextContent('Invoiced in period');
    expect(line).toHaveTextContent('an invoice with no amount yet is not included');
    expect(line.textContent).not.toMatch(/hidden|disembunyikan/i);
    expect(within(line).getByRole('link', { name: 'Review invoices' })).toHaveAttribute('href', '/finance/receivables');
  });

  it('undated invoices read as a caveat without a count of hidden figures', () => {
    h.pack = buildManagementPack({ ...facts, undated_invoice_count: 2 });
    renderPage();
    const line = screen.getByTestId('figures-hidden');
    expect(line).toHaveTextContent('2 undated invoices are not included');
    expect(line.textContent).not.toMatch(/hidden/i);
  });
});

