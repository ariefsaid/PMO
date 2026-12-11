import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FieldError, FormGrid, FormSection } from '../index';

describe('form frame', () => {
  it('keeps the field group and inline error accessible', () => {
    render(<FormSection legend="Details"><FormGrid><FieldError id="error">Required</FieldError></FormGrid></FormSection>);
    expect(screen.getByRole('group', { name: 'Details' })).toContainElement(screen.getByRole('alert'));
    expect(screen.getByRole('alert')).toHaveAttribute('id', 'error');
  });
});
