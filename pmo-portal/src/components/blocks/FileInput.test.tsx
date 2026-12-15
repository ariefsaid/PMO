import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FileInput } from './FileInput';

describe('FileInput', () => {
  it('lets a caller supply its own chooser label and file summary', async () => {
    const changed = vi.fn();
    render(<FileInput aria-label="Opening file" chooseLabel="Change file" hideFileName onChange={changed} />);
    const input = screen.getByLabelText('Opening file');
    expect(screen.getByRole('button', { name: 'Change file' })).toBeInTheDocument();
    expect(screen.queryByText('No file chosen')).not.toBeInTheDocument();
    await userEvent.upload(input, new File(['data'], 'history.xlsx'));
    expect(changed).toHaveBeenCalledOnce();
    expect(screen.queryByText('history.xlsx')).not.toBeInTheDocument();
  });

  it('keeps the labelled file, accepted types, change event and chosen name', async () => {
    const onChange = vi.fn();
    render(<><label htmlFor="proof">Proof</label><FileInput id="proof" accept="image/png" onChange={onChange} /></>);
    const file = new File(['proof'], 'photo.png', { type: 'image/png' });
    const input = screen.getByLabelText('Proof') as HTMLInputElement;
    await userEvent.upload(input, file);
    expect(input.files?.[0]).toBe(file);
    expect(input).toHaveAttribute('accept', 'image/png');
    expect(screen.getByText('photo.png')).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('does not show a file that the caller rejected and cleared', async () => {
    render(<><label htmlFor="proof">Proof</label><FileInput id="proof" onChange={(event) => { event.currentTarget.value = ''; }} /></>);
    await userEvent.upload(screen.getByLabelText('Proof'), new File(['x'], 'rejected.exe'));
    expect(screen.getByText('No file chosen')).toBeInTheDocument();
    expect(screen.queryByText('rejected.exe')).not.toBeInTheDocument();
  });
});
