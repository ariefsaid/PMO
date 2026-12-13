import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TextArea } from './TextArea';

describe('TextArea', () => {
  it('connects its label to the control and reports edits', async () => {
    const onChange = vi.fn();
    render(<TextArea label="Approval note (optional)" value="" onChange={onChange} rows={2} data-testid="note" />);
    const control = screen.getByRole('textbox', { name: 'Approval note (optional)' });
    expect(control).toBe(screen.getByTestId('note'));
    expect(control).toHaveAttribute('rows', '2');
    await userEvent.type(control, 'A');
    expect(onChange).toHaveBeenCalledWith('A');
  });
});
