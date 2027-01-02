import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FormDialog } from './FormDialog';

describe('FormDialog', () => {
  it('renders the title, body and footer', () => {
    render(<FormDialog title="Example" onClose={vi.fn()} footer="Done">Body</FormDialog>);
    expect(screen.getByRole('dialog', { name: 'Example' })).toHaveTextContent('Body');
    expect(screen.getByText('Done')).toBeInTheDocument();
  });
});
