import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import type { PurchasePaymentRequest } from '@/src/lib/db/procurementLifecycle';
import { PurchaseRequests } from './PurchaseRequests';

it('names each open step of a request, as the request list does', () => {
  const request = { id: 'r1', number: 'PR-1', status: 'waiting', handling: 'normal', description: 'Crane', amount: 100, tax_amount: 11, tax_treatment: 'exclusive', currency: 'USD', created_at: '2026-11-03T00:00:00Z',
    steps: [{ step: 'project', status: 'done' }, { step: 'documents', status: 'waiting' }, { step: 'tax', status: 'waiting' }] } as PurchasePaymentRequest;
  render(<MemoryRouter><PurchaseRequests requests={[request]} opensLater={false} /></MemoryRouter>);
  expect(screen.getByText('documents')).toBeInTheDocument();
  expect(screen.getByText('tax')).toBeInTheDocument();
  expect(screen.queryByText('Checked by Finance')).toBeNull();
  expect(screen.getByText('$111')).toBeInTheDocument();
});

it('says once that a request is a draft', () => {
  const draft = { id: 'r2', number: null, status: 'draft', handling: 'normal', description: 'Crane', amount: 100, tax_amount: 0, tax_treatment: 'exclusive', currency: 'USD', created_at: '2026-11-03T00:00:00Z', steps: [] } as unknown as PurchasePaymentRequest;
  render(<MemoryRouter><PurchaseRequests requests={[draft]} opensLater={false} /></MemoryRouter>);
  expect(screen.getAllByText(/^draft$/i)).toHaveLength(1);
});
