import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const repo = vi.hoisted(() => ({ enabled: vi.fn(), classes: vi.fn(), people: vi.fn() }));
const h = vi.hoisted(() => ({ role: 'Finance' }));
vi.mock('@/src/lib/repositories/labourCost', () => ({ labourCostRepository: repo }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  const may = (action: never, entity: never) => can(action, entity, { realRole: h.role } as never);
  return { usePermission: () => may, CanWrite: ({ action, entity, children }: { action: never; entity: never; children: React.ReactNode }) => (may(action, entity) ? <>{children}</> : null) };
});
vi.mock('@/src/hooks/useUsers', () => ({ useUsers: () => ({ data: [], isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));
import LabourCost from './LabourCost';

const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><ToastProvider><LabourCost /></ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => {
  h.role = 'Finance';
  repo.enabled.mockResolvedValue(true);
  repo.classes.mockResolvedValue([{ id: 'c1', code: 'direct', name: 'Direct', archivedAt: null }]);
  repo.people.mockResolvedValue({ asOf: '2026-12-01', unpricedPeople: 0, unpricedHours: '0', people: [] });
});

describe('Import rates on the Labour cost page', () => {
  it.each(['Finance', 'Admin'])('%s can import while there are no rates yet', async (role) => {
    h.role = role;
    open();
    expect(await screen.findByText('No rates yet')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Import rates' })).toBeEnabled();
  });

  it('an Executive reads the page and sees no import', async () => {
    h.role = 'Executive';
    open();
    expect(await screen.findByText('No rates yet')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Import rates' })).toBeNull();
  });

  it('keeps the import window open when the screen becomes narrow', async () => {
    let wide = true;
    const changed = new Set<(e: { matches: boolean }) => void>();
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() { return wide; }, media: query,
      addEventListener: (_: string, fn: () => void) => changed.add(fn), removeEventListener: (_: string, fn: () => void) => changed.delete(fn),
    }));
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Import rates' }));
    const pasted = screen.getByLabelText(/paste rows/i);
    fireEvent.change(pasted, { target: { value: 'K-0012' } });
    act(() => { wide = false; changed.forEach((fn) => fn({ matches: false })); });
    expect(screen.getByLabelText(/paste rows/i)).toHaveValue('K-0012');
    vi.unstubAllGlobals();
  });

  it('offers no import while labour cost is off', async () => {
    repo.enabled.mockResolvedValue(false);
    open();
    expect(await screen.findByRole('checkbox', { name: 'Cost approved hours in money' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Import rates' })).toBeNull();
  });
});
