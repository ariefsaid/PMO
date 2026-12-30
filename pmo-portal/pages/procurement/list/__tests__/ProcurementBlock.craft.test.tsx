import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ProcurementBlock } from '@/src/components/procurement/ProcurementBlock';

const row = (id: string, status: string) => ({
  id, code: `PR-${id}`, title: `Row ${id}`, status, total_value: 1_000, approved_total_value: null, currency: 'USD',
  project_id: 'p-1', budget_category: 'Materials', requested_by_id: 'u-2', vendor_id: null,
  created_at: '2026-10-01T00:00:00.000Z', updated_at: '2026-10-01T00:00:00.000Z', status_events: [],
  project: { name: 'Site', code: 'P1' }, vendor: null, requested_by: { full_name: 'Requester' },
});
const procState = { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };
const roleState = { role: 'Finance' };

vi.mock('@/src/hooks/useErpPurchaseLinks', () => ({ useLinkErpDocuments: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: () => ({ data: [], isError: false, refetch: vi.fn() }),
  useErpOrphans: () => ({ data: [], isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => procState, useProjectProcurements: () => procState }));
vi.mock('@/src/hooks/useProjects', () => ({ useProject: () => ({ data: null }) }));
vi.mock('@/src/hooks/useProcurementDetail', () => ({ useProcurementDetail: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectPosition', () => ({ useBudgetPosition: () => ({ rows: [], hasBudget: false, isPending: false, actualsPending: false }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: roleState.role, effectiveRole: roleState.role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-1', org_id: 'org-1' }, role: roleState.role }) }));

const renderBlock = (projectId?: string) => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><ToastProvider><ProcurementBlock projectId={projectId} /></ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);

