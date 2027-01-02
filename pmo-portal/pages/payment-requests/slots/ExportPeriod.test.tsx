import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ role: 'Finance', on: true, rpc: vi.fn(), file: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-20' }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: h.on }) }));
vi.mock('@/src/lib/download', () => ({ triggerBlobDownload: h.file }));
vi.mock('@/src/components/blocks/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never) => can(action, entity, { realRole: h.role } as never) };
});
import { MobileToolbarDisclosure } from '@/src/components/blocks/MobileToolbarDisclosure';
import { ExportPeriod } from './ExportPeriod';

const row = (over: object) => ({
  route: 'request', entity: 'request', id: crypto.randomUUID(), number: 'PP-1', date: '2026-11-03', project_name: 'Project One', supplier_name: 'Supplier One', procurement_code: 'PRC-1', request_number: 'PP-1',
  invoice_number: 'INV-1', description: 'Crane', amount: 1000, tax_amount: 110, withheld_amount: 20, currency: 'IDR', status: 'approved', requester_name: null, recorded_by_name: null, payment_channel_name: null,
  accounting_reference: 'ACC-1', supplier_tax_number: '01.234', budget_category: 'Materials', file_names: ['a.pdf', 'b.pdf'], ...over,
});
const cursor = { date: '2026-11-03', entity: 'bill', id: 'x' };
const Address = () => { const at = useLocation(); return <output>{at.pathname}{at.hash}</output>; };
function setup() {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ExportPeriod /><Address /></QueryClientProvider></MemoryRouter>);
  return userEvent.setup();
}
const openExport = async () => {
  const user = setup();
  await user.click(screen.getByRole('button', { name: 'Export a period' }));
  return { user, dialog: screen.getByRole('dialog', { name: 'Export a period' }) };
};
const figure = (dialog: HTMLElement, label: string) => within(dialog).getByText(label).nextElementSibling?.textContent;
async function savedSheet() {
  const ExcelJS = (await import('exceljs')).default;
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await (h.file.mock.calls[0][0] as Blob).arrayBuffer());
  return book.worksheets[0].getSheetValues().slice(1).map((cells) => (cells as unknown[]).slice(1));
}

beforeEach(() => { h.role = 'Finance'; h.on = true; h.rpc.mockReset(); h.file.mockReset(); });

