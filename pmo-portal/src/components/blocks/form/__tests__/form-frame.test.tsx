import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FieldError, FormGrid, FormLine, FormPanel, FormReference, FormSection } from '../index';
import { TextField } from '../../fields';

describe('form frame', () => {
  it('keeps a linked record and its change action together', () => {
    render(<FormReference data-testid="reference"><span>Contract</span><button>Change</button></FormReference>);
    expect(screen.getByTestId('reference')).toHaveClass('rounded-lg', 'border');
    expect(screen.getByTestId('reference')).toContainElement(screen.getByRole('button', { name: 'Change' }));
  });

  it('keeps a framed editor and a submitting form accessible', () => {
    const submit = vi.fn((event) => event.preventDefault());
    render(<><FormPanel role="group" aria-label="Edit steps"><button>Edit</button></FormPanel><FormPanel as="form" surface aria-label="Add step" onSubmit={submit}><button type="submit">Add</button></FormPanel></>);
    expect(screen.getByRole('group', { name: 'Edit steps' })).toHaveClass('rounded-md', 'border', 'p-3');
    expect(screen.getByRole('form', { name: 'Add step' })).toHaveClass('bg-card');
    fireEvent.submit(screen.getByRole('form', { name: 'Add step' }));
    expect(submit).toHaveBeenCalledOnce();
  });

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

  it('spaces fields that stand straight in a section, without a grid', () => {
    render(<FormSection legend="Invite details"><TextField label="Full name" value="" onChange={() => {}} /><TextField label="Email" value="" onChange={() => {}} /></FormSection>);
    const section = screen.getByRole('group', { name: 'Invite details' });
    expect(section).toHaveClass('[&>[data-slot=field]+[data-slot=field]]:mt-3.5');
    expect(section.querySelectorAll(':scope > [data-slot=field] + [data-slot=field]')).toHaveLength(1);
  });
});
