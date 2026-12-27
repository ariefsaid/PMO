import React from 'react';
import { expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const h = vi.hoisted(() => ({
  given: [] as { rows: unknown; columns: unknown }[],
  projects: { data: [{ id: 'p1', name: 'Tower A', code: 'P1', status: 'Ongoing Project', currency: 'IDR', contract_value: 1 }], isPending: false, isError: false, refetch: () => {} },
  none: { data: [], isPending: false, isError: false },
  health: { data: undefined, isPending: false, isError: false, fetchStatus: 'idle' },
  money: { data: {}, isPending: false, isError: false },
  auth: { currentUser: { id: 'u1', org_id: 'o1' }, role: 'Admin' },
}));
vi.mock('@/src/components/templates/table', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  DataTable: (props: { rows: unknown; columns: unknown }) => { h.given.push(props); return null; },
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => h.projects, useClientCompanies: () => h.none, useProjectManagers: () => h.none,
  useProjectMutations: () => ({}), useProjectsMilestoneDates: () => h.none,
}));
vi.mock('@/src/hooks/useProjectListHealth', () => ({ useProjectListHealth: () => h.health }));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({ useProjectsDeliverySummary: () => h.money }));
vi.mock('@/src/hooks/useProjectsMoneyCollection', () => ({ useProjectsMoneyCollection: () => h.money }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => h.none }));
vi.mock('@/src/hooks/useMyTasks', () => ({ useMyTasks: () => h.none }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => h.auth }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Admin', realRole: 'Admin' }) }));
import { ToastProvider } from '@/src/components/blocks/Toast';
import Projects from '../Projects';

// The page drew all table cells again on every pass, although nothing had changed: seven times in one opening (#3785).
it('gives the table the same rows and columns when the page draws again with the same data', () => {
  const page = () => <MemoryRouter initialEntries={['/projects']}><ToastProvider><Projects /></ToastProvider></MemoryRouter>;
  const view = render(page());
  const before = h.given.at(-1)!;
  const passes = h.given.length;
  view.rerender(page());
  expect(h.given.length).toBeGreaterThan(passes);
  expect(h.given.at(-1)!.rows).toBe(before.rows);
  expect(h.given.at(-1)!.columns).toBe(before.columns);
});
