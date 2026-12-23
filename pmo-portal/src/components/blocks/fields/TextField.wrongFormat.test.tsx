import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { TextField } from './TextField';

const Form = ({ type, onSubmit }: { type: string; onSubmit: () => void }) => {
  const [value, setValue] = React.useState('');
  return (
    <EntityFormModal open title="Connect" submitLabel="Save" onSubmit={(e) => { e.preventDefault(); onSubmit(); }} onClose={() => {}}>
      <TextField id="address" label="Address" type={type} value={value} onChange={setValue} />
    </EntityFormModal>
  );
};

describe('TextField in a pop-up form', () => {
  it.each([
    ['email', 'someone', 'someone@example.com', /Enter a valid email address/],
    ['url', 'example', 'https://example.com', /Enter a full web address/],
  ])('says a wrong %s at the field, sends nothing, and clears the message on a change', (type, wrong, right, message) => {
    const onSubmit = vi.fn();
    render(<Form type={type} onSubmit={onSubmit} />);
    const field = screen.getByLabelText('Address');
    fireEvent.change(field, { target: { value: wrong } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: right } });
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
