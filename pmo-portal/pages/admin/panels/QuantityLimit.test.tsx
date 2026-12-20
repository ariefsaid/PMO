import React from 'react';
import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
const h = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('@/src/hooks/useQuantityChanges', () => ({
  useQuantityChangeLimit: () => ({ data: 3, isPending: false, isError: false, refetch: vi.fn() }),
  useQuantityChangeMutations: () => ({ setLimit: { mutateAsync: h.save, isPending: false } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin' }) }));
import QuantityLimit from './QuantityLimit';
it('holds a draft, retains a failed save, and retries it', async () => {
  h.save.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(undefined);
  render(<MemoryRouter><SettingsSaveProvider administration><QuantityLimit /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
  const input = screen.getByLabelText('Limit per work order');
  await userEvent.clear(input); await userEvent.type(input, '7');
  expect(h.save).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
  expect(input).toHaveValue('7');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(h.save).toHaveBeenLastCalledWith(7);
  expect(await screen.findByDisplayValue('3')).toBeInTheDocument();
});