describe('ProcurementBlock craft rulings', () => {
  beforeEach(() => {
    roleState.role = 'Finance';
    procState.data = [];
  });

  it('N11: an Approved procurement is named Approved, so "Request" keeps one meaning (not yet approved)', () => {
    procState.data = [row('a', 'Approved'), row('b', 'Requested')];
    renderBlock();

    const approvedRow = screen.getByRole('button', { name: 'Open Row a' }).closest('tr') as HTMLElement;
    const requestedRow = screen.getByRole('button', { name: 'Open Row b' }).closest('tr') as HTMLElement;
    expect(within(approvedRow).getByText('Approved')).toBeInTheDocument();
    expect(within(approvedRow).queryByText('Request')).toBeNull();
    expect(within(requestedRow).getByText('Requested')).toBeInTheDocument();
  });

  it('N7: an engineer\'s empty project tab says they raised none, with no column headers over the void', () => {
    roleState.role = 'Engineer';
    renderBlock('p-1');

    expect(screen.getByText("You haven't raised a procurement on this project.")).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('N7: other roles keep the plain empty wording', () => {
    renderBlock('p-1');

    expect(screen.getByText('No procurement on this project yet.')).toBeInTheDocument();
  });

  // #2497: number and supplier share one line that wraps whole at 1440 instead of clipping.
  it('O10 the record number comes first and the supplier follows, both in full', () => {
    procState.data = [{ ...row('a', 'Requested'), code: 'PROC-2026-001', vendor: { name: 'RackMount Systems International' } }];
    renderBlock();

    const code = screen.getByText('PROC-2026-001');
    const line = code.parentElement as HTMLElement;
    expect(line.textContent?.startsWith('PROC-2026-001')).toBe(true);
    expect(line).toHaveTextContent('PROC-2026-001 · RackMount Systems International');
  });

  it('one-type r4 number and supplier are told apart by the separator " · "', () => {
    procState.data = [{ ...row('a', 'Requested'), code: 'PROC-2026-001', vendor: { name: 'VoltEdge Inverters' } }];
    renderBlock();

    const line = screen.getByText('PROC-2026-001').parentElement as HTMLElement;
    expect(line.textContent).toBe('PROC-2026-001 · VoltEdge Inverters');
  });

  // #2134: the company list names the project and its category under the purchase name.
  it('the company list shows a purchase\'s budget category with its project; a project tab keeps its own column', () => {
    procState.data = [{ ...row('a', 'Requested'), budget_category: 'Subcontractors' }];
    const { unmount } = renderBlock();
    const tableRow = screen.getByRole('button', { name: 'Open Row a' }).closest('tr') as HTMLElement;
    expect(within(tableRow).getByText(/Site/)).toBeInTheDocument();
    expect(within(tableRow).getByText(/subcontractors/i)).toBeInTheDocument();
    unmount();
    renderBlock('p-1');
    expect(screen.getByRole('columnheader', { name: /Category/ })).toBeInTheDocument();
  });

  // #2134: the row template that fits 1440 without a sideways scroll.
  it('#2134 the columns carry the approved widths, and only the purchase column grows', () => {
    procState.data = [row('a', 'Requested')];
    renderBlock();
    const width = (key: string) => (screen.getByRole('table') as HTMLElement).style.getPropertyValue(`--header-${key}-size`);
    const keys = [...document.querySelectorAll('th[data-col-key]')].map((header) => header.getAttribute('data-col-key')).filter((key) => !key!.startsWith('__'));
    expect(keys).toEqual(['procurement', 'value', 'stage', 'next-step', 'owner']);
    expect([width('value'), width('stage'), width('next-step'), width('owner')].map(Number)).toEqual([120, 170, 180, expect.any(Number)]);
  });

  it('#2134 the status pill can be cut and keeps its whole word in the title', () => {
    procState.data = [row('a', 'Vendor Invoiced')];
    renderBlock();
    const pill = document.querySelector('td [data-slot="status-badge"]') as HTMLElement;
    const holder = pill.parentElement as HTMLElement;
    expect(pill.textContent).not.toBe('');
    expect(holder).toHaveAttribute('title', pill.textContent!);
    expect(holder).toHaveClass('max-w-[150px]', 'overflow-hidden', 'text-ellipsis');
  });

  it('#2134 the requester shows as initials with the full name in the title and the accessible name', () => {
    procState.data = [{ ...row('a', 'Requested'), requested_by: { full_name: 'Rina Putri' } }, { ...row('b', 'Requested'), requested_by: null }];
    renderBlock();
    const requester = screen.getByRole('img', { name: 'Rina Putri' });
    expect(requester).toHaveAttribute('title', 'Rina Putri');
    expect(requester).toHaveTextContent(/^RP$/);
    expect(screen.queryByText('Rina Putri')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Unassigned' })).toHaveAttribute('title', 'Unassigned');
  });

  it('#2134 the age is the third line of the purchase cell, and a finished purchase has none', () => {
    procState.data = [row('a', 'Requested'), row('b', 'Paid')];
    renderBlock();
    const cell = (id: string) => screen.getByRole('button', { name: `Open Row ${id}` }).closest('td, th') as HTMLElement;
    expect(within(cell('a')).getByText(/days in stage$/)).toHaveClass('text-hl-badge-warning-ink');
    expect(within(cell('b')).queryByText(/in stage$/)).toBeNull();
    expect(screen.getAllByText(/days in stage$/)).toHaveLength(1);
  });

  it('#2134 a project tab does not repeat its project or category in the purchase cell', () => {
    procState.data = [row('a', 'Requested')];
    renderBlock('p-1');
    const cell = screen.getByRole('button', { name: 'Open Row a' }).closest('td, th') as HTMLElement;
    expect(within(cell).queryByText(/Site/)).toBeNull();
    expect(within(cell).queryByText(/Materials/)).toBeNull();
  });

  // #2434: the owner's name is never cut. #2061: on a phone it is in the drawer that the row opens.
  it('#2434 the drawer a phone row opens states the owner name in full, apart from the action button', async () => {
    window.matchMedia = ((query: string) => ({ matches: query.includes('max-width: 639px'), media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
    procState.data = [{ ...row('a', 'Approved'), requested_by: { full_name: 'Siti Rahmawati Kusumaningrum' } }];
    renderBlock();
    // #2061: the two-line phone row keeps neither the owner nor the next step; its drawer has both.
    await userEvent.click(within(screen.getByTestId('dt-card-branch')).getByRole('button', { name: /^Open / }));
    const drawer = within(await screen.findByRole('dialog'));
    const action = drawer.getByText('Get quotes or order');
    const owners = drawer.getAllByText('Siti Rahmawati Kusumaningrum');
    expect(owners.length).toBeGreaterThan(0);
    for (const owner of owners) {
      expect(action.parentElement).not.toContainElement(owner);
      expect(owner.className).not.toMatch(/\btruncate\b/);
    }
  });
});
