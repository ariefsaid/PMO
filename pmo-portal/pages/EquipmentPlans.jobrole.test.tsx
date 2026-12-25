/**
 * AC-3285 role-job (Monthly equipment plan): a Project Manager opens the month's plan for their
 * project, finds the line the month needs and reads the month total. The page edits one plan, so it
 * is a tool (map rule 1): search, filter, sort, group, columns, saved views and export are stated
 * exceptions — see docs/plans/2026-12-01-3285-stock-equipment-floor.md.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ plans: [] as unknown[], userId: 'u1' }));
const projectReads: Array<boolean | undefined> = [];
const ok = { isPending: false, isError: false, refetch: vi.fn() };
// The equipment tab row has its own test (EquipmentHome.test.tsx); this page's tests do not set up its sign-in and data.
vi.mock('./equipment/EquipmentNavigation', () => ({ EquipmentNavigation: () => null }));
vi.mock('@/src/hooks/useEquipmentPlans', () => ({
  useEquipmentPlanSettings: () => ({ ...ok, data: { enabled: true, approvalStep: 'spend_approvers', allowSelfApproval: false } }),
  usePlanCategories: () => ({ ...ok, data: [{ id: 'k1', name: 'Cranes', nameId: null, position: 1, active: true }] }),
  usePlansForMonth: () => ({ ...ok, data: h.plans }),
  useCanApprovePlan: () => ({ ...ok, data: false }),
  useEquipmentPlanApprovalRoute: () => ({ ...ok, data: undefined }),
  usePlanMutations: () => ({
    save: { mutateAsync: vi.fn(), isPending: false }, submit: { mutateAsync: vi.fn(), isPending: false },
    approve: { mutateAsync: vi.fn(), isPending: false }, reject: { mutateAsync: vi.fn(), isPending: false },
    reopen: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useVendorOptions: () => ({ ...ok, data: [{ value: 'v1', label: 'Acme Hire' }] }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectPickerOptions: (enabled?: boolean) => { projectReads.push(enabled); return { ...ok, data: [{ id: 'p1', name: 'Plant upgrade', short_name: null, code: null }] }; },
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ ...ok, data: [{ id: 'w1', title: 'Foundations' }] }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));
// The project manager's own access: a Project Manager by level with the project job.
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: 'Project Manager', built_in_role: 'project_manager' } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));
vi.mock('@/src/components/shell', () => ({ BackBar: () => null }));

import EquipmentPlansPage from './EquipmentPlans';

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };
const plan = {
  id: 'pl1', projectId: 'p1', planMonth: thisMonth(), status: 'Draft', createdBy: 'u1', rejectReason: null,
  lines: [{ id: 'l1', workOrderId: 'w1', categoryId: 'k1', description: 'Mobile crane', quantity: 2, rate: 1500, vendorId: 'v1', dateFrom: thisMonth(), dateTo: thisMonth().replace('-01', '-15'), procurementId: null }],
};

const renderPage = () => render(<MemoryRouter><ToastProvider><EquipmentPlansPage /></ToastProvider></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  h.plans = [plan];
});

describe('AC-3285 Monthly equipment plan — the Project Manager’s job', () => {
  it('AC-3285 finds the month’s plan for their project and reads the line and the total', async () => {
    renderPage();
    // Finds it: the project and the month choose the plan the job is about.
    await userEvent.click(screen.getByLabelText('Project'));
    await userEvent.click(await screen.findByText('Plant upgrade'));

    expect(screen.getByTestId('plan-line').textContent).toContain('Mobile crane');
    expect(screen.getByTestId('plan-total').textContent?.replace(/\s/g, ' ')).toContain('IDR 3,000');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeInTheDocument();
  });
});
