import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { ProcurementLedger } from './ProcurementLedger';
import type { LedgerRow } from '@/src/lib/db/procurementLedger';
import type { ProcurementDetail } from '@/src/lib/db/procurementLifecycle';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-finance', org_id: 'org-1', role: 'Finance' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance', canImpersonate: false, viewAs: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgSwitch', async (original) => ({ ...(await original<object>()), useOrgSwitch: (key: string) => ({ data: key === 'paymentRequests' }) }));

const row = (type: LedgerRow['type'], recordId: string, systemNumber: string): LedgerRow => ({
  id: `${type}-${recordId}`, date: '2026-10-02', type, systemNumber, externalRef: `EXT-${recordId}`, amount: 100, status: 'Paid', statusVariant: 'won',
  fileHref: null, fileTitle: null, fileCount: 0, financial: true, recordId, currency: 'IDR', taxTreatment: 'inclusive', efakturNumber: null, efakturDate: null,
});
const detail = {
  id: 'proc-1', title: 'Harbor bridge', status: 'Paid', created_at: '2026-10-01T00:00:00Z',
  accounting_references: [{ entity_type: 'bill', entity_id: 'b1', reference: 'GL-1' }, { entity_type: 'payment', entity_id: 'y1', reference: 'GL-2' }],
} as unknown as ProcurementDetail;

it('S4-1 the accounting reference stands on the invoice row and on the payment row, and on no other document', () => {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <ProcurementLedger detail={detail} rows={[row('PO', 'o1', 'PO-1'), row('Invoice', 'b1', 'VI-1'), row('Payment', 'y1', 'PAY-1')]} procurementId="proc-1" uploadedById={null} canWrite={false} invoices={[]} />
  </QueryClientProvider></MemoryRouter>);
  const table = screen.getByRole('table');
  const rowOf = (number: string) => within(within(table).getByText(number).closest('tr')!);
  expect(rowOf('VI-1').getByText('GL-1')).toBeInTheDocument();
  expect(rowOf('PAY-1').getByText('GL-2')).toBeInTheDocument();
  expect(rowOf('PO-1').queryByText('Accounting reference')).toBeNull();
});
