import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

const { master, reports, reorder } = vi.hoisted(() => ({
  master: { listWarehouses: vi.fn(), listKeepers: vi.fn() },
  reports: { onHand: vi.fn() },
  reorder: { worklist: vi.fn() },
}));
vi.mock('@/src/lib/repositories', async () => {
  const { onHandPageOver } = await import('@/pages/stock/onHandPageDouble');
  return { repositories: { stock: { master, reports: { ...reports, onHandPage: onHandPageOver((filters) => reports.onHand(filters)) }, reorder } } };
});
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));

import StockOnHand from '@/pages/stock/StockOnHand';

describe('Stock page section guard', () => {
  beforeEach(() => {
    master.listWarehouses.mockResolvedValue([]);
    master.listKeepers.mockResolvedValue([]);
    reports.onHand.mockResolvedValue([]);
    reorder.worklist.mockResolvedValue([]);
  });

  it('renders at most one section row while the list views remain available', async () => {
    const query = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(<QueryClientProvider client={query}><ToastProvider><MemoryRouter initialEntries={['/stock']}><main><StockOnHand /></main></MemoryRouter></ToastProvider></QueryClientProvider>);
    await screen.findByRole('navigation');
    expect(container.querySelectorAll('main [data-tab-kind="section"]')).toHaveLength(1);
    expect(container.querySelectorAll('main [data-tab-kind="view"]')).toHaveLength(1);
  });
});
