import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import type { ContactRow } from '@/src/lib/db/contacts';
import { ContactFormModal } from './ContactFormModal';

// #3797 REQ-01/REQ-02 for the contact form.
const contact = { id: 'ct1', company_id: 'c1', full_name: 'Jane Doe', title: 'Buyer', email: 'jane@example.com', phone: '555', notes: null } as unknown as ContactRow;
const show = (onUpdate: React.ComponentProps<typeof ContactFormModal>['onUpdate'], onClose = vi.fn()) =>
  render(<MemoryRouter><ToastProvider><ContactFormModal contact={contact} ownership="pmo" companyOptions={[{ value: 'c1', label: 'Acme' }]} onClose={onClose} onUpdate={onUpdate} onError={vi.fn()} /></ToastProvider></MemoryRouter>);

describe('ContactFormModal — older copy', () => {
  it('sends the contact it opened with the save', async () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    show(onUpdate);
    await userEvent.click(screen.getByRole('button', { name: /save contact/i }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate.mock.calls[0][2]).toEqual(contact);
  });

  it('a refused older copy says the record changed, keeps the typed phone and offers Reload', async () => {
    const onClose = vi.fn();
    show(vi.fn().mockRejectedValue(new AppError('SAV_CHANGED: this record changed since it was opened', 'SAV02')), onClose);
    fireEvent.change(screen.getByLabelText(/phone/i), { target: { value: '999' } });
    await userEvent.click(screen.getByRole('button', { name: /save contact/i }));
    expect(await screen.findAllByText(/changed since you opened it/i)).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: /reload/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/phone/i)).toHaveValue('999');
    expect(onClose).not.toHaveBeenCalled();
  });
});