describe('entry points', () => {
  it.each([
    ['Finance', true, ['Monthly counts']], ['Admin', true, ['Monthly counts', 'Import history']], ['Executive', false, ['Monthly counts']],
  ])('%s: export %s, menu %s', async (role, exports, items) => {
    h.role = role;
    const user = setup();
    expect(screen.queryByRole('button', { name: 'Export a period' }) !== null).toBe(exports);
    await user.click(screen.getByRole('button', { name: 'More payment request actions' }));
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual(items);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it.each([['Engineer', true], ['Project Manager', true], ['Admin', false]])('%s with the setting %s sees nothing', (role, on) => {
    h.role = role; h.on = on;
    setup();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('takes an Admin to the history import in Administration', async () => {
    h.role = 'Admin';
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'More payment request actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Import history' }));
    expect(screen.getByRole('status')).toHaveTextContent('/administration/setup-workflows#payment-history');
  });
});

describe('export of a period', () => {
  it('reads every page, counts the rows by origin and writes them to one file', async () => {
    h.rpc
      .mockResolvedValueOnce({ error: null, data: { next_cursor: cursor, rows: [row({}), row({ entity: 'bill', number: 'VI-1' })] } })
      .mockResolvedValueOnce({ error: null, data: { next_cursor: null, rows: [row({ entity: 'payment', route: 'direct', number: 'TRF-1', request_number: null, supplier_name: '=SUM(A1)', amount: 890.5, tax_amount: null, accounting_reference: null })] } });
    const { user, dialog } = await openExport();
    await waitFor(() => expect(figure(dialog, 'Rows')).toBe('3'));
    expect(h.rpc.mock.calls.map(([name, args]) => [name, args])).toEqual([
      ['payment_export_rows', { p_from: '2026-11-01', p_to: '2026-11-30', p_cursor: undefined }], ['payment_export_rows', { p_from: '2026-11-01', p_to: '2026-11-30', p_cursor: cursor }],
    ]);
    expect([figure(dialog, 'Requests'), figure(dialog, 'Invoices and payments from a request'), figure(dialog, 'Invoices and payments without a request')]).toEqual(['1', '1', '1']);
    await user.click(within(dialog).getByRole('button', { name: 'Export .xlsx' }));
    await waitFor(() => expect(h.file).toHaveBeenCalledTimes(1));
    const [header, request, bill, payment] = await savedSheet();
    expect(header).toEqual(['Number', 'Kind', 'Origin', 'Date', 'Supplier', 'Supplier tax number', 'Invoice number', 'Request number', 'Purchase', 'Description', 'Amount', 'Tax', 'Withheld tax', 'Currency', 'Project', 'Budget category', 'Accounting reference', 'Files']);
    expect([request[5], request[15], request[17]]).toEqual(['01.234', 'Materials', 'a.pdf, b.pdf']);
    expect([request.slice(0, 3), bill.slice(0, 3), payment.slice(0, 3)]).toEqual([['PP-1', 'Request', 'Request'], ['VI-1', 'Invoice', 'Request'], ['TRF-1', 'Payment', 'Direct']]);
    expect([payment[4], payment[10]]).toEqual(["'=SUM(A1)", 890.5]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says that a period is empty, and offers no file', async () => {
    h.rpc.mockResolvedValue({ error: null, data: { next_cursor: null, rows: [] } });
    const { dialog } = await openExport();
    expect(await within(dialog).findByText(/There is no request, invoice or payment in Nov 2026/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Export .xlsx' })).toBeNull();
  });

  it('names the page that failed, and a retry reads only what is left', async () => {
    h.rpc
      .mockResolvedValueOnce({ error: null, data: { next_cursor: cursor, rows: [row({})] } })
      .mockResolvedValueOnce({ data: null, error: { code: 'XX000', message: 'lost' } })
      .mockResolvedValueOnce({ error: null, data: { next_cursor: null, rows: [row({ entity: 'bill' })] } });
    const { user, dialog } = await openExport();
    expect(await within(dialog).findByText(/Page 2 could not be read/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Export .xlsx' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(figure(dialog, 'Rows')).toBe('2'));
    expect(h.rpc.mock.calls[2][1].p_cursor).toEqual(cursor);
  });
});

describe('monthly counts', () => {
  it('stays open when the host keeps the menu in its own "Export & import" panel', async () => {
    h.rpc.mockResolvedValue({ error: null, data: { month: '2026-11-01', from_request: 1, direct: 1, paid_without_document: 0, direct_payments: [] } });
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><MobileToolbarDisclosure label="Export & import"><ExportPeriod /></MobileToolbarDisclosure></QueryClientProvider></MemoryRouter>);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Export & import' }));
    await user.click(await screen.findByRole('button', { name: 'More payment request actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Monthly counts' }));
    expect(await screen.findByRole('table', { name: 'Monthly counts' })).toBeInTheDocument();
  });

  it('shows the last three months, the share and the paid requests without a required document', async () => {
    h.role = 'Executive';
    const counts: Record<string, [number, number, number]> = { '2026-11-01': [33, 8, 0], '2026-10-01': [0, 0, 0], '2026-09-01': [9, 21, 1] };
    h.rpc.mockImplementation((_name: string, { p_month }: { p_month: string }) => {
      const [from_request, direct, paid_without_document] = counts[p_month];
      return Promise.resolve({ error: null, data: { month: p_month, from_request, direct, paid_without_document, direct_payments: [] } });
    });
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'More payment request actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Monthly counts' }));
    const table = await screen.findByRole('table', { name: 'Monthly counts' });
    await waitFor(() => expect(within(table).getAllByRole('row').slice(1).map((line) => [...line.querySelectorAll('th,td')].slice(0, 5).map((cell) => cell.textContent))).toEqual([
      ['Nov 2026', '33', '8', '80%', '0'], ['Oct 2026', '0', '0', '—', '0'], ['Sep 2026', '9', '21', '30%', '1 request'],
    ]));
    expect(h.rpc).toHaveBeenCalledTimes(3);
    expect(within(table).getByText('1 request').closest('[data-tone]')).toHaveAttribute('data-tone', 'warning');
  });
});
