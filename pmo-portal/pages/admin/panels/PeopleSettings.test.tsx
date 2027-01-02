import React from 'react';
import { beforeEach, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
const h = vi.hoisted(() => ({
  create: vi.fn(),
  archive: vi.fn(),
  role: vi.fn(),
  allowed: true,
  leaveAllowed: null as boolean | null,
  phoneAllowed: null as boolean | null,
  realRole: 'Admin',
  effectiveRole: 'Admin',
  currentRole: null as string | null,
  rolePending: false,
  roleError: false,
  failed: false,
  leavePending: false,
  refetch: vi.fn(),
  types: [{ id: 'a', name: 'Annual', archived_at: null }],
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.effectiveRole }) }));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (_action: string, subject: string, ctx?: { record?: { viewOnly?: boolean } }) => {
    if (subject === 'leaveRequest') {
      if (ctx?.record?.viewOnly) return false;
      return h.leaveAllowed ?? h.allowed;
    }
    if (subject === 'checkInSettings') return h.phoneAllowed ?? h.allowed;
    return h.allowed;
  },
}));
vi.mock('@/src/hooks/useLeave', () => ({
  useLeaveTypes: () => ({ data: h.types, isPending: h.leavePending, isError: h.failed, refetch: h.refetch }),
  useLeaveSettingsMutations: () => ({ createType: { mutateAsync: h.create }, archiveType: { mutateAsync: h.archive } }),
}));
vi.mock('@/src/hooks/usePhoneCheckIn', () => ({
  useSupervisorRole: () => ({ data: h.currentRole, isPending: h.rolePending, isError: h.roleError }),
  useSetSupervisorRole: () => ({ mutateAsync: h.role, isPending: false }),
}));
import PeopleSettings from './PeopleSettings';

beforeEach(() => {
  h.create.mockReset();
  h.archive.mockReset();
  h.role.mockReset();
  h.refetch.mockReset();
  h.allowed = true;
  h.leaveAllowed = null;
  h.phoneAllowed = null;
  h.realRole = 'Admin';
  h.effectiveRole = 'Admin';
  h.currentRole = null;
  h.rolePending = false;
  h.roleError = false;
  h.failed = false;
  h.leavePending = false;
  h.types = [{ id: 'a', name: 'Annual', archived_at: null }];
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => { resolve = res; });
  return { promise, resolve };
}

