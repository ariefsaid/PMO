import React from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RowMenu } from '../RowMenu';

it.each(['{Enter}', ' ', '{ArrowDown}'])('(P) the key %s opens the menu, the arrows move in it, Escape gives the focus back', async (key) => {
  const onOpenChange = vi.fn();
  const second = vi.fn();
  render(<RowMenu items={[{ label: 'Open', onClick: vi.fn() }, { label: 'Edit', onClick: second }]} onOpenChange={onOpenChange} />);
  await userEvent.tab();
  expect(screen.getByRole('button', { name: 'Row actions' })).toHaveFocus();
  await userEvent.keyboard(key);
  expect(onOpenChange).toHaveBeenCalledTimes(1);
  expect(onOpenChange.mock.calls[0]![0]).toBe(true);
  await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Open' })).toHaveFocus());
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  expect(screen.getByRole('button', { name: 'Row actions' })).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await screen.findByRole('menu');
  await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Open' })).toHaveFocus());
  await userEvent.keyboard('{ArrowDown}{Enter}');
  expect(second).toHaveBeenCalledTimes(1);
});
