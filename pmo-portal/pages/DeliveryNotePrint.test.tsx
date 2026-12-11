import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { setOrgTerms } from '@/src/lib/i18n/orgTerms';
import { setOrgRoleNames } from '@/src/hooks/useOrgRoleNames';

import i18nextRuntime from 'i18next';
import { orgTermsPlugin } from '@/src/lib/i18n';
import mrEn from '@/public/locales/en/materialRequests.json';
const h = vi.hoisted(() => ({
  req: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
  dnSettings: { data: { enabled: true, signatureBlocks: ['Dispatched by', 'Delivered by', 'Received by'] }, isPending: false, isError: false },
  orgName: 'PT Mega Konstruksi',
  navigate: vi.fn(),
  completion: { data: undefined as unknown },
}));

vi.mock('react-router', async () => {
  const actual = await vi.importActual('react-router');
  return {
    ...actual,
    useNavigate: () => h.navigate,
  };
});

vi.mock('@/src/hooks/useMaterialRequests', () => ({
  useMaterialRequest: () => h.req,
  useDeliveryNoteSettings: () => h.dnSettings,
}));

vi.mock('@/src/hooks/useStockSiteWork', () => ({ useWorkOrderMaterialCompletion: () => h.completion }));

vi.mock('@/src/hooks/useOrgName', () => ({
  useOrgName: () => h.orgName,
}));

import DeliveryNotePrintPage from './DeliveryNotePrint';

// The shipped runtime registers this plugin at boot; the test instance does not, so attach it here.
orgTermsPlugin.init(i18nextRuntime);
i18nextRuntime.addResourceBundle('en', 'materialRequests', mrEn, true, true);

const mockApprovedRequest = {
  id: 'mrq-1',
  number: 'MRQ-2026-0042',
  workOrderId: 'wo-1',
  projectId: 'proj-1',
  toWarehouseId: 'wh-staging',
  neededBy: '2026-11-28',
  note: 'Deliver before 10 AM to Gate 3',
  status: 'approved',
  round: 1,
  createdBy: 'user-1',
  createdAt: '2026-11-21T08:00:00Z',
  submittedAt: '2026-11-21T08:30:00Z',
  transferDocumentId: 'trans-1',
  transferCancelled: false,
  manifestNumber: null as string | null,
  // The names come with the request in its one read (no stock, work order or project list is read).
  workOrder: { wo_number: 'WO-2026-088', title: 'Foundation Piling' },
  project: { name: 'Harbour Logistics Terminal', short_name: null },
  toWarehouse: { code: 'STG-01', name: 'Site Staging Yard' },
  lines: [
    {
      id: 'line-1',
      lineNo: 1,
      itemId: 'item-1',
      quantity: 50,
      planQty: 40,
      priorQty: 0,
      overPlanReason: 'Extra piles required',
      itemCode: 'STEEL-01', itemName: 'Reinforcement Steel 12mm', unitCode: 'bar',
    },
    {
      id: 'line-2',
      lineNo: 2,
      itemId: 'item-2',
      quantity: 100,
      planQty: 100,
      priorQty: 0,
      overPlanReason: null,
      itemCode: 'CEMENT-01', itemName: 'Portland Composite Cement', unitCode: 'bag',
    },
  ],
  steps: [],
  events: [],
};

const renderPage = (requestId = 'mrq-1') =>
  render(
    <MemoryRouter initialEntries={[`/material-requests/${requestId}/delivery-note`]}>
      <ToastProvider>
        <Routes>
          <Route path="/material-requests/:requestId/delivery-note" element={<DeliveryNotePrintPage />} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );

