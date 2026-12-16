import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { optionNames, pickOption } from '@/src/test/pickCombobox';

// #3560: two contacts with one name are told apart by job title and email; the stored value is the contact id.
const { log } = vi.hoisted(() => ({ log: vi.fn() }));
const contacts = { data: [
  { id: 'ct1', full_name: 'Sari Dewi', title: 'Site manager', email: 'sari.a@example.com' },
  { id: 'ct2', full_name: 'Sari Dewi', title: 'Accountant', email: 'sari.b@example.com' },
  { id: 'ct3', full_name: '', title: null, email: null },
], isPending: false, isError: false, refetch: vi.fn() };
const activities = { data: [], isPending: false, isError: false, refetch: vi.fn(), hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn() };
vi.mock('@/src/hooks/useContacts', () => ({
  useContactsByCompany: () => contacts,
  useCompanyActivities: () => activities,
  useContactMutations: () => ({ logActivity: { mutateAsync: log, isPending: false }, updateActivity: { mutateAsync: vi.fn(), isPending: false }, deleteActivity: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));

import { AccountActivityCard } from './AccountActivityCard';

describe('AccountActivityCard contact choice (#3560)', () => {
  it('shows title and email under each contact, a plain fallback for a blank name, and logs against the chosen id', async () => {
    log.mockResolvedValue(undefined);
    render(<ToastProvider><MemoryRouter><AccountActivityCard companyId="co1" /></MemoryRouter></ToastProvider>);
    await userEvent.click(screen.getByRole('button', { name: /log/i }));
    const field = screen.getByRole('combobox', { name: 'Contact' });
    const names = await optionNames(field);
    expect(names.some((n) => /Sari Dewi.*Site manager.*sari\.a@example\.com/.test(n))).toBe(true);
    expect(names.some((n) => /Sari Dewi.*Accountant.*sari\.b@example\.com/.test(n))).toBe(true);
    expect(names.some((n) => /^Unnamed contact/.test(n))).toBe(true);
    expect(names.join(' ')).not.toMatch(/ct[123]/);
    await pickOption(field, /Accountant/);
    await userEvent.type(screen.getByRole('textbox', { name: /Subject/ }), 'Call about invoice');
    await userEvent.click(screen.getByRole('button', { name: 'Save activity' }));
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ contact_id: 'ct2' }));
  });
});
