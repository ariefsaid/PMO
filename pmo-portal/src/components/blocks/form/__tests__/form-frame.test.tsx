import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FieldError, FormGrid, FormSection } from '../index';

describe('form frame', () => {
  it('keeps the field group and inline error accessible', () => {
    render(<FormSection legend="Details"><FormGrid><FieldError id="error">Required</FieldError></FormGrid></FormSection>);
    expect(screen.getByRole('group', { name: 'Details' })).toContainElement(screen.getByRole('alert'));
    expect(screen.getByRole('alert')).toHaveAttribute('id', 'error');
  });

  it('keeps a named editable group inside its shared frame', () => {
    render(<FormSection framed aria-label="Stage 1"><label>Stage name<input defaultValue="Delivery" /></label></FormSection>);
    const group = screen.getByRole('group', { name: 'Stage 1' });
    expect(group).toContainElement(screen.getByRole('textbox', { name: 'Stage name' }));
    expect(group).toHaveClass('rounded-md', 'border', 'p-3');
  });

});
