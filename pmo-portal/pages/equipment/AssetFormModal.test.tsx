/** AC-EQM-002 (unit layer): one form adds an owned or a rented machine (rental fields on the same form) and edits a machine. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { pickOption } from '@/src/test/pickCombobox';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ create: vi.fn(), createRented: vi.fn(), update: vi.fn(), org: { data: { currency: 'IDR', timezone: 'UTC' } as { currency: string; timezone: string } | undefined, isPlaceholderData: false, isError: false, refetch: vi.fn() } }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => h.org }));
vi.mock('@/src/hooks/useEquipment', () => ({
  useCreateAsset: () => ({ mutateAsync: h.create, isPending: false }),
  useCreateRentedAsset: () => ({ mutateAsync: h.createRented, isPending: false }),
  useUpdateAsset: () => ({ mutateAsync: h.update, isPending: false }),
}));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [{ id: 'v1', name: 'Rental Co' }] }) }));

import { AssetFormModal } from './AssetFormModal';

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
const open = (props: Partial<React.ComponentProps<typeof AssetFormModal>> = {}) => {
  const onClose = vi.fn();
  render(<MemoryRouter><ToastProvider><AssetFormModal onClose={onClose} {...props} /><Where /></ToastProvider></MemoryRouter>);
  return onClose;
};

beforeEach(() => { h.org = { data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }; h.create = vi.fn().mockResolvedValue({}); h.createRented = vi.fn().mockResolvedValue('a9'); h.update = vi.fn().mockResolvedValue(undefined); });

describe('asset form', () => {
  it('AC-EQM-002 an owned machine is created without any rental field', async () => {
    open();
    expect(screen.queryByLabelText('Vendor')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^Code/), 'EX-1');
    await userEvent.type(screen.getByLabelText(/^Name/), 'Excavator');
    await userEvent.click(screen.getByRole('button', { name: 'Create asset' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith({ code: 'EX-1', name: 'Excavator', default_unit: 'hours' }));
    expect(h.createRented).not.toHaveBeenCalled();
  });

  it('#3854 the new unit opens after it is saved', async () => {
    h.create.mockResolvedValue({ id: 'new-1' });
    open();
    await userEvent.type(screen.getByLabelText(/^Code/), 'EX-2');
    await userEvent.type(screen.getByLabelText(/^Name/), 'Loader');
    await userEvent.click(screen.getByRole('button', { name: 'Create asset' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/equipment/assets/new-1'));
  });

  it('#3854 an edited machine does not leave the list', async () => {
    const onClose = open({ asset: { id: 'a1', code: 'EX-1', name: 'Excavator', default_unit: 'hours' } as never });
    await userEvent.type(screen.getByLabelText(/^Name/), ' 20t');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/);
  });

  it('AC-EQM-002 a rented machine takes vendor, rate and start on the same form and is saved in one step', async () => {
    open();
    await userEvent.type(screen.getByLabelText(/^Code/), 'CR-7');
    await userEvent.type(screen.getByLabelText(/^Name/), 'Crane');
    await userEvent.selectOptions(screen.getByLabelText('Owned or rented'), 'rented');
    await pickOption(screen.getByRole('combobox', { name: /Vendor/ }), /Rental Co/);
    await userEvent.type(screen.getByRole('textbox', { name: /^Rate/ }), '1500000');
    await userEvent.type(screen.getByLabelText(/Rental start/), '2 Nov 2026');
    await userEvent.tab();
    await userEvent.click(screen.getByRole('button', { name: 'Create asset' }));
    await waitFor(() => expect(h.createRented).toHaveBeenCalledWith(expect.objectContaining({
      code: 'CR-7', name: 'Crane', vendor_id: 'v1', rate: '1500000', basis: 'day', currency: 'IDR', rented_from: '2026-11-02', rented_to: null,
    })));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/equipment/assets/a9')); // #3854
    expect(h.create).not.toHaveBeenCalled();
  });

  it('AC-EQM-002 a rented machine without a rate or start is refused with a sentence, nothing is sent', async () => {
    open();
    await userEvent.type(screen.getByLabelText(/^Code/), 'CR-8');
    await userEvent.type(screen.getByLabelText(/^Name/), 'Crane 2');
    await userEvent.selectOptions(screen.getByLabelText('Owned or rented'), 'rented');
    await userEvent.click(screen.getByRole('button', { name: 'Create asset' }));
    expect(await screen.findByText('Choose the vendor the machine is rented from.')).toBeInTheDocument();
    expect(h.createRented).not.toHaveBeenCalled();
  });

  it('AC-WOEQ-007 an existing machine records the client reference and pass status with the rest of the unit', async () => {
    const asset = { id: 'a1', code: 'EX-1', name: 'Excavator', default_unit: 'hours', client_ref: 'CL-77', client_pass_status: 'approved' } as never;
    open({ asset });
    expect(screen.getByLabelText(/Client reference/)).toHaveValue('CL-77');
    expect(screen.getByLabelText('Client pass')).toHaveValue('approved');
    await userEvent.selectOptions(screen.getByLabelText('Client pass'), 'pending');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledWith({ id: 'a1', patch: expect.objectContaining({ client_ref: 'CL-77', client_pass_status: 'pending' }) }));
  });

  it('AC-WOEQ-007 a new machine has no client facts yet: the fields belong to an existing unit', () => {
    open();
    expect(screen.queryByLabelText(/Client reference/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Client pass')).not.toBeInTheDocument();
  });

  it('AC-EQM-002 an existing machine is edited (code, name, unit) and points to its page for rental terms', async () => {
    const asset = { id: 'a1', code: 'EX-1', name: 'Excavator', default_unit: 'hours' } as never;
    open({ asset });
    expect(screen.getByRole('link', { name: 'Open the equipment page' })).toHaveAttribute('href', '/equipment/assets/a1');
    await userEvent.clear(screen.getByLabelText(/^Name/));
    await userEvent.type(screen.getByLabelText(/^Name/), 'Excavator 20t');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledWith({ id: 'a1', patch: expect.objectContaining({ code: 'EX-1', name: 'Excavator 20t', default_unit: 'hours' }) }));
  });
});

describe('rented machine currency (#3561)', () => {
  const fillRented = async () => {
    await userEvent.type(screen.getByLabelText(/^Code/), 'CR-9');
    await userEvent.type(screen.getByLabelText(/^Name/), 'Crane 9');
    await userEvent.selectOptions(screen.getByLabelText('Owned or rented'), 'rented');
    await pickOption(screen.getByLabelText(/Vendor/), 'Rental Co');
    await userEvent.type(screen.getByRole('textbox', { name: /^Rate/ }), '1500000');
    await userEvent.type(screen.getByLabelText(/Rental start/), '2 Nov 2026');
    await userEvent.tab();
  };
  it('the currency is a fixed unit from the organisation, not a text box', async () => {
    open();
    await userEvent.selectOptions(screen.getByLabelText('Owned or rented'), 'rented');
    expect(screen.queryByRole('textbox', { name: 'Currency' })).not.toBeInTheDocument();
    expect(screen.getByText('IDR')).toBeInTheDocument();
  });
  it('while the organisation currency loads, nothing is saved and no fallback is written', async () => {
    h.org = { ...h.org, data: undefined };
    open();
    await fillRented();
    expect(screen.getByRole('button', { name: 'Create asset' })).toBeDisabled();
    expect(h.createRented).not.toHaveBeenCalled();
  });
  it('a foreign rental is a deliberate choice and is saved with that currency', async () => {
    open();
    await fillRented();
    await userEvent.click(screen.getByRole('button', { name: 'Rented in another currency' }));
    expect(screen.getByRole('button', { name: 'Create asset' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'USD');
    await userEvent.click(screen.getByRole('button', { name: 'Create asset' }));
    await waitFor(() => expect(h.createRented).toHaveBeenCalledWith(expect.objectContaining({ rate: '1500000', currency: 'USD' })));
  });
});
