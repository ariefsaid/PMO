/** AC-OPP-081 (FR-OPP-093): taxes and journals come from the mirrored Odoo directories; disabled with a reason when empty or stale. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render as renderUi, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';

const NOW = new Date('2026-11-03T12:00:00Z');
const h = vi.hoisted(() => ({
  records: { data: undefined as { rows: unknown[]; total: number } | undefined, isError: false, refetch: vi.fn() },
  saved: { data: undefined as { rows: unknown[]; total: number } | undefined, isError: false, refetch: vi.fn() },
  summary: { data: undefined as { asOf: string | null } | undefined, isError: false, refetch: vi.fn() },
  seen: [] as Array<Record<string, unknown>>,
  list: vi.fn(),
}));
vi.mock('@/src/hooks/useOdoo', () => ({
  useMasterRecords: (input: Record<string, unknown>) => { h.seen.push(input); return input.externalIds ? h.saved : h.records; },
  useMasterSummary: () => h.summary,
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { odoo: { listMasterRecords: (...a: unknown[]) => h.list(...a) } } }));
vi.mock('@/src/lib/relativeTime', async (orig) => ({ ...(await orig<typeof import('@/src/lib/relativeTime')>()), formatRelativeTime: () => '3 days ago' }));

import { OdooAccountSelect, OdooJournalSelect, OdooTaxPicker } from './OdooDirectoryPickers';

const render = (ui: ReactElement) => renderUi(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const tax = (id: string, name: string) => ({ external_id: id, name, code: null, attrs: {} });
const journal = (id: string, name: string, type: string) => ({ external_id: id, name, code: null, attrs: { type } });
const FRESH = '2026-11-03T11:00:00Z';

beforeEach(() => { vi.clearAllMocks(); h.seen.length = 0; h.records = { data: undefined, isError: false, refetch: vi.fn() }; h.saved = { data: undefined, isError: false, refetch: vi.fn() }; h.summary = { data: undefined, isError: false, refetch: vi.fn() }; h.list.mockResolvedValue({ rows: [], total: 0 }); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('AC-OPP-081 OdooTaxPicker', () => {
  it('asks the purchase taxes of the directory and lists them as checkboxes in one named group', () => {
    h.records = { ...h.records, data: { rows: [tax('7', 'PPN 11%'), tax('12', 'PPh 23')], total: 2 } }; h.summary = { ...h.summary, data: { asOf: FRESH } };
    render(<OdooTaxPicker value={[]} onChange={vi.fn()} />);
    expect(h.seen[0]).toMatchObject({ kind: 'tax', purpose: 'purchase' });
    const group = screen.getByRole('group', { name: 'Taxes' });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'PPN 11%' })).not.toBeChecked();
  });

  it('says what leaving every tax unticked does', () => {
    h.records = { ...h.records, data: { rows: [tax('7', 'PPN 11%')], total: 1 } }; h.summary = { ...h.summary, data: { asOf: FRESH } };
    render(<OdooTaxPicker value={[]} onChange={vi.fn()} />);
    expect(screen.getByText("Leave all unticked to use your organisation's default taxes.")).toBeInTheDocument();
  });

  it('picking and unpicking reports the chosen ids in order', async () => {
    h.records = { ...h.records, data: { rows: [tax('7', 'PPN 11%'), tax('12', 'PPh 23')], total: 2 } }; h.summary = { ...h.summary, data: { asOf: FRESH } };
    const onChange = vi.fn();
    const { rerender } = render(<OdooTaxPicker value={[]} onChange={onChange} />);
    await userEvent.click(screen.getByText('PPh 23'));
    expect(onChange).toHaveBeenLastCalledWith(['12']);
    rerender(<OdooTaxPicker value={['12']} onChange={onChange} />);
    expect(screen.getByRole('checkbox', { name: 'PPh 23' })).toBeChecked();
    await userEvent.click(screen.getByText('PPN 11%'));
    expect(onChange).toHaveBeenLastCalledWith(['12', '7']);
    await userEvent.click(screen.getByText('PPh 23'));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('an empty directory disables the group and says why', () => {
    h.records = { ...h.records, data: { rows: [], total: 0 } }; h.summary = { ...h.summary, data: { asOf: null } };
    render(<OdooTaxPicker value={[]} onChange={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'Taxes' })).toBeDisabled();
    expect(screen.getByText('No taxes have been read from Odoo yet.')).toBeInTheDocument();
  });

  it('a directory last read over a day ago is disabled with its age', () => {
    h.records = { ...h.records, data: { rows: [tax('7', 'PPN 11%')], total: 1 } }; h.summary = { ...h.summary, data: { asOf: '2026-10-31T11:00:00Z' } };
    render(<OdooTaxPicker value={[]} onChange={vi.fn()} />);
    expect(screen.getByRole('checkbox', { name: 'PPN 11%' })).toBeDisabled();
    expect(screen.getByText('The tax list was last read 3 days ago; refresh the Odoo connection first.')).toBeInTheDocument();
  });

  it('has no axe violations, enabled or disabled', async () => {
    h.records = { ...h.records, data: { rows: [tax('7', 'PPN 11%')], total: 1 } }; h.summary = { ...h.summary, data: { asOf: FRESH } };
    const { container, rerender } = render(<OdooTaxPicker value={['7']} onChange={vi.fn()} />);
    expect((await axe(container)).violations).toEqual([]);
    h.records = { ...h.records, data: { rows: [], total: 0 } };
    rerender(<OdooTaxPicker value={[]} onChange={vi.fn()} />);
    expect((await axe(container)).violations).toEqual([]);
  });
});


describe('OdooTaxPicker read failure', () => {
  it('a failed read says it could not be read and offers Try again; it never claims there are no taxes', async () => {
    h.records = { ...h.records, data: undefined, isError: true }; h.summary = { ...h.summary, data: { asOf: FRESH } };
    render(<OdooTaxPicker value={[]} onChange={vi.fn()} />);
    expect(screen.queryByText('No taxes have been read from Odoo yet.')).not.toBeInTheDocument();
    expect(screen.getByText('The list could not be read. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Taxes' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(h.records.refetch).toHaveBeenCalled();
  });
});

const page = (rows: unknown[], total = rows.length) => ({ rows, total });
const bank = (id: string, name: string, code = '') => ({ external_id: id, name, code, attrs: { type: 'bank' } });
const ready = (rows: unknown[], total = rows.length) => { h.records = { ...h.records, data: page(rows, total) }; h.summary = { ...h.summary, data: { asOf: FRESH } }; };

describe('AC-OPP-081 OdooJournalSelect', () => {
  it('AC-OCI-091 takes the caller\'s label, so a receipt reads "Received into" and a bill payment reads "Pay from"', () => {
    const { rerender } = render(<QueryClientProvider client={new QueryClient()}><OdooJournalSelect value="" onChange={vi.fn()} /></QueryClientProvider>);
    expect(screen.getByRole('combobox', { name: 'Pay from' })).toBeInTheDocument();
    rerender(<QueryClientProvider client={new QueryClient()}><OdooJournalSelect value="" onChange={vi.fn()} label="Received into" /></QueryClientProvider>);
    expect(screen.getByRole('combobox', { name: 'Received into' })).toBeInTheDocument();
  });

  it('asks the server for bank and cash journals only, page by page, and reports the choice', async () => {
    ready([bank('9', 'Bank BCA')]);
    h.list.mockResolvedValue(page([bank('9', 'Bank BCA', 'BNK1'), { external_id: '4', name: 'Petty cash', code: 'CSH1', attrs: { type: 'cash' } }]));
    const onChange = vi.fn();
    render(<OdooJournalSelect value="" onChange={onChange} />);
    expect(h.seen[0]).toMatchObject({ kind: 'journal', journalTypes: ['bank', 'cash'] });
    await userEvent.click(screen.getByRole('combobox', { name: 'Pay from' }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Bank BCABNK1', 'Petty cashCSH1']);
    expect(h.list).toHaveBeenCalledWith(expect.objectContaining({ kind: 'journal', journalTypes: ['bank', 'cash'], page: 1, pageSize: 25 }));
    await userEvent.click(screen.getByRole('option', { name: /Bank BCA/ }));
    expect(onChange).toHaveBeenCalledWith('9');
  });

  it('a bank journal beyond the first page is found by searching, which the server filters before the page window', async () => {
    ready([bank('1', 'Bank A')], 60);
    h.list.mockImplementation(async (input: { search?: string }) => (input.search === 'zulu' ? page([bank('77', 'Bank Zulu')]) : page([bank('1', 'Bank A')], 60)));
    const onChange = vi.fn();
    render(<OdooJournalSelect value="" onChange={onChange} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Pay from' }));
    await screen.findByRole('option', { name: /Bank A/ });
    await userEvent.type(screen.getByRole('combobox', { name: /^search /i }), 'zulu');
    await userEvent.click(await screen.findByRole('option', { name: /Bank Zulu/ }));
    expect(h.list).toHaveBeenCalledWith(expect.objectContaining({ search: 'zulu', journalTypes: ['bank', 'cash'] }));
    expect(onChange).toHaveBeenCalledWith('77');
  });

  it('a general journal that reaches the list is never offered for a payment', async () => {
    ready([bank('9', 'Bank BCA')]);
    h.list.mockResolvedValue(page([bank('9', 'Bank BCA'), { external_id: '3', name: 'Miscellaneous', code: 'MISC', attrs: { type: 'general' } }]));
    render(<OdooJournalSelect value="" onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Pay from' }));
    await screen.findByRole('option', { name: /Bank BCA/ });
    expect(screen.queryByRole('option', { name: /Miscellaneous/ })).not.toBeInTheDocument();
  });

  it('a saved journal outside the page keeps its name (even inactive) without becoming a choice', async () => {
    ready([bank('1', 'Bank A')]);
    h.saved = { ...h.saved, data: page([{ ...bank('99', 'Old Bank'), active: false }]) };
    h.list.mockResolvedValue(page([bank('1', 'Bank A')]));
    render(<OdooJournalSelect value="99" onChange={vi.fn()} />);
    expect(h.seen).toContainEqual(expect.objectContaining({ kind: 'journal', externalIds: ['99'], includeInactive: true }));
    expect(screen.getByRole('combobox', { name: 'Pay from' })).toHaveTextContent('Old Bank');
    await userEvent.click(screen.getByRole('combobox', { name: 'Pay from' }));
    expect(await screen.findByRole('option', { name: /Bank A/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Old Bank/ })).not.toBeInTheDocument();
  });

  it('a saved journal the directory cannot name reads as saved, not as the default', () => {
    ready([bank('1', 'Bank A')]);
    render(<OdooJournalSelect value="99" onChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: 'Pay from' })).toHaveTextContent('Saved journal 99');
  });

  it('with no payment journal read it is disabled and says why', () => {
    ready([], 0);
    render(<OdooJournalSelect value="" onChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: 'Pay from' })).toBeDisabled();
    expect(screen.getByText('No payment journals have been read from Odoo yet.')).toBeInTheDocument();
  });

  it('a stale journal list is disabled with its age and is not searched', () => {
    h.records = { ...h.records, data: page([bank('9', 'Bank BCA')]) }; h.summary = { ...h.summary, data: { asOf: '2026-10-30T00:00:00Z' } };
    render(<OdooJournalSelect value="" onChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: 'Pay from' })).toBeDisabled();
    expect(screen.getByText('The journal list was last read 3 days ago; refresh the Odoo connection first.')).toBeInTheDocument();
    expect(h.list).not.toHaveBeenCalled();
  });

  it('a failed read is "could not be read" with Try again, never "none read yet"', async () => {
    h.records = { ...h.records, data: undefined, isError: true }; h.summary = { ...h.summary, data: { asOf: FRESH } };
    render(<OdooJournalSelect value="" onChange={vi.fn()} />);
    expect(screen.queryByText('No payment journals have been read from Odoo yet.')).not.toBeInTheDocument();
    expect(screen.getByText('The list could not be read. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Pay from' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(h.records.refetch).toHaveBeenCalled();
  });

  it('a failed search page shows the picker error with Retry and keeps the choice', async () => {
    ready([bank('9', 'Bank BCA')]);
    h.list.mockRejectedValueOnce(new Error('boom')).mockResolvedValue(page([bank('9', 'Bank BCA')]));
    render(<OdooJournalSelect value="" onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Pay from' }));
    await userEvent.click(await screen.findByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('option', { name: /Bank BCA/ })).toBeInTheDocument();
  });
});

describe('AC-OCI-091 OdooAccountSelect', () => {
  const acct = (id: string, code: string, name: string) => ({ external_id: id, name, code, attrs: {} });
  it('searches the account directory by name or code on the server and reports the choice', async () => {
    ready([acct('88', '1350', 'Tax prepayments')]);
    h.list.mockImplementation(async (input: { search?: string }) => page(input.search === 'prepay' ? [acct('88', '1350', 'Tax prepayments')] : [acct('1', '1000', 'Cash')], 700));
    const onChange = vi.fn();
    render(<OdooAccountSelect id="tax-prepaid" label="Tax-prepaid account" value="" onChange={onChange} />);
    expect(h.seen[0]).toMatchObject({ kind: 'account' });
    await userEvent.click(screen.getByRole('combobox', { name: 'Tax-prepaid account' }));
    await screen.findByRole('option', { name: /1000 · Cash/ });
    await userEvent.type(screen.getByRole('combobox', { name: /^search /i }), 'prepay');
    await userEvent.click(await screen.findByRole('option', { name: /1350 · Tax prepayments/ }));
    expect(h.list).toHaveBeenCalledWith(expect.objectContaining({ kind: 'account', search: 'prepay' }));
    expect(onChange).toHaveBeenCalledWith('88');
  });

  it('is disabled with a clear reason when the account directory is empty or stale', () => {
    ready([], 0);
    const { rerender } = render(<OdooAccountSelect id="tax-prepaid" label="Tax-prepaid account" value="" onChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: 'Tax-prepaid account' })).toBeDisabled();
    expect(screen.getByText('No accounts have been read from Odoo yet.')).toBeInTheDocument();
    h.records = { ...h.records, data: page([acct('88', '1350', 'Tax prepayments')]) }; h.summary = { ...h.summary, data: { asOf: '2026-10-30T00:00:00Z' } };
    rerender(<QueryClientProvider client={new QueryClient()}><OdooAccountSelect id="tax-prepaid" label="Tax-prepaid account" value="" onChange={vi.fn()} /></QueryClientProvider>);
    expect(screen.getByRole('combobox', { name: 'Tax-prepaid account' })).toBeDisabled();
    expect(screen.getByText('The account list was last read 3 days ago; refresh the Odoo connection first.')).toBeInTheDocument();
  });

  it('a failed read is "could not be read" with Try again, not "none read yet"', () => {
    h.records = { ...h.records, data: undefined, isError: true }; h.summary = { ...h.summary, data: { asOf: FRESH } };
    render(<OdooAccountSelect id="a" label="Tax-prepaid account" value="" onChange={vi.fn()} />);
    expect(screen.queryByText('No accounts have been read from Odoo yet.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('a saved account outside the list keeps its name; an unnamed one reads as saved, not as not set', () => {
    ready([acct('88', '1350', 'Tax prepayments')]);
    h.saved = { ...h.saved, data: page([acct('210', '2100', 'Advance Liability')]) };
    const { rerender } = render(<OdooAccountSelect id="a" label="Customer-advance account" value="210" onChange={vi.fn()} />);
    expect(h.seen).toContainEqual(expect.objectContaining({ kind: 'account', externalIds: ['210'], includeInactive: true }));
    expect(screen.getByRole('combobox', { name: 'Customer-advance account' })).toHaveTextContent('2100 · Advance Liability');
    h.saved = { ...h.saved, data: page([]) };
    rerender(<QueryClientProvider client={new QueryClient()}><OdooAccountSelect id="a" label="Customer-advance account" value="210" onChange={vi.fn()} /></QueryClientProvider>);
    expect(screen.getByRole('combobox', { name: 'Customer-advance account' })).toHaveTextContent('Saved account 210');
  });

  it('can hide its visible label (the setup row already names it) and keeps the accessible name', () => {
    ready([], 0);
    render(<OdooAccountSelect id="a" label="Tax-prepaid account" hideLabel value="" onChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: 'Tax-prepaid account' })).toBeInTheDocument();
  });
});
