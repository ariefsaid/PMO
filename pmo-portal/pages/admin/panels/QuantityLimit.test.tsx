import React from 'react';
import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
const h = vi.hoisted(() => ({ save: vi.fn(), limit: 3 as number | null, role: 'Admin' }));
vi.mock('@/src/hooks/useQuantityChanges', () => ({
  useQuantityChangeLimit: () => ({ data: h.limit, isPending: false, isError: false, refetch: vi.fn() }),
  useQuantityChangeMutations: () => ({ setLimit: { mutateAsync: h.save, isPending: false } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role }) }));
import QuantityLimit from './QuantityLimit';
it('holds a draft, retains a failed save, and retries it', async () => {
  h.limit = 3; h.save.mockReset().mockRejectedValueOnce(new Error('failed')).mockImplementationOnce(async (value) => { h.limit = value; });
  render(<MemoryRouter><SettingsSaveProvider administration><QuantityLimit /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
  const input = screen.getByLabelText('Limit per work order');
  await userEvent.clear(input); await userEvent.type(input, '7');
  expect(h.save).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
  expect(input).toHaveValue('7');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(h.save).toHaveBeenLastCalledWith(7);
  expect(await screen.findByDisplayValue('7')).toBeInTheDocument();
});

it('protects a draft when switching sections', async () => {
  h.limit = 3;
  render(<MemoryRouter><SettingsSaveProvider administration><Link to="/other">Other</Link><QuantityLimit /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
  const input = screen.getByLabelText('Limit per work order');
  await userEvent.clear(input); await userEvent.type(input, '9');
  await userEvent.click(screen.getByRole('link', { name: 'Other' }));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Stay on this page' }));
  expect(input).toHaveValue('9');
});
it('validates the limit and saves an empty value as null', async () => {
  h.limit = 3; h.save.mockReset().mockResolvedValue(undefined);
  render(<MemoryRouter><SettingsSaveProvider administration><QuantityLimit /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
  const input = screen.getByLabelText('Limit per work order');
  await userEvent.clear(input); await userEvent.type(input, '0');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.clear(input);
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(h.save).toHaveBeenCalledWith(null);
});

it('does not offer a write to a restricted role', () => {
 h.role = 'Finance';
 render(<MemoryRouter><SettingsSaveProvider administration><QuantityLimit /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 expect(screen.getByLabelText('Limit per work order')).toBeDisabled();
 expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
 h.role = 'Admin';
});

it('marks a staged limit and clears the mark on Reset without writing', async () => {
 h.role = 'Admin'; h.limit = 3; h.save.mockReset();
 render(<MemoryRouter><SettingsSaveProvider administration><QuantityLimit /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 const input = screen.getByLabelText('Limit per work order');
 await userEvent.clear(input); await userEvent.type(input, '7');
 expect(screen.getByText('Changed')).toBeVisible();
 expect(h.save).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
 expect(screen.queryByText('Changed')).not.toBeInTheDocument();
 expect(input).toHaveValue('3');
 expect(h.save).not.toHaveBeenCalled();
});
it('keeps the limit field inside a padded setting row', () => {
  h.limit = 3;
  render(<MemoryRouter><SettingsSaveProvider administration><QuantityLimit /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
  expect(screen.getByLabelText('Limit per work order').closest('[data-slot="setting-row"]')).not.toBeNull();
});
