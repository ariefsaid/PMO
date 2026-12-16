import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';

// #3591: command search reaches work orders by number, title or project, and names the project of
// a procurement case so two similar titles stay apart. Rows come from the Work orders page's own
// RLS-scoped read (useAllWorkOrders): no amount is read or shown.
const { h } = vi.hoisted(() => ({
  h: {
    workOrders: { data: undefined as unknown, isPending: false, isError: false },
    procurements: { data: undefined as unknown, isPending: false, isError: false },
    workOrdersEnabled: [] as boolean[],
  },
}));

const idle = { data: [], isPending: false, isError: false };
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => idle }));
vi.mock('@/src/hooks/useDashboard', () => ({ useSalesPipeline: () => idle }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => idle }));
vi.mock('@/src/hooks/useContacts', () => ({ useContacts: () => idle }));
vi.mock('@/src/hooks/useIncidents', () => ({ useIncidents: () => idle }));
vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => h.procurements }));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useAllWorkOrders: (enabled: boolean) => { h.workOrdersEnabled.push(enabled); return h.workOrders; },
}));

import { rankRecords, useRecordSearch } from '../useRecordSearch';

const navigate = vi.fn();
const asRole = (role: string) => ({ children }: { children: React.ReactNode }) => (
  <ImpersonationProvider realRole={role}>{children}</ImpersonationProvider>
);

const workOrder = {
  id: 'wo-1', wo_number: 'WO-2026-014', title: 'Basement slab pour', status: 'Issued',
  project_id: 'p-1', project_name: 'Kemang Office Tower', start_date: null, end_date: null,
};

beforeEach(() => {
  navigate.mockClear();
  h.workOrdersEnabled = [];
  h.workOrders = { data: [workOrder], isPending: false, isError: false };
  h.procurements = { data: [], isPending: false, isError: false };
});

it('finds a work order by number, title or project name and opens its own page', () => {
  const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: asRole('Project Manager') });
  for (const query of ['wo-2026-014', 'slab', 'kemang']) {
    const [row] = rankRecords(result.current.records, query).items;
    expect(row?.id).toBe('work-orders:wo-1');
  }
  const row = result.current.records.find((item) => item.id === 'work-orders:wo-1')!;
  expect(row).toMatchObject({ title: 'Basement slab pour', sub: 'Work order · Kemang Office Tower', code: 'WO-2026-014' });
  row.run();
  expect(navigate).toHaveBeenCalledWith('/work-orders/wo-1');
});

it('ranks an exact work order number first', () => {
  h.workOrders = {
    data: [{ ...workOrder, id: 'wo-2', wo_number: 'WO-2026-0140', title: 'Roof steel' }, workOrder],
    isPending: false, isError: false,
  };
  const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: asRole('Project Manager') });
  expect(rankRecords(result.current.records, 'WO-2026-014').items[0]?.id).toBe('work-orders:wo-1');
});

it('reads work orders only while the palette is open and shows no amount', () => {
  const { result } = renderHook(() => useRecordSearch(navigate, { enabled: false }), { wrapper: asRole('Engineer') });
  expect(h.workOrdersEnabled.every((enabled) => enabled === false)).toBe(true);
  expect(result.current.records).toEqual([]);
  const open = renderHook(() => useRecordSearch(navigate), { wrapper: asRole('Engineer') });
  const row = open.result.current.records.find((item) => item.id === 'work-orders:wo-1')!;
  expect(JSON.stringify([row.title, row.sub, row.code])).not.toMatch(/\d[\d,.]*\s*(IDR|USD|Rp|\$)|\$\s*\d/);
});

it('reports a failed or pending work order read like every other source', () => {
  h.workOrders = { data: undefined, isPending: true, isError: false };
  const pending = renderHook(() => useRecordSearch(navigate), { wrapper: asRole('Project Manager') });
  expect(pending.result.current.pendingSources).toContain('work-orders');
  h.workOrders = { data: undefined, isPending: false, isError: true };
  const failed = renderHook(() => useRecordSearch(navigate), { wrapper: asRole('Project Manager') });
  expect(failed.result.current.isError).toBe(true);
});

it('names the project of a procurement case so two similar titles stay apart', () => {
  h.procurements = {
    data: [
      { id: 'pr-1', title: 'Cement supply', code: 'PROC-2026-002', pr_number: null, project: { name: 'Kemang Office Tower' } },
      { id: 'pr-2', title: 'Cement supply', code: 'PROC-2026-003', pr_number: null, project: { name: 'Harbour Depot' } },
      { id: 'pr-3', title: 'Office chairs', code: 'PROC-2026-004', pr_number: null, project: null },
    ],
    isPending: false, isError: false,
  };
  const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: asRole('Project Manager') });
  const subs = Object.fromEntries(result.current.records.filter((r) => r.id.startsWith('procurement:')).map((r) => [r.id, r.sub]));
  expect(subs).toEqual({
    'procurement:pr-1': 'Procurement · Kemang Office Tower',
    'procurement:pr-2': 'Procurement · Harbour Depot',
    'procurement:pr-3': 'Procurement',
  });
  expect(rankRecords(result.current.records, 'harbour').items.map((r) => r.id)).toEqual(['procurement:pr-2']);
});

it('matches words in any order spread over title, project and number', () => {
  const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: asRole('Project Manager') });
  for (const query of ['kemang slab', 'slab   KEMANG', '014 basement']) {
    expect(rankRecords(result.current.records, query).items.map((r) => r.id)).toEqual(['work-orders:wo-1']);
  }
  // Every word must match: one word that matches nothing hides the row.
  expect(rankRecords(result.current.records, 'kemang roof').items).toEqual([]);
});
