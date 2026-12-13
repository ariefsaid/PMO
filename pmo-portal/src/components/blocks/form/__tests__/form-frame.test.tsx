import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FieldError, FormGrid, FormLine, FormSection } from '../index';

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

  it('keeps repeatable lines under their enclosing form group', () => {
    render(<FormSection legend="Items"><FormLine data-testid="line"><label>Item<input /></label></FormLine></FormSection>);
    expect(screen.getByRole('group', { name: 'Items' })).toContainElement(screen.getByRole('textbox', { name: 'Item' }));
    expect(screen.getByTestId('line').tagName).toBe('DIV');
    expect(screen.getByTestId('line')).toHaveClass('rounded-md', 'border', 'p-3');
  });

  it('offers a card surface for stock lines and retains their controls', () => {
    render(<FormLine surface="card" data-testid="stock-line"><label>Quantity<input /></label></FormLine>);
    expect(screen.getByTestId('stock-line')).toHaveClass('rounded-lg', 'bg-card');
    expect(screen.getByTestId('stock-line')).toContainElement(screen.getByRole('textbox', { name: 'Quantity' }));
  });

  it('keeps repeatable line controls inside their named group', () => {
    render(<FormSection framed legend="Excavation"><label>Quantity<input /></label><button type="button">Remove</button></FormSection>);
    const line = screen.getByRole('group', { name: 'Excavation' });
    expect(line).toContainElement(screen.getByRole('textbox', { name: 'Quantity' }));
    expect(line).toContainElement(screen.getByRole('button', { name: 'Remove' }));
  });

});
