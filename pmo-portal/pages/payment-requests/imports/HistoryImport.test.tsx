import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readCsvGrid } from '@/src/lib/import/readCsvGrid';

const h = vi.hoisted(() => ({ role: 'Admin', on: true, rpc: vi.fn(), invoke: vi.fn(), file: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, functions: { invoke: h.invoke } } }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-12-28' }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: h.on }) }));
vi.mock('@/src/lib/download', () => ({ triggerBlobDownload: h.file }));
vi.mock('@/src/components/blocks/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never) => can(action, entity, { realRole: h.role } as never) };
});
import { settingsGroupForHash } from '@/src/lib/admin/settingsGroups';
import { HistoryImport } from './HistoryImport';

const grid = readCsvGrid(readFileSync(join(process.cwd(), 'src/lib/paymentRequests/__fixtures__/history-sample.csv'), 'utf8'));
const sheet = grid.rows.map((cells) => cells.map((cell) => cell.text).join('\t')).join('\n');
const REASON: Record<number, [string, string]> = { 6: ['refused', 'duplicate_in_file'], 7: ['refused', 'status_unknown'], 8: ['refused', 'project_unknown'], 9: ['refused', 'amount_invalid'], 10: ['left_out', 'already_entered'] };
interface Sent { n: number; source_row_id: string; currency: string }
const stored: Sent[] = [];
const last: { answer: object } = { answer: {} };
const NONE = { batch_id: null, created_at: null, created_by_name: null, rows: [], links: [], totals: [] };
const answers = (rows: Sent[]) => rows.map(({ n }) => ({ n, case: REASON[n]?.[0] ?? 'new', reason: REASON[n]?.[1] ?? null, warning: null }));
const server = (name: string, args: { p_rows: Sent[]; p_batch_id: string }) => {
  if (name === 'payment_request_import_preview') return answers(args.p_rows);
  if (name === 'payment_request_import_save') { stored.push(...args.p_rows); return { batch_id: args.p_batch_id, rows: answers(args.p_rows) }; }
  if (name === 'payment_request_import_result') {
    if (args.p_batch_id === null) return last.answer;
    return {
      batch_id: args.p_batch_id, created_at: '2026-12-28T03:00:00Z', created_by_name: 'Ada Admin', rows: stored.map(({ n, source_row_id }) => ({ n, source_row_id, outcome: REASON[n]?.[0] ?? 'loaded', reason: REASON[n]?.[1] ?? null, request_id: null })).sort((a, b) => a.n - b.n),
      links: [{ request_id: 'r-1', number: 'OLD-0012', url: 'https://archive.example.test/OLD-0012/invoice.pdf', reason: 'host_not_allowed' }],
      totals: [{ project_code: 'PRJ-B', currency: 'IDR', source_amount: 18850000, stored_amount: 17650000 }, { project_code: null, currency: 'IDR', source_amount: 6900000, stored_amount: 6900000 },
        { project_code: 'PRJ-C', currency: 'USD', source_amount: 10.5, stored_amount: 10.5 }],
    };
  }
  return { enabled: true, number_prefix: 'PP-', number_width: 4, next_number: 148 };
};

function setup() {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><HistoryImport /></QueryClientProvider></MemoryRouter>);
  return userEvent.setup();
}
async function toPreview(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Import history' }));
  await user.type(screen.getByRole('textbox', { name: /allowed document hosts/i }), 'files.example.test');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  const dialog = await screen.findByRole('dialog', { name: 'Import request history' });
  await user.click(await within(dialog).findByLabelText(/paste rows/i));
  await user.paste(sheet);
  await user.click(within(dialog).getByRole('button', { name: 'Use pasted rows' }));
  await user.click(await within(dialog).findByRole('button', { name: 'Next' }));
  return within(dialog).findByRole('button', { name: 'Load 7 rows' });
}
beforeEach(() => {
  h.role = 'Admin'; h.on = true; last.answer = NONE; stored.length = 0; h.file.mockReset();
  h.rpc.mockReset().mockImplementation((name: string, args: never) => Promise.resolve({ error: null, data: server(name, args) }));
  h.invoke.mockReset().mockResolvedValue({ error: null, data: { checked: 4, reached: 3, not_reached: 1, remaining: 0 } });
});

