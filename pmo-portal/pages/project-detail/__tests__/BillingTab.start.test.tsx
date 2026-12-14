import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  role: 'Finance' as string,
  erpConnected: true,
  revenueMode: 'erp' as 'native' | 'erp',
  routeReady: true,
  billing: { data: null as unknown, isPending: false, isError: false, refetch: vi.fn() },
  boq: [] as unknown[],
  claims: [] as unknown[],
  workOrders: [] as unknown[],
  docs: [] as unknown[],
  readIds: { claims: [] as string[], allocations: [] as string[], documents: [] as string[] },
  mutations: {} as Record<string, { mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }>,
}));

vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'finance-1', org_id: 'org-synthetic' } }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  return {
    usePermission: () => (action: never, entity: never, ctx: Record<string, unknown> = {}) =>
      can(action, entity, { realRole: h.role, ...ctx } as never),
  };
});
vi.mock('@/src/hooks/useErpItemOptions', () => ({ useErpItemOptions: () => ({ connected: h.erpConnected, loadOptions: vi.fn() }) }));
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => h.revenueMode }));
vi.mock('@/src/hooks/useOwnershipCacheSync', () => ({ useRevenueRouteReady: () => h.routeReady }));
vi.mock('@/src/hooks/useProgressBilling', () => ({
  useProjectBilling: () => h.billing,
  useBoqItems: () => ({ data: h.boq, isPending: false, isError: false, refetch: vi.fn() }),
  useProjectClaims: (id: string) => { h.readIds.claims.push(id); return { data: h.claims, isPending: false, isError: false, refetch: vi.fn() }; },
  useProgressBillingMutations: () => h.mutations,
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: h.workOrders, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({
  useWorkOrderLines: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectWorkOrderLines: (id: string) => { h.readIds.allocations.push(id); return { data: [], isPending: false, isError: false, refetch: vi.fn() }; },
}));
vi.mock('@/src/hooks/useDocuments', () => ({ useDocuments: (id: string) => { h.readIds.documents.push(id); return { data: h.docs, isPending: false, isError: false }; } }));
vi.mock('../TimeAndMaterials', () => ({ default: () => null }));
vi.mock('@/src/hooks/useTimeAndMaterials', () => ({ useInvoiceTmClaimNative: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('@/src/hooks/useClaimOverCap', () => ({ useClaimOverCap: () => ({ data: 'warn' }) }));

vi.mock('../tabs/BillingReconciliation', () => ({ BillingReconciliation: () => null }));
import BillingTab from '../tabs/BillingTab';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import { financeTestI18n } from '@/test/financeI18nTestInstance';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';
import { AppError } from '@/src/lib/appError';

beforeEach(() => {
  h.role = 'Finance';
  h.erpConnected = true;
  h.revenueMode = 'erp';
  h.routeReady = true;
  h.billing = { data: null, isPending: false, isError: false, refetch: vi.fn() };
  h.boq = [];
  h.claims = [];
  h.workOrders = [];
  h.docs = [];
  h.readIds = { claims: [], allocations: [], documents: [] };
  h.mutations = Object.fromEntries(
    ['createBoq', 'updateBoq', 'deleteBoq', 'recordAssessment', 'createClaim', 'attachEvidence', 'withdrawClaim', 'raiseInvoice', 'raiseNativeInvoice']
      .map((name) => [name, { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false }]),
  );
});

const renderTab = (role: string = 'Finance', clientId: string | null = 'client-synthetic', mode: 'full' | 'contract-tools' = 'full') => {
  h.role = role;
  return render(
    <MemoryRouter initialEntries={['/projects/project-synthetic/billing']}>
      <QueryClientTestProvider><ToastProvider>
        <BillingTab projectId="project-synthetic" currency="IDR" clientId={clientId} projectManagerId="pm-synthetic" mode={mode} />
        <RouteProbe />
      </ToastProvider></QueryClientTestProvider>
    </MemoryRouter>,
  );
};

const RouteProbe: React.FC = () => {
  const location = useLocation();
  return <output data-testid="route">{`${location.pathname}${location.search}`}</output>;
};

describe('AC-S15-001 / M18 project billing start', () => {
  it('waits for the contract drawer before starting its supporting reads', async () => {
    const user = userEvent.setup();
    renderTab('Finance', 'client-synthetic', 'contract-tools');
    expect(h.readIds.claims.every((id) => id === '')).toBe(true);
    expect(h.readIds.allocations.every((id) => id === '')).toBe(true);
    expect(h.readIds.documents.every((id) => id === '')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Edit contract lines' }));
    expect(h.readIds.claims).toContain('project-synthetic');
    expect(h.readIds.allocations).toContain('project-synthetic');
    expect(h.readIds.documents).toContain('project-synthetic');
  });

  it('offers billing terms on the contract area to Finance', () => {
    renderTab('Finance', 'client-synthetic', 'contract-tools');
    expect(screen.getByRole('button', { name: 'Billing terms' })).toBeInTheDocument();
  });

  it('AC-S15-004: keeps the existing contract invoice route on Contract & billing', async () => {
    const user = userEvent.setup();
    renderTab('Finance', 'client-synthetic', 'contract-tools');

    const contractInvoice = screen.getByRole('link', { name: 'Contract invoice' });
    expect(contractInvoice).toHaveAttribute('href', '/finance/receivables?create=1&project=project-synthetic');
    await user.click(contractInvoice);

    expect(screen.getByTestId('route')).toHaveTextContent('/finance/receivables?create=1&project=project-synthetic');
  });

  it.each([
    { reason: 'a role without invoice-create permission', role: 'Engineer' },
    { reason: 'an unresolved revenue route', routeReady: false },
    { reason: 'a project without a customer', clientId: null },
  ])('does not show the Contract & billing invoice route for $reason', ({ role, routeReady, clientId }) => {
    if (routeReady !== undefined) h.routeReady = routeReady;
    renderTab(role ?? 'Finance', clientId === undefined ? 'client-synthetic' : clientId, 'contract-tools');

    expect(screen.queryByRole('link', { name: 'Contract invoice' })).not.toBeInTheDocument();
  });

  it('keeps the Contract & billing invoice route available in native revenue mode when ERP is disconnected', () => {
    h.erpConnected = false;
    h.revenueMode = 'native';
    renderTab('Finance', 'client-synthetic', 'contract-tools');

    expect(screen.getByRole('link', { name: 'Contract invoice' })).toHaveAttribute(
      'href',
      '/finance/receivables?create=1&project=project-synthetic',
    );
  });

  it('lets Finance choose a billing method from Raise invoice on the tab', async () => {
    const user = userEvent.setup();
    renderTab();

    await user.click(screen.getByRole('button', { name: 'Raise invoice' }));

    expect(screen.getByRole('dialog', { name: 'Start invoice' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Contract invoice/ })).toHaveAttribute(
      'href',
      '/finance/receivables?create=1&project=project-synthetic',
    );
    expect(screen.getByRole('button', { name: /Customer work order/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Quantity or progress claim/ })).toBeInTheDocument();
  });

  it('offers the same invoice method choices to Admin', async () => {
    const user = userEvent.setup();
    renderTab('Admin');
    await user.click(screen.getByRole('button', { name: 'Raise invoice' }));
    expect(screen.getByRole('dialog', { name: 'Start invoice' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Contract invoice/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Customer work order/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Quantity or progress claim/ })).toBeInTheDocument();
  });

  it('opens the existing contract draft route with the same project and closes the method selector', async () => {
    const user = userEvent.setup();
    renderTab();

    await user.click(screen.getByRole('button', { name: 'Raise invoice' }));
    await user.click(screen.getByRole('link', { name: /Contract invoice/ }));

    expect(screen.getByTestId('route')).toHaveTextContent('/finance/receivables?create=1&project=project-synthetic');
    expect(screen.queryByRole('dialog', { name: 'Start invoice' })).not.toBeInTheDocument();
  });

  it('opens the existing work-order and quantity-claim workflows from the selected methods', async () => {
    const user = userEvent.setup();
    renderTab();

    await user.click(screen.getByRole('button', { name: 'Raise invoice' }));
    await user.click(screen.getByRole('button', { name: /Customer work order/ }));
    expect(screen.getByTestId('route')).toHaveTextContent('/projects/project-synthetic/orders');
    expect(screen.queryByRole('dialog', { name: 'Start invoice' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Raise invoice' }));
    await user.click(screen.getByRole('button', { name: /Quantity or progress claim/ }));
    expect(await screen.findByRole('dialog', { name: 'New billing claim' })).toBeInTheDocument();
  });

  it('does not offer invoice creation to an Engineer', () => {
    renderTab('Engineer');

    expect(screen.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
  });

  it('does not start billing without a resolved revenue route or an authorized project customer', () => {
    h.routeReady = false;
    const first = renderTab();
    expect(screen.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
    first.unmount();

    h.routeReady = true;
    renderTab('Finance', null);
    expect(screen.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
  });

  it('F5: a missing VAT rate is refused in the user’s language and names where to set it', async () => {
    h.revenueMode = 'native';
    h.erpConnected = false;
    h.claims = [{
      id: 'claim-1', kind: 'progress', created_at: '2026-12-11', withdrawn_at: null, invoice: null,
      evidence: [{ document_id: 'doc-1' }], gross_amount: '100', dp_recovery_amount: '0', open_stage_count: 0, lines: [],
    }];
    h.mutations.raiseNativeInvoice.mutateAsync.mockRejectedValueOnce(
      new AppError('this project is subject to VAT but has no VAT rate: record it with the contract value before invoicing', 'vat-rate-missing'),
    );
    await financeTestI18n.changeLanguage('id');
    try {
      const user = userEvent.setup();
      render(
        <FinanceI18nTestProvider>
          <MemoryRouter initialEntries={['/projects/project-synthetic/billing']}>
            <QueryClientTestProvider><ToastProvider>
              <BillingTab projectId="project-synthetic" currency="IDR" clientId="client-synthetic" projectManagerId="pm-synthetic" />
            </ToastProvider></QueryClientTestProvider>
          </MemoryRouter>
        </FinanceI18nTestProvider>,
      );

      await user.click(within(screen.getByTestId('claim-actions-claim-1')).getByRole('button', { name: 'Terbitkan invoice' }));
      await user.click(await screen.findByRole('button', { name: 'Buat invoice' }));

      const alert = await findToastAnnouncement('alert', /Tarif PPN belum diatur/);
      expect(alert).toHaveTextContent(/Ubah nilai kontrak/);
      expect(document.body).not.toHaveTextContent('Update failed');
      expect(document.body).not.toHaveTextContent(/subject to VAT but has no VAT rate/i);
    } finally {
      await financeTestI18n.changeLanguage('en');
    }
  });

  it('AC-L10N-B01 renders the project billing methods in Bahasa', async () => {
    await financeTestI18n.changeLanguage('id');
    try {
      const user = userEvent.setup();
      render(
        <FinanceI18nTestProvider>
          <MemoryRouter initialEntries={['/projects/project-synthetic/billing']}>
            <QueryClientTestProvider><ToastProvider>
              <BillingTab projectId="project-synthetic" currency="IDR" clientId="client-synthetic" projectManagerId="pm-synthetic" />
            </ToastProvider></QueryClientTestProvider>
          </MemoryRouter>
        </FinanceI18nTestProvider>,
      );

      await user.click(screen.getByRole('button', { name: 'Ajukan invoice' }));
      expect(screen.getByRole('dialog', { name: 'Mulai membuat invoice' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Invoice kontrak/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Perintah kerja pelanggan/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Klaim kuantitas atau progres/ })).toBeInTheDocument();
    } finally {
      await financeTestI18n.changeLanguage('en');
    }
  });
});
