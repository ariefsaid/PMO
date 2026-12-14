import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/** AC-PAY-007 (screen): an Admin names who enters a second record and who decides; anyone else reads it, with the reason. */
const h = vi.hoisted(() => ({
  admin: true,
  roles: { secondRecordRoles: ['quantity_surveyor'], deciderRoles: [] as string[] },
  save: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.admin }));
vi.mock('@/src/lib/repositories/attendanceSecondRecords', () => ({
  attendanceSecondRecordRepository: { timeRoles: () => Promise.resolve(h.roles), saveTimeRoles: (r: unknown) => h.save(r) },
}));
vi.mock('@/src/hooks/useOrgRoleNames', () => ({ useBuiltInRoleName: () => (key: string) => (key === 'quantity_surveyor' ? 'Measurement lead' : key) }));
import { ToastProvider } from '@/src/components/blocks/Toast';
import OrgAttendanceTimeRoles from './OrgAttendanceTimeRoles';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';

const view = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><OrgAttendanceTimeRoles /></ToastProvider></QueryClientProvider>);

describe('time record roles setting', () => {
  beforeEach(() => { h.admin = true; h.roles = { secondRecordRoles: ['quantity_surveyor'], deciderRoles: [] }; h.save.mockClear(); });

  it('uses the page footer to reset or save changed roles', async () => {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><SettingsSaveProvider><OrgAttendanceTimeRoles /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
    const group = await screen.findByRole('group', { name: 'Decides which hours stand' });
    await userEvent.click(within(group).getByRole('button', { name: 'Choose roles' }));
    await userEvent.click(within(group).getByRole('checkbox', { name: 'project_control_manager' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(h.save).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('places both role choices in the time records card and save in its footer', async () => {
    view();
    const card = await screen.findByRole('region', { name: 'Time records' });
    const enter = await within(card).findByRole('group', { name: 'May enter a second record' });
    expect(enter.closest('[data-slot="setting-row"]')).toBeInTheDocument();
    expect(within(card).getByRole('group', { name: 'Decides which hours stand' }).closest('[data-slot="setting-row"]')).toBeInTheDocument();
    expect(card.querySelector('[data-slot="settings-footer"]')).toContainElement(within(card).getByRole('button', { name: 'Save' }));
  });

  it('shows the organisation\'s own name for a role and the saved choice', async () => {
    view();
    const enter = await screen.findByRole('group', { name: 'May enter a second record' });
    // #1126: the chosen roles read as tags; the full checklist opens from "Choose roles".
    expect(within(enter).getByText('Measurement lead')).toBeInTheDocument();
    await userEvent.click(within(enter).getByRole('button', { name: 'Choose roles' }));
    expect(within(enter).getByRole('checkbox', { name: 'Measurement lead', checked: true })).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(1);
  });

  it('#2813 unticking and reticking a saved role keeps Save disabled', async () => {
    h.roles.secondRecordRoles = ['quantity_surveyor', 'project_control_manager'];
    view();
    const enter = await screen.findByRole('group', { name: 'May enter a second record' });
    await userEvent.click(within(enter).getByRole('button', { name: 'Choose roles' }));
    const role = within(enter).getByRole('checkbox', { name: 'Measurement lead', checked: true });
    const save = screen.getByRole('button', { name: 'Save' });
    await userEvent.click(role);
    expect(save).toBeEnabled();
    await userEvent.click(role);
    expect(save).toBeDisabled();
  });

  it('saves both lists through the Admin write', async () => {
    const user = userEvent.setup();
    view();
    const deciders = await screen.findByRole('group', { name: 'Decides which hours stand' });
    await user.click(within(deciders).getByRole('button', { name: 'Choose roles' }));
    await user.click(within(deciders).getByRole('checkbox', { name: 'project_control_manager' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ secondRecordRoles: ['quantity_surveyor'], deciderRoles: ['project_control_manager'] }));
  });

  it('is read-only for anyone but an Admin and says so', async () => {
    h.admin = false;
    view();
    const enter = await screen.findByRole('group', { name: 'May enter a second record' });
    expect(within(enter).getByText('Measurement lead')).toBeInTheDocument();
    // Read-only: the choice shows, the checklist cannot be opened.
    expect(screen.queryByRole('button', { name: 'Choose roles' })).toBeNull();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
  });
});

it('keeps unsaved time roles when saved roles change and offers reload', async () => {
  h.admin = true; h.roles = { secondRecordRoles: ['quantity_surveyor'], deciderRoles: [] }; h.save.mockClear();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><ToastProvider><OrgAttendanceTimeRoles /></ToastProvider></QueryClientProvider>);
  const group = await screen.findByRole('group', { name: 'May enter a second record' });
  await userEvent.click(within(group).getByRole('button', { name: 'Choose roles' }));
  await userEvent.click(within(group).getByRole('checkbox', { name: 'project_control_manager' }));
  act(() => qc.setQueryData(['attendance-time-roles', 'org-1'], { secondRecordRoles: [], deciderRoles: [] }));
  expect(await screen.findByRole('button', { name: /Reload saved/ })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(h.save).toHaveBeenCalledWith({ secondRecordRoles: ['quantity_surveyor', 'project_control_manager'], deciderRoles: [] });
});