describe('DeliveryNotePrintPage (#2687)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setOrgTerms({});
    setOrgRoleNames({});
    h.dnSettings = {
      data: { enabled: true, signatureBlocks: ['Dispatched by', 'Delivered by', 'Received by'] },
      isPending: false,
      isError: false,
    };
    h.req = {
      data: mockApprovedRequest,
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    };
    h.completion = { data: undefined };
  });

  it('AC-3103-06 the delivery note shows its manifest number and the work order balance of each item', () => {
    h.req = { data: { ...mockApprovedRequest, manifestNumber: 'MAN-77' }, isPending: false, isError: false, refetch: vi.fn() };
    h.completion = { data: { rows: [{ itemId: 'item-1', balance: '12' }, { itemId: 'item-2', balance: '0' }] } };
    renderPage();
    expect(screen.getAllByText('Manifest number').length).toBeGreaterThan(0);
    expect(screen.getAllByText('MAN-77').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Work order balance').length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('delivery-note-balance').map((e) => e.textContent)).toEqual(['12', '0']);
  });

  it('AC-3103-06 with no manifest number and no balance read yet, the note shows neither a number nor a figure', () => {
    renderPage();
    expect(screen.queryByText('Manifest number')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('delivery-note-balance').map((e) => e.textContent)).toEqual(['—', '—']);
  });

  it('AC-DNP-003 shows disabled alert when delivery note setting is disabled', () => {
    h.dnSettings = {
      data: { enabled: false, signatureBlocks: [] },
      isPending: false,
      isError: false,
    };

    renderPage();
    expect(screen.getByTestId('delivery-note-disabled-state')).toBeInTheDocument();
    expect(
      screen.getByText(/Delivery note is not enabled or this request is not approved yet/i),
    ).toBeInTheDocument();

    const backBtn = screen.getByRole('button', { name: /Back to request/i });
    fireEvent.click(backBtn);
    expect(h.navigate).toHaveBeenCalledWith('/material-requests/mrq-1');
  });

  it('AC-DNP-003 shows disabled alert when request is in pending status', () => {
    h.req = {
      data: { ...mockApprovedRequest, status: 'pending' },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    };

    renderPage();
    expect(screen.getByTestId('delivery-note-disabled-state')).toBeInTheDocument();
  });

  it('AC-DNP-005 renders approved delivery note with header, line items, and signature blocks', () => {
    renderPage();

    expect(screen.getByTestId('delivery-note-page')).toBeInTheDocument();
    expect(screen.getByText('PT Mega Konstruksi')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Delivery note');
    expect(screen.getByTestId('print-document-number')).toHaveTextContent('MRQ-2026-0042');

    // Metadata
    expect(screen.getByText('WO-2026-088 · Foundation Piling')).toBeInTheDocument();
    expect(screen.getByText('STG-01 · Site Staging Yard')).toBeInTheDocument();
    expect(screen.getByText('Deliver before 10 AM to Gate 3')).toBeInTheDocument();

    // Line items in table
    expect(screen.getByText('STEEL-01')).toBeInTheDocument();
    expect(screen.getByText('Reinforcement Steel 12mm')).toBeInTheDocument();
    expect(screen.getByText('50')).toBeInTheDocument();
    expect(screen.getByText('bar')).toBeInTheDocument();
    expect(screen.getByText('Extra piles required')).toBeInTheDocument();

    expect(screen.getByText('CEMENT-01')).toBeInTheDocument();
    expect(screen.getByText('Portland Composite Cement')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
    expect(screen.getByText('bag')).toBeInTheDocument();

    // Signature blocks
    expect(screen.getByText('Dispatched by')).toBeInTheDocument();
    expect(screen.getByText('Delivered by')).toBeInTheDocument();
    expect(screen.getByText('Received by')).toBeInTheDocument();
  });

  it('AC-TR-010 shows a renamed role on the signature line and the renamed term once in the title', () => {
    setOrgTerms({ en: { deliveryNote: { singular: 'dispatch docket', plural: 'dispatch dockets' } } });
    setOrgRoleNames({ en: { storekeeper: 'Yard keeper' } });
    h.dnSettings = {
      data: { enabled: true, signatureBlocks: ['Storekeeper', 'Received by'] },
      isPending: false,
      isError: false,
    };
    renderPage();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Dispatch docket$/);
    expect(screen.getByText('Yard keeper')).toBeInTheDocument();
    expect(screen.queryByText('Storekeeper')).not.toBeInTheDocument();
    expect(screen.getByText('Received by')).toBeInTheDocument();
  });

  it('AC-DNP-004 updates document title when organization terminology is overridden', () => {
    setOrgTerms({
      en: {
        deliveryNote: { singular: 'dispatch docket', plural: 'dispatch dockets' },
      },
    });

    renderPage();

    // H1 and action bar should reflect the terminology rewrite
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dispatch docket');
    expect(screen.getByText(/Dispatch docket MRQ-2026-0042/i)).toBeInTheDocument();
  });

  it('AC-DNP-008 invokes window.print when print button is clicked', () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

    renderPage();

    const printBtn = screen.getByRole('button', { name: 'Print' });
    fireEvent.click(printBtn);

    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();
  });
});
