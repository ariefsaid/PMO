import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ settings: {} as Record<string, unknown>, refetch: vi.fn() }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }) }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useModuleOn: () => true }));
vi.mock('@/src/hooks/useStockOwnedByErp', () => ({ useStockOwnedByErp: () => false }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOptionalOrgId: () => 'org-1' }));
vi.mock('@/src/hooks/useStock', () => ({ useStockItems: () => ({ data: [] }), useStockWarehouses: () => ({ data: [] }) }));
vi.mock('@/src/lib/repositories/stockReservations', () => ({ stockReservationsRepository: {} }));
vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>();
  return {
    ...actual,
    useQuery: (opts: { queryKey: string[] }) => (opts.queryKey[0] === 'stock-reservation-settings'
      ? { ...h.settings, refetch: h.refetch }
      : { data: [], isPending: false, isError: false, refetch: vi.fn() }),
  };
});

import { RequestBorrowingNotice } from './RequestBorrowingNotice';
import { WorkOrderReservations } from './WorkOrderReservations';

const borrowing = { borrowing: true, lines: [{ borrowedQty: '2' }] } as never;

describe.each([
  ['RequestBorrowingNotice', () => <RequestBorrowingNotice borrowing={borrowing} />],
  ['WorkOrderReservations', () => <WorkOrderReservations workOrderId="wo1" />],
])('%s while the reservation setting is read', (_name, ui) => {
  beforeEach(() => { h.refetch.mockClear(); });

  it('shows a loading line, not nothing', () => {
    h.settings = { data: undefined, isPending: true, isError: false, isFetching: true };
    const { container } = render(ui());
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('says the read failed and offers Retry for that read', async () => {
    h.settings = { data: undefined, isPending: false, isError: true, isFetching: false };
    render(ui());
    expect(screen.getByText('reservations.settingErrorHere')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(h.refetch).toHaveBeenCalledTimes(1);
  });

  it('shows nothing when the setting is read and reservations are off', () => {
    h.settings = { data: { enabled: false }, isPending: false, isError: false };
    const { container } = render(ui());
    expect(container).toBeEmptyDOMElement();
  });
});
