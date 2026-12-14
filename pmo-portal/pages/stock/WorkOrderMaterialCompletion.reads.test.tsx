/** Read count (#3344): the material completion page's warning banner comes from the completion read, so one request serves both. */
import React from 'react';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    rpc: h.rpc,
    from: () => { throw new Error('the page must read no table of its own'); },
  },
}));
vi.mock('@/src/hooks/useOrgName', () => ({ useOrgName: () => 'Acme' }));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({ useWorkOrder: () => ({ isPending: false, isError: false, data: { id: 'wo1', wo_number: 'WO-7', title: 'Pump house', currency: 'IDR' }, refetch: vi.fn() }) }));
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import WorkOrderMaterialCompletion from './WorkOrderMaterialCompletion';

const completion = {
  rows: [{ item_id: 'i1', item_code: 'PIPE', item_name: 'Steel pipe', unit_code: 'm', issued: '10', used: '6', returned: '2', moved_in: '5', moved_out: '1', counted_difference: '-1', balance: '3' }],
  totals: [{ unit_code: 'm', issued: '10', used: '6', returned: '2', moved_in: '5', moved_out: '1', counted_difference: '-1', balance: '3' }],
  value_totals: null,
  progress: { threshold_pct: 30, progress_pct: 25, items: [{ item_id: 'i1', item_code: 'PIPE', item_name: 'Steel pipe', unit_code: 'm', planned_qty: '10', issued_qty: '6', issued_pct: 60, gap_pp: 35, unplanned: false, warn: true }] },
};
const auth = { currentUser: { org_id: 'org1' } } as unknown as AuthContextValue;

beforeAll(() => {
  i18next.addResourceBundle('en', 'stock', stockEn, true, true);
  h.rpc.mockResolvedValue({ data: completion, error: null });
});

describe('WorkOrderMaterialCompletion reads (#3344)', () => {
  it('reads the report and the banner in one call, never the comparison read beside it', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <AuthContext.Provider value={auth}>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={['/work-orders/00000000-0000-4000-8000-000000000001/material-completion']}>
            <Routes><Route path="/work-orders/:id/material-completion" element={<WorkOrderMaterialCompletion />} /></Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </AuthContext.Provider>,
    );
    // The banner rendered from the completion payload proves the same read reached the screen.
    expect(await screen.findByText('Items issued ahead of progress: 1')).toBeInTheDocument();
    // Let any late read start before counting, so a second request cannot hide behind the first paint.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(h.rpc.mock.calls.map((call) => call[0])).toEqual(['get_work_order_material_completion']);
  });
});
