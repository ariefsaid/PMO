import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import RevenuePlanSettings from './RevenuePlanSettings';

const s = vi.hoisted(() => ({ canManage: true, save: vi.fn(), data: { enabled: true, workingWeekdays: [1, 2, 3, 4, 5] } }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => s.canManage }));
vi.mock('@/src/components/blocks/Toast', async () => ({ ...(await vi.importActual<object>('@/src/components/blocks/Toast')), useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderRevenuePlan', () => ({
  useRevenuePlanSettings: () => ({ data: s.data, isError: false, refetch: vi.fn() }),
  useSetRevenuePlanSettings: () => ({ mutateAsync: s.save, isPending: false }),
}));
beforeEach(() => { setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' }); s.canManage = true; s.save.mockReset().mockResolvedValue(undefined); });

describe('RevenuePlanSettings (#2671)', () => {
  it('AC-WRP-001 offers no switch (the plan is on for everyone, #2746) and saves the working weekdays', async () => {
    render(<RevenuePlanSettings />);
    expect(screen.queryByRole('checkbox', { name: 'Use the revenue plan' })).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Sat' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.save).toHaveBeenCalledWith({ enabled: true, weekdays: [1, 2, 3, 4, 5, 6] }));
  });
  it('renders nothing for a role that cannot manage it', () => {
    s.canManage = false;
    expect(render(<RevenuePlanSettings />).container.firstChild).toBeNull();
  });
});

it('holds changes to working days until the section saves and drops reverted edits', async () => {
  const { MemoryRouter } = await import('react-router');
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  render(<MemoryRouter><SettingsSaveProvider administration><RevenuePlanSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
  const day = screen.getByRole('checkbox', { name: 'Sat' });
  await userEvent.click(day);
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  await userEvent.click(day);
  expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  await userEvent.click(day);
  expect(s.save).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(s.save).toHaveBeenCalledWith({ enabled: true, weekdays: [1, 2, 3, 4, 5, 6] }));
});
