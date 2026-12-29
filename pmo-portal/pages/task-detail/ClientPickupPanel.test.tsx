import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '@/src/lib/i18n';

const h = vi.hoisted(() => ({ request: undefined as unknown, asked: [] as unknown[][] }));
vi.mock('@/src/hooks/useClientRequisitions', () => ({ usePickupTaskRequisition: (...a: unknown[]) => { h.asked.push(a); return { data: h.request }; } }));

import { ClientPickupPanel } from './ClientPickupPanel';

const show = () => render(<MemoryRouter><ClientPickupPanel taskId="t1" workOrderId="wo1" /></MemoryRouter>);
beforeEach(async () => { await i18n.changeLanguage('en'); h.asked.length = 0; });

describe('#3853 the client material request on its pickup task', () => {
  it('names the request, its state and where the material goes, and opens that request', () => {
    h.request = { id: 'r1', number: 'CSR-1', workOrderId: 'wo1', clientReference: 'K-77', status: 'open' };
    show();
    const panel = screen.getByRole('region', { name: 'Client material request' });
    expect(panel).toHaveTextContent('CSR-1');
    expect(panel).toHaveTextContent('Client reference K-77');
    expect(panel).toHaveTextContent('Open');
    expect(panel).toHaveTextContent('Collected from the client, received at the project warehouse');
    expect(screen.getByRole('link', { name: 'Open request' })).toHaveAttribute('href', '/work-orders/wo1/material?csr=r1');
    expect(h.asked[0]).toEqual(['t1', 'wo1']);
  });

  it('a cancelled request still opens and says it is cancelled', () => {
    h.request = { id: 'r1', number: 'CSR-1', workOrderId: 'wo1', clientReference: null, status: 'cancelled' };
    show();
    expect(screen.getByText('Cancelled')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open request' })).toBeInTheDocument();
    expect(screen.queryByText(/Client reference/)).toBeNull();
  });

  it.each([['another task', null], ['a read still running or failed', undefined]])('shows nothing for %s', (_n, data) => {
    h.request = data;
    show();
    expect(screen.queryByRole('region')).toBeNull();
  });
});
