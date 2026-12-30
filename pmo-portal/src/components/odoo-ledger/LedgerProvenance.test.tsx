import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n } from '@/test/financeI18nTestInstance';
import { LedgerProvenance, type LedgerProvenanceProps } from './LedgerProvenance';

const asOf = new Date(Date.now() - 5 * 60_000).toISOString();
const matches = { status: 'matches' as const, checkedAt: asOf, reason: null, accountsChecked: 4, stale: false, accounts: [] };
const mount = (props: Partial<LedgerProvenanceProps> = {}) => render(
  <FinanceI18nTestProvider><LedgerProvenance state="fresh" asOf={asOf} {...props} /></FinanceI18nTestProvider>,
);
afterEach(async () => { cleanup(); await financeTestI18n.changeLanguage('en'); });

describe('LedgerProvenance (AC-ODA-017/018): freshness', () => {
  it.each([
    ['fresh', 'Up to date'],
    ['stale', 'Not updated for over 30 minutes'],
    ['catching-up', 'Still reading Odoo history'],
    ['unavailable', 'Odoo not reachable, showing the last data'],
  ] as const)('%s says so in words', (state, text) => {
    mount({ state });
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('shows the as-of time, or says nothing was read yet', () => {
    mount();
    expect(screen.getByText(/Odoo ledger as of/)).toBeInTheDocument();
    cleanup();
    mount({ asOf: null, state: 'catching-up' });
    expect(screen.getByText('Nothing read from the Odoo ledger yet')).toBeInTheDocument();
  });
});

describe('LedgerProvenance: reconciliation', () => {
  it('shows nothing about reconciliation to a role that does not see it', () => {
    mount({ check: undefined });
    expect(screen.queryByText(/Odoo$/)).not.toBeInTheDocument();
    expect(screen.queryByText('Not checked against Odoo')).not.toBeInTheDocument();
  });

  it('matches', () => {
    mount({ check: matches });
    expect(screen.getByText('Matches Odoo')).toBeInTheDocument();
  });

  it('differs: names every account with both figures', () => {
    mount({ check: { ...matches, status: 'differs', accounts: [{ account: '5100', pmo: { debit: '100.00', credit: '0.00' }, odoo: { debit: '120.00', credit: '0.00' } }] } });
    expect(screen.getByText('Differs from Odoo')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Accounts that differ from Odoo' });
    expect(within(list).getByText(/Account 5100: PMO 100\.00, Odoo 120\.00/)).toBeInTheDocument();
  });

  it('not checked, and never checked, are both "not checked", never "matches"', () => {
    mount({ check: { ...matches, status: 'not-checked', reason: 'timeout' } });
    expect(screen.getByText('Not checked against Odoo')).toBeInTheDocument();
    expect(screen.queryByText('Matches Odoo')).not.toBeInTheDocument();
    cleanup();
    mount({ check: null });
    expect(screen.getByText('Not checked against Odoo')).toBeInTheDocument();
  });

  it('a check that covered an older position is out of date, not a match', () => {
    mount({ check: { ...matches, stale: true } });
    expect(screen.getByText('Check is out of date')).toBeInTheDocument();
    expect(screen.queryByText('Matches Odoo')).not.toBeInTheDocument();
  });
});

describe('LedgerProvenance: issued-material costs that wait for an account (#1507)', () => {
  it('says how many wait, and claims neither "Up to date" nor "Matches Odoo"', () => {
    mount({ check: matches, stockCostsHeld: 3 });
    expect(screen.getByText('3 issued-material costs wait for an expense account')).toBeInTheDocument();
    expect(screen.queryByText('Up to date')).not.toBeInTheDocument();
    expect(screen.queryByText('Matches Odoo')).not.toBeInTheDocument();
  });

  it('keeps the other states: a stale or unreachable ledger, and a difference, are still said', () => {
    mount({ state: 'stale', check: { ...matches, status: 'differs' }, stockCostsHeld: 1 });
    expect(screen.getByText('1 issued-material cost waits for an expense account')).toBeInTheDocument();
    expect(screen.getByText('Not updated for over 30 minutes')).toBeInTheDocument();
    expect(screen.getByText('Differs from Odoo')).toBeInTheDocument();
  });

  it('says nothing when none wait', () => {
    mount({ check: matches, stockCostsHeld: 0 });
    expect(screen.queryByText(/issued-material/)).not.toBeInTheDocument();
    expect(screen.getByText('Up to date')).toBeInTheDocument();
  });
});

describe('LedgerProvenance: what is left out (FR-ODA-031)', () => {
  it('lists each reason with its count and amount, separately, and names the unmapped accounts', () => {
    mount({
      unmapped: { count: 2, debit: '1500.00', credit: '0.00', accounts: ['6100', '6200'] },
      unattributed: { count: 3, debit: '20.00', credit: '5.00' },
      unlinked: { count: 1, debit: '7.00', credit: '0.00' },
    });
    const list = screen.getByRole('list', { name: 'Amounts not counted in a category or project' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(list).getByText(/Accounts without a budget category \(6100, 6200\): debits 1,500\.00, credits 0\.00 \(2 lines\)/)).toBeInTheDocument();
    expect(within(list).getByText(/Belong to no project: debits 20\.00, credits 5\.00 \(3 lines\)/)).toBeInTheDocument();
    expect(within(list).getByText(/In cost accounts no project is linked to: debits 7\.00, credits 0\.00 \(1 line\)/)).toBeInTheDocument();
  });

  it('names the cost accounts no project is linked to (#1507)', () => {
    mount({ unlinked: { count: 2, debit: '7.00', credit: '0.00', accounts: ['Head office', '998'] } });
    expect(screen.getByText(/In cost accounts no project is linked to \(Head office, 998\): debits 7\.00, credits 0\.00 \(2 lines\)/)).toBeInTheDocument();
  });

  it('never blends income credits into one signed figure', () => {
    mount({ unmapped: { count: 2, debit: '4500000.00', credit: '300000000.00', accounts: ['4100', '5900'] } });
    expect(screen.getByText(/debits 4,500,000\.00, credits 300,000,000\.00/)).toBeInTheDocument();
    expect(screen.queryByText(/−295,500,000/)).not.toBeInTheDocument();
  });

  it('says which currency the amounts are in', () => {
    mount({ currency: 'IDR', unattributed: { count: 1, debit: '1.00', credit: '0.00' } });
    expect(screen.getByText('Amounts in IDR')).toBeInTheDocument();
  });

  it('prints nothing for a reason with no lines', () => {
    mount({ unmapped: { count: 0, debit: '0.00', credit: '0.00', accounts: [] }, unattributed: null, unlinked: null });
    expect(screen.queryByRole('list', { name: 'Amounts not counted in a category or project' })).not.toBeInTheDocument();
  });
});

describe('LedgerProvenance: copy (FR-ODA-024)', () => {
  it.each(['en', 'id'])('uses no internal jargon in %s', async (lng) => {
    await financeTestI18n.changeLanguage(lng);
    const { container } = mount({
      state: 'stale',
      check: { ...matches, status: 'differs', accounts: [{ account: '5100', pmo: { debit: '1.00', credit: '0.00' }, odoo: { debit: '2.00', credit: '0.00' } }] },
      unmapped: { count: 1, debit: '1.00', credit: '0.00', accounts: ['6100'] }, unattributed: { count: 1, debit: '1.00', credit: '0.00' }, unlinked: { count: 1, debit: '1.00', credit: '0.00', accounts: ['Head office'] }, stockCostsHeld: 2,
    });
    expect(container.textContent).not.toMatch(/mirror|analytic|\bGL\b|distribution|\bkey\b/i);
  });

  it('speaks Indonesian when asked', async () => {
    await financeTestI18n.changeLanguage('id');
    mount({ state: 'catching-up', check: matches });
    expect(screen.getByText('Masih membaca riwayat Odoo')).toBeInTheDocument();
    expect(screen.getByText('Cocok dengan Odoo')).toBeInTheDocument();
  });
});

describe('LedgerProvenance: a long list of accounts without a category', () => {
  const group = (accounts: number) => ({ count: 40, debit: '10.00', credit: '0.00', accounts: Array.from({ length: accounts }, (_, index) => String(6000 + index)) });
  it('says that only the first 20 accounts are named, and says nothing below that', () => {
    mount({ unmapped: group(19) });
    expect(screen.queryByText(/first 20/)).not.toBeInTheDocument();
    cleanup();
    mount({ unmapped: group(20) });
    expect(screen.getByText(/\(first 20: 6000, .*6019\)/)).toBeInTheDocument();
  });
});
