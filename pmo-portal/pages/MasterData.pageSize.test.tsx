import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ImpersonationProvider } from '@/src/auth/impersonation';

const h = vi.hoisted(() => ({ records: vi.fn() }));
vi.mock('@/src/hooks/useOdoo', () => ({
  useMasterRecords: (input: unknown, enabled?: boolean) => h.records(input, enabled),
  useMasterSummary: () => ({ data: { inactive: 0, tombstoned: 0, asOf: '2026-11-01T08:00:00Z' } }),
  useOdooConnection: () => ({ data: { status: 'active', activated: true, capabilities: { missing: [] }, connection: { state: 'healthy', failures: 0, last_ok_at: null, last_checked_at: new Date().toISOString(), error_class: null, missing: [] }, config: {} } }),
  useOdooSetup: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
import MasterDataPage from './MasterData';

const rows = [{ id: '1', external_id: '1', name: 'Semen Tiga Roda', code: 'SM-1', parent_external_id: null, active: true, tombstoned_at: null, attrs: {}, as_of: '2026-11-01T08:00:00Z' }];
beforeEach(() => { h.records.mockImplementation(() => ({ data: { rows, total: 2500 }, isPending: false, isError: false, isFetching: false, refetch: vi.fn() })); });
afterEach(cleanup);

it('rows per page offers 25, 50 and 100, and the choice sets the server page size and returns to page 1', () => {
  render(
    <ImpersonationProvider realRole={'Admin' as never}>
      <MemoryRouter initialEntries={['/master-data/product']}><Routes><Route path="/master-data/:kind" element={<MasterDataPage />} /></Routes></MemoryRouter>
    </ImpersonationProvider>,
  );
  const select = screen.getByRole('combobox', { name: /rows per page/i }) as HTMLSelectElement;
  expect([...select.options].map((o) => o.value)).toEqual(['25', '50', '100']);
  expect(h.records).toHaveBeenCalledWith(expect.objectContaining({ kind: 'product', pageSize: 50 }), true);
  h.records.mockClear();
  fireEvent.change(select, { target: { value: '100' } });
  expect(h.records).toHaveBeenCalledWith(expect.objectContaining({ kind: 'product', pageSize: 100, page: 1 }), true);
  expect(h.records).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'product', pageSize: 50 }), true);
});
