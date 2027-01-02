import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ role: 'Finance', on: true, list: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { paymentRequests: { list: h.list }, accountingReferences: {} } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'o' } }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  const may = (action: never, entity: never) => can(action, entity, { realRole: h.role } as never);
  return { usePermission: () => may, CanWrite: ({ action, entity, children }: { action: never; entity: never; children: React.ReactNode }) => (may(action, entity) ? children : null) };
});
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: h.on }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useProjectOptions: () => ({ data: [], isPending: false }), useVendorOptions: () => ({ data: [], isPending: false }) }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));
import { PaymentRequestList } from './PaymentRequestList';

const open = async () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><PaymentRequestList /></MemoryRouter></QueryClientProvider>);
  await screen.findByText('No payment requests yet');
  return userEvent.setup();
};
const panel = () => screen.queryByRole('button', { name: 'Export & import' });
beforeEach(() => {
  h.role = 'Finance'; h.on = true;
  h.list.mockResolvedValue({ rows: [], next_cursor: null, counts: { all: 0, mine: 0, waiting_for_me: 0, returned: 0, done: 0 } });
});

describe('the header of the request list', () => {
  it.each(['Finance', 'Admin'])('S4-2 %s finds the import, the export and the monthly counts in "Export & import"', async (role) => {
    h.role = role;
    const user = await open();
    expect(screen.queryByRole('button', { name: 'Import references' })).toBeNull();
    await user.click(panel()!);
    expect(await screen.findByRole('button', { name: 'Import references' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export a period' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'More payment request actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Monthly counts' })).toBeInTheDocument();
  });

  it.each([['Engineer', true], ['Project Manager', true], ['Finance', false]])('S4-2 %s with the setting %s has no "Export & import"', async (role, on) => {
    h.role = role; h.on = on;
    await open();
    expect(panel()).toBeNull();
  });
});
