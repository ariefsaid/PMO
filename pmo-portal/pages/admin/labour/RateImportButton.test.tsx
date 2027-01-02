import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ role: 'Finance', rpc: vi.fn(), capture: vi.fn(), currency: { currency: 'IDR', isResolved: true, isError: false } }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
// Every call to the analytics and error-report client is recorded, whatever its name.
vi.mock('@/src/lib/analytics/client', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  analyticsClient: new Proxy({}, { get: (_target, name) => (...args: unknown[]) => { h.capture(String(name), ...args); } }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => h.currency }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  return {
    CanWrite: ({ action, entity, children }: { action: never; entity: never; children: React.ReactNode }) =>
      (can(action, entity, { realRole: h.role } as never) ? <>{children}</> : null),
  };
});
import { useRateImport } from './RateImportButton';

/** Planted values: none may reach a log, a report or the address. */
const AMOUNT = '48731902'; const NAME = 'Zulkarnain Plantedname'; const CODE = 'K-PLANTED-77';
const planted = new RegExp(`${AMOUNT}|48[.,]731[.,]902|${NAME}|${CODE}`, 'i');

interface Sent { n: number; code: string; amount: string; start: string }
const answerAll = (_name: string, { p_rows }: { p_rows: Sent[] }) => Promise.resolve({
  error: null,
  data: { rows: p_rows.map((row) => (row.code === CODE
    ? { n: row.n, case: 'new', reason: null, detail: {}, person: NAME, code: row.code, class: 'Direct', used: ['class'], ended: null, replaces: null }
    : { n: row.n, case: 'refused', reason: 'unknown_person', detail: {}, person: null, code: row.code, class: null, used: [], ended: null, replaces: null })) },
});

let client: QueryClient;
function Import() {
  const { importButton, importWindow } = useRateImport();
  return <>{importButton}{importWindow}</>;
}
// A rate can change the cost of a project too, once labour is in project cost.
const ROOTS = ['labour-cost', 'work-order-plan-vs-actual', 'project-finances'];
const stale = () => ROOTS.filter((key) => client.getQueryState([key, 'org-1'])?.isInvalidated);
function setup() {
  client = new QueryClient();
  for (const key of ROOTS) client.setQueryData([key, 'org-1'], {});
  render(<MemoryRouter><QueryClientProvider client={client}><Import /></QueryClientProvider></MemoryRouter>);
  return userEvent.setup();
}
async function preview(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Import rates' }));
  const dialog = screen.getByRole('dialog');
  await user.click(within(dialog).getByLabelText(/paste rows/i));
  await user.paste(`Code\tRate per\tAmount\tStart date\n${CODE}\thour\t${AMOUNT}\t2026-12-01\nK-0315\tday\t${AMOUNT}\t2026-12-01`);
  await user.click(within(dialog).getByRole('button', { name: 'Use pasted rows' }));
  await user.click(await within(dialog).findByRole('button', { name: 'Next' }));
  return dialog;
}
const consoles = ['log', 'info', 'warn', 'error', 'debug'] as const;
beforeEach(() => {
  h.role = 'Finance'; h.rpc.mockReset().mockImplementation(answerAll); h.capture.mockClear();
  consoles.forEach((level) => vi.spyOn(console, level).mockImplementation(() => {}));
});
afterEach(() => vi.restoreAllMocks());

describe('Import rates button', () => {
  it.each([['Admin', true], ['Finance', true], ['Executive', false], ['Project Manager', false]])('%s sees it: %s', (role, seen) => {
    h.role = role;
    setup();
    expect(screen.queryByRole('button', { name: 'Import rates' }) !== null).toBe(seen);
  });

  it('previews without saving, saves the good rows and reads the rates again', async () => {
    const user = setup();
    const dialog = await preview(user);
    const confirm = await within(dialog).findByRole('button', { name: 'Save 1 rate' });
    expect(within(dialog).getByText(NAME)).toBeInTheDocument();
    expect(within(dialog).getByText('Code K-0315 is not in the people list')).toBeInTheDocument();
    expect(h.rpc.mock.calls.map(([, args]) => args.p_save)).toEqual([false]);
    await user.click(confirm);
    await within(dialog).findByText('New rates saved');
    expect(h.rpc.mock.calls[1][1]).toMatchObject({ p_save: true, p_rows: [{ n: 2, code: CODE }] });
    expect(stale()).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(stale()).toEqual(ROOTS);
  });

  it('no imported amount, name or code reaches analytics, an error report, the console or the address', async () => {
    const user = setup();
    const dialog = await preview(user);
    h.rpc.mockImplementationOnce(() => Promise.resolve({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' } }));
    await user.click(await within(dialog).findByRole('button', { name: 'Save 1 rate' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Continue the import' }));
    await within(dialog).findByText('New rates saved');
    await waitFor(() => expect(h.capture).toHaveBeenCalled());
    const seen = JSON.stringify([h.capture.mock.calls, consoles.map((level) => vi.mocked(console[level]).mock.calls.map((args) => args.map(String))), window.location.href]);
    expect(seen).not.toMatch(planted);
  });
});
