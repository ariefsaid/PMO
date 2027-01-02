import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ decide: vi.fn(), rate: null as unknown }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-me', org_id: 'o' } }) }));
vi.mock('@/src/hooks/useVendorTaxDefault', () => ({ useVendorTaxDefault: () => h.rate }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({ paymentRequestKeys: { all: () => ['payment-requests', 'o'] }, usePaymentRequestMutations: () => ({ decide: { mutateAsync: h.decide } }) }));
import { TaxCheck } from './TaxCheck';
import { StepActions } from './StepActions';
import { detailOf, step } from './testDetail';
import { draw } from './testWrap';

const show = (request = {}) => {
  const detail = detailOf({ request, steps: [step('tax', 'waiting')], may: { decide_step_id: 's-tax' } });
  return draw(<><StepActions detail={detail} /><TaxCheck detail={detail} /></>);
};
const approve = () => screen.getByRole('button', { name: 'Tax checked' });
const amount = () => screen.getByLabelText(/Withheld amount/);

describe('TaxCheck', () => {
  beforeEach(() => { vi.clearAllMocks(); h.decide.mockResolvedValue({}); h.rate = { vatRate: 11, pphType: 'pph23', pphRate: 2 }; });

  it('chooses nothing at the start and names what is missing', () => {
    show();
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(screen.queryByLabelText(/Withheld amount/)).not.toBeInTheDocument();
    expect(approve()).toBeDisabled();
    expect(approve()).toHaveAccessibleDescription('Choose the withheld tax');
  });
  it('suggests the amount from the rate of the supplier on the amount before tax, and computes what is paid', async () => {
    show();
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 23' }));
    expect(amount()).toHaveValue('20');
    expect(amount()).toHaveAccessibleDescription(/2% of IDR.1,000, supplier rate/);
    expect(screen.getByText('Paid to supplier').nextSibling).toHaveTextContent('1,090');
    await userEvent.click(approve());
    await waitFor(() => expect(h.decide).toHaveBeenCalledWith({ stepId: 's-tax', decision: 'approve', seen: 'seen-tax', taxType: 'pph23', taxAmount: 20, comment: null }));
  });
  it('the other tax type starts empty, because the rate of the supplier is not for it', async () => {
    show();
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 4(2)' }));
    expect(amount()).toHaveValue('');
    expect(approve()).toHaveAccessibleDescription('Fill in the withheld amount');
  });
  it('no tax sends no type and no amount', async () => {
    show();
    await userEvent.click(screen.getByRole('radio', { name: 'None' }));
    await userEvent.click(approve());
    await waitFor(() => expect(h.decide).toHaveBeenCalledWith({ stepId: 's-tax', decision: 'approve', seen: 'seen-tax', taxType: null, taxAmount: null, comment: null }));
  });
  it('refuses a tax above the invoice and a tax of zero', async () => {
    show();
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 23' }));
    fireEvent.change(amount(), { target: { value: '1000.01' } });
    expect(screen.getByText('The withheld tax cannot be more than the invoice.')).toBeInTheDocument();
    expect(approve()).toBeDisabled();
    fireEvent.change(amount(), { target: { value: '0' } });
    expect(approve()).toBeDisabled();
  });
  it('takes the tax out of an amount that includes it before it suggests', async () => {
    show({ amount: 1110, tax_treatment: 'inclusive', tax_amount: 110 });
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 23' }));
    expect(amount()).toHaveValue('20');
    expect(screen.getByText('Paid to supplier').nextSibling).toHaveTextContent('1,090');
  });
  it('shows the tax number of the supplier, and only that there is one when the reader may not see it', () => {
    const { unmount } = show({ supplier_tax_number: '01.234.567.8-901.000' });
    expect(screen.getByText('Supplier tax number').nextSibling).toHaveTextContent('01.234.567.8-901.000');
    unmount();
    show({ supplier_tax_number: null });
    expect(screen.getByText('Supplier tax number').nextSibling).toHaveTextContent('On record');
  });
  it('a supplier without a tax number needs a comment', async () => {
    show({ supplier_has_tax_number: false, supplier_tax_number: null });
    expect(screen.getByText('None on record')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'None' }));
    expect(approve()).toHaveAccessibleDescription('Write a comment: this supplier has no tax number');
    await userEvent.type(screen.getByLabelText(/Comment/), 'Number follows');
    await userEvent.click(approve());
    await waitFor(() => expect(h.decide).toHaveBeenCalledWith(expect.objectContaining({ comment: 'Number follows' })));
  });
  it('is absent for a person who holds another step', () => {
    const { container } = draw(<TaxCheck detail={detailOf({ steps: [step('documents', 'waiting')], may: { decide_step_id: 's-documents' } })} />);
    expect(container).toBeEmptyDOMElement();
  });
});
