import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const payments = vi.hoisted(() => vi.fn(() => ({ data: [], isPending: false, isError: false })));
vi.mock('./SalesInvoiceEvidence', () => ({ SalesInvoiceEvidenceWithPayments: () => null }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useIncomingPayments: payments,
  useSalesInvoiceEvidence: () => ({ data: { lines: [] }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/pages/approvals/SalesInvoiceApprovalRow', () => ({ SalesInvoiceApprovalPreview: () => null }));
vi.mock('@/src/components/fx/FxEquivalent', () => ({ default: () => null }));
vi.mock('@/src/components/blocks/RecordActivity', () => ({ RecordActivity: () => null }));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: [] }) }));

import { SalesInvoiceDetail } from './SalesInvoiceDetail';

afterEach(() => { cleanup(); payments.mockClear(); });
const base = { isPending: true, isError: false, data: undefined, organizationToday: '2026-03-20', onBack: vi.fn(), refetch: vi.fn(), recordPrimaryAction: null, invoiceDisplayLabel: () => 'X', may: (() => false) as never, pdfDownload: { download: vi.fn(), inFlightIds: new Set<string>() } as never, dialogs: null };

it('starts the payments read from the route id while the invoice row is still loading', () => {
  render(<MemoryRouter><SalesInvoiceDetail {...base} viewTarget={null} routeInvoiceId="inv-1" /></MemoryRouter>);
  expect(payments).toHaveBeenCalledWith(undefined, true, 'inv-1');
});

it('does not start the payments read with no route id and no row', () => {
  render(<MemoryRouter><SalesInvoiceDetail {...base} viewTarget={null} /></MemoryRouter>);
  expect(payments).toHaveBeenCalledWith(undefined, false, undefined);
});