describe('history import', () => {
  it.each([['Admin', true, true], ['Finance', true, false], ['Executive', true, false], ['Project Manager', true, false], ['Admin', false, false]])('%s with the setting %s sees the card: %s', async (role, on, seen) => {
    h.role = role; h.on = on;
    setup();
    expect(screen.queryByRole('heading', { name: 'History from the old system' }) !== null).toBe(seen);
    // The link "Import history" and the settings menu open the section that owns this anchor.
    if (seen) expect(settingsGroupForHash('accounting', `#${screen.getByRole('heading', { name: 'History from the old system' }).id}`)).toBe('accounting-payment-requests');
    // The card reads the last import. Nobody else asks for it.
    if (seen) await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    expect(h.rpc.mock.calls).toEqual(seen ? [['payment_request_import_result', { p_batch_id: null }]] : []);
  });

  it('S5-7 shows the last import after the page loads again: date, person, loaded and refused rows', async () => {
    last.answer = { ...NONE, batch_id: 'b-1', created_at: '2026-12-20T03:00:00Z', created_by_name: 'Ada Admin', rows: ['loaded', 'loaded', 'refused', 'left_out'].map((outcome, i) => ({ n: i + 2, source_row_id: `H-${i}`, outcome, reason: null, request_id: null })) };
    setup();
    expect(await screen.findByText('Last import')).toBeInTheDocument();
    expect(screen.getByText(/20 Dec 2026, by Ada Admin/)).toBeInTheDocument();
    expect(screen.getByText('Loaded').parentElement).toHaveTextContent('Loaded2');
    expect(screen.getByText('Refused').parentElement).toHaveTextContent('Refused1');
    // The rows of the file are gone with the page, so there is nothing to download from.
    expect(screen.queryByRole('button', { name: 'Download the refused rows' })).toBeNull();
    expect(h.invoke).not.toHaveBeenCalled();
  });

  it('S5-7 shows no last import before the first one', async () => {
    setup();
    await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    expect(screen.queryByText('Last import')).toBeNull();
  });

  it('takes hosts as names, refuses an address and removes one again', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Import history' }));
    const field = screen.getByRole('textbox', { name: /allowed document hosts/i });
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await user.type(field, 'https://files.example.test/a{Enter}');
    expect(screen.getByText(/Enter a host name such as files.example.com/)).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, 'Files.example.test,docs.example.test{Enter}');
    expect(within(screen.getByRole('list', { name: 'Allowed document hosts' })).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['files.example.test', 'docs.example.test']);
    await user.click(screen.getByRole('button', { name: 'Remove docs.example.test' }));
    await user.click(screen.getByRole('button', { name: 'Remove files.example.test' }));
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('loads the sample, checks the links and shows the result of every row', async () => {
    h.invoke
      .mockResolvedValueOnce({ error: null, data: { checked: 2, reached: 2, not_reached: 0, remaining: 2 } })
      .mockResolvedValueOnce({ error: null, data: { checked: 2, reached: 1, not_reached: 1, remaining: 0 } });
    const user = setup();
    await user.click(await toPreview(user));
    await user.click(await screen.findByRole('button', { name: 'Done' }));

    const result = await screen.findByRole('dialog', { name: 'History import finished' });
    expect(await within(result).findByText('7 of 12 rows loaded.')).toBeInTheDocument();
    const figure = (id: string) => within(result).getByTestId(id).textContent;
    expect(['records', 'drafts', 'unchanged', 'refused', 'left-out'].map((key) => figure(`history-${key}`))).toEqual(['History records6', 'Drafts to send1', 'Unchanged0', 'Refused4', 'Left out1']);

    const rowTable = within(result).getByRole('table', { name: 'Every row in the file' });
    expect(within(rowTable).getAllByRole('row')).toHaveLength(11);
    const totals = within(within(result).getByRole('table', { name: 'Total per project' })).getAllByRole('row').slice(1);
    expect(totals[0]).toHaveTextContent('H-0006 refused');
    // An amount of 0 makes no difference, and the row is still named.
    expect(totals[1]).toHaveTextContent('SameH-0008 refused');
    expect(totals[2]).toHaveTextContent('SameEvery row is loaded');
    expect(within(result).getByText('4 addresses checked. 3 reached. 1 not reached. Each address stays on its request.')).toBeInTheDocument();
    expect(within(result).getByText('Host is not allowed')).toBeInTheDocument();
    expect(within(result).getByText('Left out: invoice INV-204 of this supplier is already entered by hand')).toBeInTheDocument();

    await user.click(within(result).getByRole('button', { name: 'Next page' }));
    expect(within(rowTable).getByText('OLD-0200')).toBeInTheDocument();

    const saves = h.rpc.mock.calls.filter(([name]) => name === 'payment_request_import_save').map(([, args]) => args);
    expect(saves.map((args) => args.p_rows.map((row: Sent) => row.n))).toEqual([[2, 3, 4, 5, 11, 12, 13], [6, 7, 8, 9, 10]]);
    expect(new Set([...saves.map((args) => args.p_batch_id), ...h.invoke.mock.calls.map(([, call]) => call.body.batch_id)]).size).toBe(1);
    expect(saves[0].p_allowed_hosts).toEqual(['files.example.test']);

    await user.click(within(result).getByRole('button', { name: 'Download refused and left out rows' }));
    await waitFor(() => expect(h.file).toHaveBeenCalledTimes(1), { timeout: 20_000 });   // the workbook library loads first
    const ExcelJS = (await import('exceljs')).default;
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await (h.file.mock.calls[0][0] as Blob).arrayBuffer());
    const lines = book.worksheets[0].getSheetValues().slice(2) as unknown[][];
    expect(lines.map((cells) => [cells[1], cells[18], cells[19]])).toEqual([
      ['H-0001', 6, 'Key H-0001 is in the file twice'], ['H-0006', 7, 'Status is not known. Use Paid, Rejected, Cancelled or Open'], ['H-0007', 8, 'Project code PRJ-Z does not exist'],
      ['H-0008', 9, 'Amount must be above 0'], ['H-0009', 10, 'Left out: invoice INV-204 of this supplier is already entered by hand'],
    ]);

    await user.click(within(result).getByRole('button', { name: 'Done' }));
    expect(await screen.findByText('Last import')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'See the result and the total per project' }));
    expect(await screen.findByRole('dialog', { name: 'History import finished' })).toBeInTheDocument();
    expect(h.invoke).toHaveBeenCalledTimes(2);
  });

  it('keeps the saved rows when the link check stops, and checks again on request', async () => {
    h.invoke.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    const user = setup();
    await user.click(await toPreview(user));
    await user.click(await screen.findByRole('button', { name: 'Done' }));
    expect(await screen.findByText('The link check stopped')).toBeInTheDocument();
    expect(await screen.findByText('7 of 12 rows loaded.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText('The link check stopped')).toBeNull());
    expect(h.invoke).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(/4 addresses checked/)).toBeInTheDocument();
  });
});
