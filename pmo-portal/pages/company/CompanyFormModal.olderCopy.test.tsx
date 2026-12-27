import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import type { CompanyListRow } from '@/src/lib/db/companies';
import { CompanyFormModal } from './CompanyFormModal';

// #3797 REQ-01/REQ-02: the form hands the row it opened to the save, and a refused older copy keeps the typed values.
const company = { id: 'c1', name: 'Cascade Port Authority', short_name: 'Cascade', type: 'Client', client_number_segment: 'RIS',
  vendor_code: null, address: null, payment_terms_days: null, supply_risk_status: null } as unknown as CompanyListRow;
const show = (onUpdate: React.ComponentProps<typeof CompanyFormModal>['onUpdate'], onClose = vi.fn()) =>
  render(<MemoryRouter><ToastProvider><CompanyFormModal company={company} ownership="pmo" onClose={onClose} onUpdate={onUpdate} onError={vi.fn()} /></ToastProvider></MemoryRouter>);

describe('CompanyFormModal — older copy', () => {
  it('sends the row it opened with the save', async () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    show(onUpdate);
    await userEvent.click(screen.getByRole('button', { name: /^Save company$/i }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate.mock.calls[0][3]).toEqual(company);
  });

  it('a refused older copy says the record changed, keeps the typed name and offers Reload', async () => {
    const onClose = vi.fn();
    show(vi.fn().mockRejectedValue(new AppError('SAV_CHANGED: this record changed since it was opened', 'SAV02')), onClose);
    const name = screen.getByLabelText(/^company name/i);
    fireEvent.change(name, { target: { value: 'Cascade Port Authority Ltd' } });
    await userEvent.click(screen.getByRole('button', { name: /^Save company$/i }));
    expect(await screen.findAllByText(/changed since you opened it/i)).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: /reload/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/^company name/i)).toHaveValue('Cascade Port Authority Ltd');
    expect(onClose).not.toHaveBeenCalled();
  });
});
