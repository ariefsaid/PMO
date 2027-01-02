import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ role: 'Finance', on: true, rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: h.on }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  return {
    CanWrite: ({ action, entity, children }: { action: never; entity: never; children: React.ReactNode }) => (can(action, entity, { realRole: h.role } as never) ? <>{children}</> : null),
  };
});
import { ReferenceImport } from './ReferenceImport';

// The wizard loads on the first click. Its file is read before the tests, so a test waits for the screen only.
beforeAll(async () => { await import('@/src/components/import/ImportWizard'); });

interface Sent { n: number; request_number: string }
function setup() {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ReferenceImport /></QueryClientProvider></MemoryRouter>);
  return userEvent.setup();
}
beforeEach(() => {
  h.role = 'Finance'; h.on = true;
  h.rpc.mockReset().mockImplementation((_name: string, { p_rows }: { p_rows: Sent[] }) => Promise.resolve({
    error: null, data: p_rows.map((row) => (row.request_number === 'PP-1' ? { n: row.n, case: 'new', reason: null } : { n: row.n, case: 'refused', reason: 'number_unknown' })),
  }));
});

it.each([['Finance', true, true], ['Admin', true, true], ['Executive', true, false], ['Engineer', true, false], ['Finance', false, false]])('%s with the setting %s sees the button: %s', (role, on, seen) => {
  h.role = role; h.on = on;
  setup();
  expect(screen.queryByRole('button', { name: 'Import references' }) !== null).toBe(seen);
});

it('checks the rows without a save, then saves only the good row', async () => {
  const user = setup();
  await user.click(screen.getByRole('button', { name: 'Import references' }));
  const dialog = await screen.findByRole('dialog', { name: 'Import accounting references' });
  await user.click(within(dialog).getByLabelText(/paste rows/i));
  await user.paste('Request number\tAccounting reference\nPP-1\tACC-1\nPP-9\tACC-2');
  await user.click(within(dialog).getByRole('button', { name: 'Use pasted rows' }));
  await user.click(await within(dialog).findByRole('button', { name: 'Next' }));
  const confirm = await within(dialog).findByRole('button', { name: 'Save 1 row' });
  expect(within(dialog).getByText('Request number does not exist')).toBeInTheDocument();
  expect(h.rpc.mock.calls.map(([name]) => name)).toEqual(['accounting_reference_import_preview']);
  await user.click(confirm);
  expect(await within(dialog).findByText('References added')).toBeInTheDocument();
  expect(h.rpc.mock.calls[1]).toEqual(['accounting_reference_import_save', { p_rows: [{ n: 2, request_number: 'PP-1', accounting_reference: 'ACC-1', entity: null }] }]);
});
