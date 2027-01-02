import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ role: 'Finance', on: true }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: h.on }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never) => can(action, entity, { realRole: h.role } as never) };
});
import { StepEntryProvider, useSharePaymentBill } from '../steps/stepEntry';
import { PaidBillReference, PurchaseReference } from './PurchaseReference';

const references = [{ entity_type: 'bill' as const, entity_id: 'b1', reference: 'GL-1' }];
const show = (entityId: string, purchase: { accounting_references?: typeof references } = { accounting_references: references }) =>
  render(<QueryClientProvider client={new QueryClient()}><PurchaseReference purchase={purchase} entity="bill" entityId={entityId} /></QueryClientProvider>);
beforeEach(() => { h.role = 'Finance'; h.on = true; });

describe('the accounting reference of a record of a purchase', () => {
  it('S4-1 Finance sees the stored reference and may change it, or adds the missing one', () => {
    const { unmount } = show('b1');
    expect(screen.getByText('GL-1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change' })).toBeInTheDocument();
    unmount();
    show('b2');
    expect(screen.getByRole('button', { name: 'Add a reference' })).toBeInTheDocument();
  });

  it('S4-1 another reader sees a stored reference as text, and nothing where there is none', () => {
    h.role = 'Project Manager';
    const { container, unmount } = show('b1');
    expect(container).toHaveTextContent('GL-1');
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    expect(show('b2').container).toBeEmptyDOMElement();
  });

  it.each([['while payment requests are off', false, { accounting_references: references }], ['for a purchase that was not read with its references', true, {}]])('shows nothing %s', (_when, on, purchase) => {
    h.on = on;
    expect(show('b1', purchase).container).toBeEmptyDOMElement();
  });
});

describe('the accounting reference in the window that records a payment', () => {
  const Form = ({ bill }: { bill: string }) => { useSharePaymentBill('p1', bill); return null; };
  const open = (bill: string | null, invoiceId: string | null) => render(<QueryClientProvider client={new QueryClient()}>
    <StepEntryProvider><PaidBillReference purchase={{ id: 'p1', accounting_references: references }} invoiceId={invoiceId} />{bill !== null && <Form bill={bill} />}</StepEntryProvider>
  </QueryClientProvider>).container;

  it('S4-1 shows the reference of the invoice that the form pays', () => {
    expect(open('b1', null)).toHaveTextContent('GL-1');
  });
  it('S4-1 the choice in the form wins over the only invoice', () => {
    expect(open('b2', 'b1')).not.toHaveTextContent('GL-1');
  });
  it('S4-1 shows nothing while the form names no invoice', () => {
    expect(open('', 'b1')).toBeEmptyDOMElement();
  });
});
