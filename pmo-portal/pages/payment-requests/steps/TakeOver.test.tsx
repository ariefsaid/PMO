import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ takeOver: vi.fn(), linkOrder: vi.fn(), me: 'u-me', role: 'Finance', orders: [] as unknown[], asked: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.me, org_id: 'o' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string) => action === 'manage' && h.role === 'Admin' }));
vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => ({ data: undefined }), useProjectProcurements: (id: string) => { h.asked(id); return { data: h.orders, isPending: false, isError: false, refetch: vi.fn() }; } }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({ usePaymentRequestMutations: () => ({ takeOver: { mutateAsync: h.takeOver, isPending: false }, linkOrder: { mutateAsync: h.linkOrder, isPending: false } }) }));
import { TakeOver } from './TakeOver';
import { LinkOrder } from './LinkOrder';
import { detailOf, step } from './testDetail';
import { draw } from './testWrap';

beforeEach(() => { vi.clearAllMocks(); h.me = 'u-me'; h.role = 'Finance'; h.takeOver.mockResolvedValue({}); h.linkOrder.mockResolvedValue({}); h.orders = []; });

describe('TakeOver', () => {
  it('lets Finance take over the returned request of a person who left', async () => {
    draw(<TakeOver detail={detailOf({ request: { status: 'returned' }, may: { take_over: true } })} />);
    expect(screen.getByText('Ada Requester is no longer active')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Take over' }));
    expect(h.takeOver).toHaveBeenCalledWith('r1');
  });
  it('shows nothing when no message applies', () => {
    const { container } = draw(<TakeOver detail={detailOf()} />);
    expect(container).toBeEmptyDOMElement();
  });
  it('tells a person who finished both checks that another person approves', () => {
    const mine = { decided_by: 'u-me', decided_at: '2026-11-04T02:00:00Z' };
    draw(<TakeOver detail={detailOf({ steps: [step('documents', 'done', mine), step('tax', 'done', mine), step('finance', 'waiting')] })} />);
    expect(screen.getByText('Another person must give the Finance approval')).toBeInTheDocument();
  });
  it('a request without another approver says so, and an Admin can open the step settings', () => {
    const stuck = detailOf({ stuck: true, steps: [step('finance', 'waiting')] });
    const { unmount } = draw(<TakeOver detail={stuck} />);
    expect(screen.getByText('This request waits for another approver')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    unmount();
    h.role = 'Admin';
    draw(<TakeOver detail={stuck} />);
    expect(screen.getByRole('link', { name: 'Open step settings' })).toHaveAttribute('href', '/administration/setup-workflows#payment-request-steps');
  });
});

const order = (id: string, over = {}) => ({ id, title: `Order ${id}`, code: `C-${id}`, status: 'Ordered', vendor_id: 'v1', project_id: 'p1', ...over });
const linkable = (request = {}) => detailOf({ request: { purchase_made_by_request: true, ...request }, steps: [step('finance', 'waiting')], may: { link_order: true, decide_step_id: 's-finance' } });

describe('LinkOrder', () => {
  it('is absent when the request came from an order', () => {
    const { container } = draw(<LinkOrder detail={detailOf({ may: { decide_step_id: 's-finance' }, steps: [step('finance', 'waiting')] })} />);
    expect(container).toBeEmptyDOMElement();
  });
  it('reads the orders only after the window opens, and offers the approved orders of the same supplier and project', async () => {
    h.orders = [order('a'), order('b', { vendor_id: 'v2' }), order('c', { project_id: 'p2' }), order('d', { status: 'Requested' }), order('pr1')];
    draw(<LinkOrder detail={linkable()} />);
    expect(screen.getByText('No order')).toBeInTheDocument();
    expect(h.asked).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Link to an order' }));
    await userEvent.click(await screen.findByRole('combobox', { name: /Order/ }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual([expect.stringContaining('Order a')]);
    await userEvent.click(screen.getByRole('option'));
    await userEvent.click(screen.getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(h.linkOrder).toHaveBeenCalledWith({ id: 'r1', procurementId: 'a' }));
  });
  it('a supplier without a record comes first', () => {
    draw(<LinkOrder detail={linkable({ supplier_id: null, supplier_name: null, new_supplier_name: 'New Crane' })} />);
    expect(screen.getByText('Not registered')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Register or choose' })).toHaveAttribute('href', '/procurement/pr1');
    expect(screen.queryByRole('button', { name: 'Link to an order' })).not.toBeInTheDocument();
  });
});
