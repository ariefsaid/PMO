import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SelectField } from './SelectField';

describe('SelectField', () => {
  it('keeps its label and selected value when a native option changes', async () => {
    const Harness = () => {
      const [status, setStatus] = React.useState('received');
      return <SelectField label="Invoice status" required value={status} onChange={setStatus} options={[
        { value: 'received', label: 'Received' },
        { value: 'scheduled', label: 'Scheduled' },
      ]} />;
    };
    render(<Harness />);
    const select = screen.getByRole('combobox', { name: 'Invoice status' });
    expect(select).toHaveAttribute('aria-required', 'true');
    await userEvent.selectOptions(select, 'scheduled');
    expect(select).toHaveValue('scheduled');
  });

  it('keeps the placeholder disabled when a destination is selected', async () => {
    const onChange = vi.fn();
    render(<SelectField label="Administration sections" value="" onChange={onChange} placeholder="Choose a section" options={[{ value: 'people', label: 'People' }]} />);
    const select = screen.getByRole('combobox', { name: 'Administration sections' });
    expect(screen.getByRole('option', { name: 'Choose a section' })).toBeDisabled();
    await userEvent.selectOptions(select, 'people');
    expect(onChange).toHaveBeenCalledWith('people');
  });
});
