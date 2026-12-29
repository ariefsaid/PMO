/** #3859: the order step. The supplier is chosen in the same dialog that records the order. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

const vendors = vi.hoisted(() => ({
  query: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
}));
vi.mock('@/src/hooks/useFkOptions', () => ({ useVendorOptions: () => vendors.query }));

import { RecordOrderDialog, type RecordOrderDialogProps } from './RecordOrderDialog';

const LIST = [
  { value: 'v-1', label: 'Harbor Electric Supply', code: 'HES-014', address: 'Metro City' },
  { value: 'v-2', label: 'Harbor Electric Wholesale', code: 'HEW-031', address: 'Port Town' },
  { value: 'v-3', label: 'Toko Baja' },
];
const PURCHASE = {
  id: 'p-1', title: 'Cable tray', code: 'PROC-1', pr_number: 'PR-0318', total_value: 12000, currency: 'USD',
  vendor_id: null, vendor: null, items: [{}, {}, {}, {}],
};
const setup = (over: Partial<RecordOrderDialogProps> = {}, purchase: object = {}) => {
  const props = {
    procurement: { ...PURCHASE, ...purchase }, title: 'Record order', canChooseSupplier: true, supplierSaved: false,
    loading: false, error: null, onCancel: vi.fn(), onConfirm: vi.fn(), ...over,
  } as unknown as RecordOrderDialogProps & { onConfirm: ReturnType<typeof vi.fn>; onCancel: ReturnType<typeof vi.fn> };
  const view = render(<RecordOrderDialog {...props} />);
  return { props, view, dialog: within(screen.getByRole('dialog', { name: 'Record order' })) };
};
const choose = async (name: RegExp) => {
  fireEvent.click(screen.getByRole('combobox', { name: 'Supplier (required)' }));
  fireEvent.click(await screen.findByRole('option', { name }));
};

beforeEach(() => {
  vendors.query = { data: LIST, isPending: false, isError: false, refetch: vi.fn() };
});

describe('RecordOrderDialog', () => {
  it('without a supplier: names the purchase, asks for the supplier and keeps Record order dimmed', () => {
    const { props, dialog } = setup();
    expect(dialog.getByText('Cable tray · PR-0318 · 4 lines')).toBeInTheDocument();
    expect(dialog.getByText('An order needs its supplier. Choose it, then record the order.')).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Record order' })).toBeDisabled();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(props.onCancel).toHaveBeenCalledOnce();
    expect(props.onConfirm).not.toHaveBeenCalled();
  });

  it('finds a supplier by its code and tells similar names apart by code and address', async () => {
    setup();
    fireEvent.click(screen.getByRole('combobox', { name: 'Supplier (required)' }));
    expect(await screen.findByRole('option', { name: /Harbor Electric Supply.*HES-014 · Metro City/ })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: /search/i }), { target: { value: 'hew-031' } });
    expect(await screen.findByRole('option', { name: /Harbor Electric Wholesale/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Harbor Electric Supply/ })).not.toBeInTheDocument();
  });

  it('with one chosen: names the amount and the supplier, and hands the choice over', async () => {
    const { props, dialog } = setup();
    await choose(/Harbor Electric Supply/);
    expect(dialog.getByText(/^Order \$12,000(\.00)? from Harbor Electric Supply\. This records the order\. It does not send it to the supplier\.$/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Supplier (required)' })).toHaveTextContent('HES-014');
    fireEvent.click(dialog.getByRole('button', { name: 'Record order' }));
    expect(props.onConfirm).toHaveBeenCalledWith('v-1');
  });

  it('with a supplier already on the purchase: shows it without a picker and sets nothing', () => {
    const { props, dialog } = setup({}, { vendor_id: 'v-1', vendor: { name: 'Harbor Electric Supply' } });
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(dialog.getByText('This purchase already has its supplier.')).toBeInTheDocument();
    expect(dialog.getByText('HES-014')).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Record order' }));
    expect(props.onConfirm).toHaveBeenCalledWith(null);
  });

  it('after the supplier was saved but the order failed: shows the reason, and a retry only records the order', async () => {
    const { props, view, dialog } = setup();
    await choose(/Toko Baja/);
    view.rerender(<RecordOrderDialog {...props} supplierSaved error="The order was refused." />);
    expect(dialog.getByRole('alert')).toHaveTextContent('The order was refused.');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Record order' }));
    expect(props.onConfirm).toHaveBeenCalledWith(null);
  });

  it('a viewer who may not choose a supplier reads why in place of the picker', () => {
    const { dialog } = setup({ canChooseSupplier: false });
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(dialog.getByText(/An order needs its supplier\. You cannot choose it/)).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Record order' })).toBeDisabled();
  });

  it('when the list cannot load: says so and tries again', () => {
    vendors.query = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    const { dialog } = setup();
    expect(dialog.getByText(/Suppliers could not be loaded/)).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Try again' }));
    expect(vendors.query.refetch).toHaveBeenCalledOnce();
  });
});
