import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DecisionBulkBar } from './DecisionBulkBar';

it('shows the ticked count and total, says each item is decided on its own, and offers approve and clear', () => {
  const approve = vi.fn();
  const clear = vi.fn();
  render(<DecisionBulkBar count={2} amounts={['Rp 114.000.000']} onApprove={approve} onClear={clear} running={false} />);
  const bar = screen.getByRole('group', { name: 'Bulk approve' });
  expect(bar).toHaveTextContent('2 selected');
  expect(bar).toHaveTextContent('Rp 114.000.000');
  expect(within(bar).getByText('Each item is decided on its own. A failed item does not hold the others.')).toBeInTheDocument();
  fireEvent.click(within(bar).getByRole('button', { name: 'Approve 2 items' }));
  fireEvent.click(within(bar).getByRole('button', { name: 'Clear' }));
  expect(approve).toHaveBeenCalledOnce();
  expect(clear).toHaveBeenCalledOnce();
});

it('disables both actions while the bulk decision runs', () => {
  render(<DecisionBulkBar count={2} amounts={[]} onApprove={vi.fn()} onClear={vi.fn()} running />);
  expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();
  expect(screen.getByRole('button', { name: /Approve 2 items/ })).toBeDisabled();
});

it('stacks the two actions at full width on a phone', () => {
  render(<DecisionBulkBar count={2} amounts={[]} onApprove={vi.fn()} onClear={vi.fn()} running={false} />);
  const actions = screen.getByRole('button', { name: 'Clear' }).parentElement as HTMLElement;
  expect(actions.className).toMatch(/max-sm:w-full/);
  expect(actions.className).toMatch(/max-sm:\[&>\*\]:flex-1/);
});

it('keeps the text left and the actions right on one line from tablet width up', () => {
  render(<DecisionBulkBar count={2} amounts={[]} onApprove={vi.fn()} onClear={vi.fn()} running={false} />);
  expect(screen.getByRole('group', { name: 'Bulk approve' }).className).toMatch(/sm:flex-nowrap/);
});