function Harness({ tick = 0 }: { tick?: number }) {
  return <MemoryRouter><SettingsSaveProvider administration><PeopleSettings data-tick={tick} /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>;
}
it('stages leave types and the phone supervisor until save and retries a refusal', async () => {
 h.create.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(undefined); h.role.mockResolvedValue(undefined);
 render(<MemoryRouter><SettingsSaveProvider administration><PeopleSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 await userEvent.type(screen.getByLabelText('New type'), 'Medical');
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Who decides outside-area check-ins' }), 'administrator');
 expect(h.create).not.toHaveBeenCalled(); expect(h.role).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
 expect(h.role).toHaveBeenCalledTimes(1);
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect(h.create).toHaveBeenCalledTimes(2); expect(h.role).toHaveBeenCalledTimes(1);
});

it('does not offer edits to a restricted role', () => {
 h.allowed = false;
 render(<MemoryRouter><SettingsSaveProvider administration><PeopleSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 expect(screen.queryByLabelText('New type')).not.toBeInTheDocument();
 expect(screen.getByRole('combobox', { name: 'Who decides outside-area check-ins' })).toBeDisabled();
 expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
 h.allowed = true;
});

it('shows the fixed route and retries a failed type load', async () => {
 h.failed = true; h.refetch.mockReset();
 render(<MemoryRouter><SettingsSaveProvider administration><PeopleSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 expect(screen.getByText(/active manager on the person record/)).toBeInTheDocument();
 await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
 expect(h.refetch).toHaveBeenCalledOnce();
 h.failed = false;
});
it('holds an archived leave type until save', async () => {
 h.archive.mockReset().mockResolvedValue(undefined);
 render(<MemoryRouter><SettingsSaveProvider administration><PeopleSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
 expect(h.archive).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect(h.archive).toHaveBeenCalledWith('a');
});

it('saves the default phone supervisor choice', async () => {
 h.currentRole = 'engineer'; h.role.mockReset().mockResolvedValue(undefined);
 render(<MemoryRouter><SettingsSaveProvider administration><PeopleSettings /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Who decides outside-area check-ins' }), '');
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect(h.role).toHaveBeenCalledWith(null);
 h.currentRole = null;
});

it('stops queued leave writes when permission is lost mid-save and preserves remaining drafts', async () => {
 h.types = [
  { id: 'a', name: 'Annual', archived_at: null },
  { id: 'b', name: 'Sick', archived_at: null },
 ];
 const first = deferred();
 h.archive.mockImplementationOnce(() => first.promise).mockResolvedValue(undefined);
 h.create.mockResolvedValue(undefined);
 const view = render(<Harness />);
 const archiveButtons = screen.getAllByRole('button', { name: 'Archive' });
 await userEvent.click(archiveButtons[0]);
 await userEvent.click(archiveButtons[1]);
 await userEvent.type(screen.getByLabelText('New type'), 'Medical');
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 await waitFor(() => expect(h.archive).toHaveBeenCalledTimes(1));

 h.leaveAllowed = false;
 view.rerender(<Harness tick={1} />);
 first.resolve();

 expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
 expect(h.archive).toHaveBeenCalledTimes(1);
 expect(h.archive).toHaveBeenCalledWith('a');
 expect(h.create).not.toHaveBeenCalled();
 expect(screen.getByRole('status')).toBeVisible();
 expect(screen.getByText(/Sick/)).toBeInTheDocument();
 expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
 expect(screen.getAllByRole('button', { name: 'Reset' }).every((button) => !button.hasAttribute('disabled'))).toBe(true);
});

it('stops queued leave creation when list readiness is lost mid-save', async () => {
 const first = deferred();
 h.archive.mockImplementationOnce(() => first.promise);
 h.create.mockResolvedValue(undefined);
 const view = render(<Harness />);
 await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
 await userEvent.type(screen.getByLabelText('New type'), 'Medical');
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 await waitFor(() => expect(h.archive).toHaveBeenCalledTimes(1));

 h.failed = true;
 view.rerender(<Harness tick={1} />);
 first.resolve();

 expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
 expect(h.create).not.toHaveBeenCalled();
 expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
 expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
});

it('preserves held leave and phone drafts when access changes before save and allows reset', async () => {
 const view = render(<Harness />);
 await userEvent.type(screen.getByLabelText('New type'), 'Medical');
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Who decides outside-area check-ins' }), 'administrator');
 h.allowed = false;
 view.rerender(<Harness tick={1} />);

 expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
 expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
 expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
 await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
 expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
 expect(h.create).not.toHaveBeenCalled();
 expect(h.role).not.toHaveBeenCalled();
});

it('retries only the failed archived leave type without replaying the succeeded one', async () => {
 h.types = [
  { id: 'a', name: 'Annual', archived_at: null },
  { id: 'b', name: 'Sick', archived_at: null },
 ];
 h.archive.mockRejectedValueOnce(new Error('failed')).mockResolvedValue(undefined);
 render(<Harness />);
 const archiveButtons = screen.getAllByRole('button', { name: 'Archive' });
 await userEvent.click(archiveButtons[0]);
 await userEvent.click(archiveButtons[1]);
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

 expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
 expect(h.archive).toHaveBeenCalledTimes(2);
 await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
 expect(h.archive).toHaveBeenCalledTimes(3);
 expect(h.archive.mock.calls[2][0]).toBe('a');
});

it('marks staged leave and phone fields and clears the marks on Reset without writing', async () => {
 const user = userEvent.setup();
 render(<Harness />);
 await user.type(screen.getByLabelText('New type'), 'Medical');
 expect(screen.getByText('Changed')).toBeVisible();
 await user.selectOptions(screen.getByRole('combobox', { name: 'Who decides outside-area check-ins' }), 'administrator');
 expect(screen.getAllByText('Changed')).toHaveLength(2);
 expect(h.create).not.toHaveBeenCalled();
 expect(h.role).not.toHaveBeenCalled();
 await user.click(screen.getByRole('button', { name: 'Reset' }));
 expect(screen.queryByText('Changed')).not.toBeInTheDocument();
 expect(h.create).not.toHaveBeenCalled();
 expect(h.role).not.toHaveBeenCalled();
});

it('shows who decides outside-area check-ins once, as the heading, and keeps the name on the field', async () => {
 render(<SettingsSaveProvider><PeopleSettings /></SettingsSaveProvider>);
 const words = 'Who decides outside-area check-ins';
 expect(await screen.findByRole('heading', { name: words })).not.toHaveClass('sr-only');
 expect(screen.getByRole('combobox', { name: words })).toBeInTheDocument();
 expect(screen.getAllByText(words).filter((el) => !el.closest('.sr-only'))).toHaveLength(1);
});
