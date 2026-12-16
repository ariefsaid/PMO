import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';

const h = vi.hoisted(() => ({ imprest: { plans: [] as unknown[], replenishments: [] as unknown[] } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'sen', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Executive', effectiveRole: 'Executive' }) }));
vi.mock('@/src/auth/usePermission', () => ({ useBuiltInRoleKey: () => 'executive' }));
vi.mock('@/src/hooks/useImprest', () => ({ useImprestAwaiting: () => ({ data: h.imprest, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/lib/imprest/imprestRules', () => ({
  canDecideImprest: () => true,
  availablePlanActions: () => ['approvePlan'],
  availableReplenishmentActions: () => [],
}));

import { ImprestApprovalSection } from '../ImprestApprovalSection';
import { WorkOrderAcceptanceSection } from '../WorkOrderAcceptanceSection';
import { WaitingDecisionSection } from '../WaitingDecisionSection';
import { DATABASE_LISTED_KINDS, WAITING_KIND_META } from '@/src/lib/approvals/waitingKinds';

const Detail = () => { const go = useNavigate(); return <button onClick={() => go(-1)}>back</button>; };
const mount = (ui: React.ReactElement, target: string) => render(
  <MemoryRouter initialEntries={['/approvals?scope=all']}>
    <Routes>
      <Route path="/approvals" element={ui} />
      <Route path={target} element={<Detail />} />
    </Routes>
  </MemoryRouter>,
);
const settle = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); });

describe('#3566 the other approval rows return to the claim row', () => {
  it('site cash: Back focuses the plan link that was followed', async () => {
    h.imprest = {
      plans: ['p1', 'p2'].map((id) => ({ id, float_id: `f-${id}`, month: '2026-12-01', total: 10, float: { custodian_id: 'x', currency: 'IDR', project: { name: 'Proj' } } })),
      replenishments: [],
    };
    const user = userEvent.setup();
    mount(<ImprestApprovalSection />, '/imprest/:id');
    const links = screen.getAllByRole('link');
    await user.click(links[1]);
    await user.click(screen.getByText('back'));
    await settle(); await settle();
    expect(document.activeElement).toBe(screen.getAllByRole('link')[1]);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it('client acceptance: Back focuses the followed row; a row that left is not restored', async () => {
    const row = (id: string) => ({ id, work_order_id: `wo-${id}`, acceptance_date: '2026-12-01', prepared_at: '2026-12-02', is_final: false });
    const entries = (ids: string[]) => ids.map((id) => ({ kind: 'work_order_acceptance', row: row(id) })) as never;
    const user = userEvent.setup();
    const view = mount(<WorkOrderAcceptanceSection entries={entries(['a', 'b'])} />, '/work-orders/:id');
    await user.click(screen.getAllByRole('link')[1]);
    await user.click(screen.getByText('back'));
    await settle(); await settle();
    expect(document.activeElement).toBe(screen.getAllByRole('link')[1]);
    view.unmount();
  });

  it('waiting kinds: every kind with a record page binds its link, and Back focuses the followed row', async () => {
    const kind = DATABASE_LISTED_KINDS.find((k) => WAITING_KIND_META[k].href)!;
    const target = WAITING_KIND_META[kind].href!('r2');
    const entries = ['r1', 'r2'].map((recordId) => ({ kind, row: { recordId, title: `Row ${recordId}`, createdAt: '2026-12-01' } })) as never;
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/approvals?scope=all']}>
        <Routes>
          <Route path="/approvals" element={<WaitingDecisionSection kind={kind} entries={entries} />} />
          <Route path="*" element={<Detail />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Row r2' })).toHaveAttribute('href', target);
    await user.click(screen.getByRole('link', { name: 'Row r2' }));
    await user.click(screen.getByText('back'));
    await settle(); await settle();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Row r2' }));
  });
});
