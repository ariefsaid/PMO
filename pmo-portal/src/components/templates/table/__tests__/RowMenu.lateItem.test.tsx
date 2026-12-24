import React from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { RowMenu } from '../RowMenu';

const item = (label: string) => ({ label, onClick: vi.fn() });

it('keeps an open item in place when a late read adds one above it, also when two items share a label', async () => {
  const view = render(<RowMenu items={[item('View details'), item('Raise invoice')]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Row actions' }));
  const before = await screen.findByRole('menuitem', { name: 'Raise invoice' });
  view.rerender(<RowMenu items={[item('View details'), item('Edit draft'), item('Edit draft'), item('Raise invoice')]} />);
  expect(screen.getAllByRole('menuitem', { name: 'Edit draft' })).toHaveLength(2);
  expect(screen.getByRole('menuitem', { name: 'Raise invoice' })).toBe(before);
});
