import { MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import NonWorkingDatesCard from './NonWorkingDatesCard';

const s = vi.hoisted(() => ({ canManage: true, enabled: true, add: vi.fn(), remove: vi.fn(), list: [] as { date: string; label: string | null }[] }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => s.canManage }));
vi.mock('@/src/components/blocks/Toast', async () => ({ ...(await vi.importActual<object>('@/src/components/blocks/Toast')), useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderRevenuePlan', () => ({ useRevenuePlanSettings: () => ({ data: { enabled: s.enabled, workingWeekdays: [1, 2, 3, 4, 5] } }) }));
vi.mock('@/src/hooks/useWorkOrderDailyTarget', () => ({
  useNonWorkingDates: () => ({ data: s.list, isPending: false, isError: false, refetch: vi.fn() }),
  useNonWorkingDateMutations: () => ({ add: { mutateAsync: s.add, isPending: false }, remove: { mutateAsync: s.remove, isPending: false } }),
}));
beforeEach(() => {
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
  s.canManage = true; s.enabled = true; s.list = [];
  s.add.mockReset().mockResolvedValue(undefined); s.remove.mockReset().mockResolvedValue(undefined);
});

describe('NonWorkingDatesCard (#2672)', () => {
  it('AC-WDT-001 renders nothing while the revenue plan is off, and for a role that cannot manage it', () => {
    s.enabled = false;
    expect(render(<NonWorkingDatesCard />).container.firstChild).toBeNull();
  });
  it('renders nothing for a non-Admin role', () => {
    s.canManage = false;
    expect(render(<NonWorkingDatesCard />).container.firstChild).toBeNull();
  });
  it('shows an empty state when the list is empty (the default)', () => {
    render(<NonWorkingDatesCard />);
    expect(screen.getByTestId('nwd-empty')).toBeTruthy();
  });
  it('lists existing dates with their labels', () => {
    s.list = [{ date: '2026-12-25', label: 'Holiday' }];
    render(<NonWorkingDatesCard />);
    expect(screen.getByTestId('nwd-2026-12-25').textContent).toContain('Holiday');
  });
  it('asks for a date before adding', async () => {
    render(<NonWorkingDatesCard />);
    await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
    expect(screen.getByText('Enter a date.')).toBeTruthy();
    expect(s.add).not.toHaveBeenCalled();
  });
  it('adds a date with a label', async () => {
    render(<NonWorkingDatesCard />);
    await userEvent.type(screen.getByLabelText('Date'), '2026-12-25');
    await userEvent.type(screen.getByLabelText('Label (optional)'), 'Holiday');
    await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
    await waitFor(() => expect(s.add).toHaveBeenCalledWith({ date: '2026-12-25', label: 'Holiday' }));
  });
  it('confirms before removing a date', async () => {
    s.list = [{ date: '2026-12-25', label: null }];
    render(<NonWorkingDatesCard />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(s.remove).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
    await userEvent.click(dialog.querySelector('button:last-of-type') as HTMLElement);
    await waitFor(() => expect(s.remove).toHaveBeenCalledWith({ date: '2026-12-25' }));
  });
});

describe('Administration non-working date drafts', () => {
  function mount() {
    return render(<MemoryRouter><SettingsSaveProvider administration><NonWorkingDatesCard /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
  }
  async function stage(date: string) {
    await userEvent.type(screen.getByLabelText('Date'), date);
    await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
  }
  it('discards typed and staged dates without writing', async () => {
    mount();
    await stage('2026-12-24');
    expect(s.add).not.toHaveBeenCalled();
    expect(screen.getByTestId('nwd-2026-12-24')).toBeVisible();
    await userEvent.type(screen.getByLabelText('Label (optional)'), 'Holiday');
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByTestId('nwd-empty')).toBeVisible();
    expect(screen.getByLabelText('Label (optional)')).toHaveValue('');
    expect(s.remove).not.toHaveBeenCalled();
  });
  it('preserves a duplicate draft for correction and blocks saving it', async () => {
    s.list = [{ date: '2026-12-24', label: 'Closure' }];
    mount();
    await stage('2026-12-24');
    expect(screen.getByRole('alert')).toHaveTextContent('This date is already on the list.');
    expect(screen.getByLabelText('Date')).toHaveValue('24 Dec 2026');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(s.add).not.toHaveBeenCalled();
  });
  it('keeps only failed writes for retry after a successful addition', async () => {
    s.list = [{ date: '2026-12-25', label: null }];
    s.remove.mockRejectedValueOnce(new Error('offline'));
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
    await userEvent.click(dialog.querySelector('button:last-of-type') as HTMLElement);
    expect(s.remove).not.toHaveBeenCalled();
    await stage('2026-12-24');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(s.remove).toHaveBeenCalledTimes(1));
    expect(s.add).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(s.remove).toHaveBeenCalledTimes(2));
    expect(s.add).toHaveBeenCalledTimes(1);
  });
});

function dateSection() {
  return <MemoryRouter><SettingsSaveProvider administration><NonWorkingDatesCard /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>;
}

it.each(['enabled', 'canManage'] as const)('retains a protected draft when %s becomes false', async key => {
  const { rerender } = render(dateSection());
  await userEvent.type(screen.getByLabelText('Date'), '2026-12-25');
  await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
  s[key] = false;
  rerender(dateSection());
  expect(screen.queryByTestId('nwd-2026-12-25')).toBeNull();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  s[key] = true;
  rerender(dateSection());
  expect(screen.getByTestId('nwd-empty')).toBeVisible();
  expect(s.add).not.toHaveBeenCalled();
});

it('retries a replacement label without deleting the same day twice', async () => {
  s.list = [{ date: '2026-12-25', label: 'Old' }];
  s.add.mockRejectedValueOnce(new Error('offline'));
  render(dateSection());
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
  await userEvent.click(dialog.querySelector('button:last-of-type') as HTMLElement);
  await userEvent.type(screen.getByLabelText('Date'), '2026-12-25');
  await userEvent.type(screen.getByLabelText('Label (optional)'), 'New');
  await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
  expect(screen.getByTestId('nwd-2026-12-25')).toHaveTextContent('New');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(s.remove.mock.invocationCallOrder[0]).toBeLessThan(s.add.mock.invocationCallOrder[0]);
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(s.remove).toHaveBeenCalledTimes(1);
  expect(s.add).toHaveBeenCalledTimes(2);
  expect(s.add).toHaveBeenLastCalledWith({ date: '2026-12-25', label: 'New' });
});
