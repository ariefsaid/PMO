import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';

const h = vi.hoisted(() => ({ toReceive: vi.fn(), enabled: vi.fn(), keeper: false, allow: true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1', role: 'Finance' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.allow }));
vi.mock('@/src/hooks/useStock', () => ({ useMyStockLocations: () => ({ keepsAny: h.keeper, isPending: false }) }));
vi.mock('@/src/lib/repositories/orderReceiving', () => ({ orderReceivingRepository: { toReceive: h.toReceive, enabled: h.enabled } }));

import { OrdersToReceiveCard } from './OrdersToReceiveCard';

const order = (n: number) => ({ id: `po-${n}`, number: `PO-${n}`, title: `Pipe fittings ${n}`, project_name: `Project ${n}`, supplier_name: 'Supplier X' });
const renderCard = (listEnabled = true) => render(<MemoryRouter><OrdersToReceiveCard listEnabled={listEnabled} /></MemoryRouter>);

beforeEach(() => { h.enabled.mockResolvedValue(true); h.toReceive.mockResolvedValue({ rows: [order(1), order(2)], total: 7 }); h.keeper = false; h.allow = true; });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the Purchase orders to receive block on the Finance hub', () => {
  it('lists the orders with a count, a Receive button for a login that may post, and the footer links', async () => {
    renderCard();
    const card = await screen.findByTestId('finance-hub-to-receive');
    expect(await within(card).findByText('Purchase orders to receive (7)')).toBeInTheDocument();
    expect(within(card).getByText('PO-1 · Pipe fittings 1')).toBeInTheDocument();
    expect(within(card).getByText('Supplier X · Project 1')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Receive PO-1' })).toHaveAttribute('href', '/stock/new/receive?order=po-1');
    expect(within(card).getByText('Showing 2 of 7')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Open receiving' })).toHaveAttribute('href', '/stock/new/receive');
  });

  it('shows Open instead of Receive for a login that may not post a receipt', async () => {
    h.allow = false;
    renderCard();
    const link = await screen.findByRole('link', { name: 'Open PO-1' });
    expect(link).toHaveTextContent('Open');
    expect(screen.queryByRole('link', { name: 'Receive PO-1' })).not.toBeInTheDocument();
  });

  it('says nothing is waiting when receiving is on and no order has quantity left', async () => {
    h.toReceive.mockResolvedValue({ rows: [], total: 0 });
    renderCard();
    expect(await screen.findByText('Nothing is waiting to be received.')).toBeInTheDocument();
  });

  it('draws nothing, and offers no retry, when the read refuses the login', async () => {
    h.toReceive.mockRejectedValue(Object.assign(new Error('refused'), { code: '42501' }));
    renderCard();
    await vi.waitFor(() => expect(h.toReceive).toHaveBeenCalled());
    await vi.waitFor(() => expect(screen.queryByTestId('finance-hub-to-receive')).not.toBeInTheDocument());
    expect(screen.queryByText('Nothing is waiting to be received.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Try again|Retry/ })).not.toBeInTheDocument();
  });

  it('draws nothing when order receiving is off and never asks for the list', async () => {
    h.enabled.mockResolvedValue(false);
    renderCard();
    await vi.waitFor(() => expect(h.enabled).toHaveBeenCalled());
    await vi.waitFor(() => expect(screen.queryByTestId('finance-hub-to-receive')).not.toBeInTheDocument());
    expect(h.toReceive).not.toHaveBeenCalled();
  });

  it('reads the receiving switch at once but the list only when the page has painted', async () => {
    renderCard(false);
    expect(screen.getByTestId('finance-hub-to-receive')).toBeInTheDocument();
    await vi.waitFor(() => expect(h.enabled).toHaveBeenCalled());
    expect(h.toReceive).not.toHaveBeenCalled();
  });

  it('shows its own error with Retry when the receiving switch cannot be read, and retries the switch', async () => {
    h.enabled.mockRejectedValueOnce(new Error('down'));
    renderCard();
    expect(await screen.findByText(/Purchase orders to receive could not be loaded/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: /Retry|Try again/ }));
    expect(await screen.findByText('PO-1 · Pipe fittings 1')).toBeInTheDocument();
    expect(h.enabled).toHaveBeenCalledTimes(2);
  });

  it('says it could not load, with Try again, when the read fails', async () => {
    h.toReceive.mockRejectedValue(new Error('down'));
    renderCard();
    expect(await screen.findByText(/Purchase orders to receive could not be loaded/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try again|Retry/ })).toBeInTheDocument();
  });
});
