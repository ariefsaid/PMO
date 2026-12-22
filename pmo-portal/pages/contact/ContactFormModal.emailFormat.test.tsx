import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { ContactFormModal } from './ContactFormModal';

describe('contact form: a wrongly written email', () => {
  it('keeps Create on; a press shows the message at the field, focuses it and sends nothing', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<ContactFormModal contact={null} ownership="pmo" companyOptions={[{ value: 'c1', label: 'Acme' }]} lockedCompanyId="c1" lockedCompanyLabel="Acme"
      onClose={() => {}} onCreate={onCreate} onError={() => {}} />);
    // Let the dialog finish its own opening focus (one frame) before the press.
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: 'Jane Doe' } });
    const email = screen.getByLabelText('Email');
    fireEvent.change(email, { target: { value: 'not-an-email' } });
    const create = screen.getByRole('button', { name: 'Create contact' });
    expect(create).toBeEnabled();
    fireEvent.click(create);
    expect(onCreate).not.toHaveBeenCalled();
    expect(await screen.findAllByText('Enter an email address like name@example.com.')).not.toHaveLength(0);
    await waitFor(() => expect(email).toHaveFocus());
  });
});
