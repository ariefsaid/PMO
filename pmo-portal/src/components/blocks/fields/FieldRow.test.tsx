import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FieldRow, FieldRowActions } from './FieldRow';

describe('FieldRow', () => {
  it('lines controls up on their top edge, so a helper under one never lifts it', () => {
    const { container } = render(<FieldRow><div>Equipment</div><div>Work order</div></FieldRow>);
    expect(container.firstElementChild).toHaveAttribute('data-field-row');
    expect(container.firstElementChild).toHaveClass('items-start', 'flex-wrap');
    expect(container.firstElementChild).not.toHaveClass('items-end');
  });
  it('puts the buttons on the controls line under a blank label as tall as a field label', () => {
    render(<FieldRowActions><button>Add</button></FieldRowActions>);
    const button = screen.getByRole('button', { name: 'Add' });
    const spacer = button.parentElement?.previousElementSibling;
    expect(spacer).toHaveAttribute('aria-hidden', 'true');
    expect(spacer).toHaveClass('text-control', 'font-semibold');
  });
});
