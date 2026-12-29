/**
 * AC-SCH-011 — scheduled reports inside the Administration email card. An Admin lists, creates, switches off and archives a
 * report; a non-Admin sees none of it; the labels read in Bahasa Indonesia; and an organisation with no reports and no email event
 * switched on sees the card exactly as before (no Scheduled reports heading at all).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import React from 'react';
import { I18nextProvider } from 'react-i18next';
import i18next from 'i18next';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type Role } from '@/src/auth/AuthContext';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { MemoryRouter, Link } from 'react-router';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import { ToastProvider } from '@/src/components/blocks/Toast';
import en from '../../../public/locales/en/emailNotifications.json';
import id from '../../../public/locales/id/emailNotifications.json';

const email = vi.hoisted(() => ({ getSettings: vi.fn(), setEvent: vi.fn(), setLocale: vi.fn(), getMyOptOut: vi.fn(), setMyOptOut: vi.fn() }));
const sched = vi.hoisted(() => ({ list: vi.fn(), recipientOptions: vi.fn(), save: vi.fn(), setEnabled: vi.fn(), archive: vi.fn() }));
const switches = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }));
vi.mock('@/src/lib/repositories/emailNotifications', () => ({ emailNotificationsRepository: email }));
vi.mock('@/src/lib/repositories/scheduledReports', () => ({ scheduledReportsRepository: sched }));
vi.mock('@/src/lib/repositories/orgSwitches', () => ({ orgSwitchRepository: switches, orgSwitch: () => ({ manage: 'orgEmailNotifications' }) }));

import { EmailNotificationsSetting } from './EmailNotificationsSetting';
import { ScheduledReportsSetting } from './ScheduledReportsSetting';

const events = (on: boolean) =>
  ['approval_request', 'billing_step', 'overdue_item', 'document_expiry'].map((event, i) => ({ event, enabled: on && i === 0, extraRoles: [] as string[] }));
const REPORT = {
  id: 'r1', name: 'Morning progress', kind: 'daily_progress', frequency: 'daily', weekday: null, sendTime: '08:00',
  recipientUserIds: [], recipientRoles: ['Finance'], enabled: true,
};

function i18n(lng: 'en' | 'id') {
  const inst = i18next.createInstance();
  void inst.init({ lng, fallbackLng: 'en', ns: ['emailNotifications'], defaultNS: 'emailNotifications', resources: { en: { emailNotifications: en }, id: { emailNotifications: id } }, initImmediate: false });
  return inst;
}
const renderUi = (role: 'Admin' | 'Finance' = 'Admin', lng: 'en' | 'id' = 'en') =>
  render(
    <I18nextProvider i18n={i18n(lng)}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
        <ImpersonationProvider realRole={role}><ToastProvider><EmailNotificationsSetting /></ToastProvider></ImpersonationProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  );

beforeEach(() => {
  [...Object.values(email), ...Object.values(sched), ...Object.values(switches)].forEach((f) => f.mockReset());
  email.getSettings.mockResolvedValue({ locale: 'en', events: events(true) });
  sched.list.mockResolvedValue([REPORT]);
  sched.recipientOptions.mockResolvedValue([{ id: 'u1', name: 'Sari' }]);
  sched.save.mockResolvedValue('r2');
  sched.setEnabled.mockResolvedValue(undefined);
  sched.archive.mockResolvedValue(undefined);
  switches.read.mockResolvedValue(true);
});

describe('AC-SCH-011 scheduled reports in the email card', () => {
  it('fix/walk-people item 10: the Admin always finds Scheduled reports, even with no email event on and no report yet', async () => {
    email.getSettings.mockResolvedValue({ locale: 'en', events: events(false) });
    sched.list.mockResolvedValue([]);
    renderUi();
    await screen.findByRole('switch', { name: 'Approval requests' });
    expect(await screen.findByText('Scheduled reports')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add a scheduled report' })).toBeInTheDocument();
  });

  it('with an event on and no report, only the heading and its empty state are added', async () => {
    sched.list.mockResolvedValue([]);
    renderUi();
    expect(await screen.findByRole('heading', { name: 'Scheduled reports' })).toBeInTheDocument();
    expect(await screen.findByText('No scheduled reports yet.')).toBeInTheDocument();
    expect(screen.getAllByRole('switch')).toHaveLength(4);
  });

  it('lists a report with its schedule and switches it off', async () => {
    renderUi();
    expect(await screen.findByText('Morning progress')).toBeInTheDocument();
    expect(screen.getByText(/Daily progress summary · Every day at 08:00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Morning progress' }));
    await waitFor(() => expect(sched.setEnabled).toHaveBeenCalledWith('r1', false));
  });

  it.each(['card', 'page'] as const)('#3854 the row names who gets the report, on the %s', async (place) => {
    sched.list.mockResolvedValue([{ ...REPORT, recipientRoles: ['Finance', 'Executive'], recipientUserIds: ['u1', 'gone'] }]);
    if (place === 'card') renderUi();
    else render(
      <I18nextProvider i18n={i18n('en')}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ImpersonationProvider realRole="Admin"><ToastProvider><ScheduledReportsSetting standalone /></ToastProvider></ImpersonationProvider>
        </QueryClientProvider>
      </I18nextProvider>,
    );
    expect(await screen.findByText('Sent to: Finance, Executive, Sari, 1 person')).toBeInTheDocument();
  });

  it('#3854 a report sent to roles only shows them without reading the people', async () => {
    renderUi();
    expect(await screen.findByText('Sent to: Finance')).toBeInTheDocument();
    expect(sched.recipientOptions).not.toHaveBeenCalled();
  });

  it('#3854 in Bahasa Indonesia the row names the readers', async () => {
    renderUi('Admin', 'id');
    expect(await screen.findByText('Dikirim ke: Finance')).toBeInTheDocument();
  });

  it('lists an hourly schedule with its time window', async () => {
    sched.list.mockResolvedValue([{ ...REPORT, frequency: 'hourly', intervalHours: 1, endTime: '17:00' }]);
    renderUi();
    expect(await screen.findByText(/Every hour, 08:00–17:00/)).toBeInTheDocument();
  });

  it('#2814 shows one recipient hint when no recipient is selected', async () => {
    renderUi();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a scheduled report' }));
    const form = await screen.findByRole('form', { name: 'Scheduled report' });
    expect(within(form).getAllByText('Pick at least one role or person.')).toHaveLength(1);
  });

  it('an Admin creates a weekly report for a role and a person', async () => {
    renderUi();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a scheduled report' }));
    const form = await screen.findByRole('form', { name: 'Scheduled report' });
    expect(screen.getByRole('button', { name: 'Save report' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Weekly overdue' } });
    fireEvent.change(screen.getByLabelText('Report'), { target: { value: 'overdue_tasks' } });
    fireEvent.change(screen.getByLabelText('Repeats'), { target: { value: 'weekly' } });
    fireEvent.change(screen.getByLabelText('On'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText(/^Send time/), { target: { value: '17:30' } });
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Finance' }));
    fireEvent.click(await within(form).findByRole('checkbox', { name: 'Sari' }));
    expect(form).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save report' }));
    await waitFor(() => expect(sched.save).toHaveBeenCalledWith({
      id: null, name: 'Weekly overdue', kind: 'overdue_tasks', frequency: 'weekly', weekday: 5, sendTime: '17:30',
      recipientUserIds: ['u1'], recipientRoles: ['Finance'], enabled: true,
    }));
  });

  it('an Admin schedules a report every two hours during a chosen time window', async () => {
    renderUi();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a scheduled report' }));
    const form = await screen.findByRole('form', { name: 'Scheduled report' });
    fireEvent.change(within(form).getByLabelText(/^Name/), { target: { value: 'Site updates' } });
    fireEvent.change(within(form).getByLabelText('Repeats'), { target: { value: 'hourly' } });
    fireEvent.change(within(form).getByLabelText('Every (hours)'), { target: { value: '2' } });
    fireEvent.change(within(form).getByLabelText(/^From/), { target: { value: '08:00' } });
    fireEvent.change(within(form).getByLabelText(/^Until/), { target: { value: '17:00' } });
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Finance' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Save report' }));
    await waitFor(() => expect(sched.save).toHaveBeenCalledWith(expect.objectContaining({
      frequency: 'hourly', sendTime: '08:00', intervalHours: 2, endTime: '17:00',
    })));
  });

  it('does not save an interval whose end is at or before its start', async () => {
    renderUi();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a scheduled report' }));
    const form = await screen.findByRole('form', { name: 'Scheduled report' });
    fireEvent.change(within(form).getByLabelText(/^Name/), { target: { value: 'Site updates' } });
    fireEvent.change(within(form).getByLabelText('Repeats'), { target: { value: 'hourly' } });
    fireEvent.change(within(form).getByLabelText(/^Until/), { target: { value: '08:00' } });
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Finance' }));
    expect(within(form).getByRole('button', { name: 'Save report' })).toBeDisabled();
    expect(within(form).getByRole('alert')).toHaveTextContent('The end must be later than the start.');
  });

  it('archives a report after confirmation', async () => {
    renderUi();
    fireEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(sched.archive).toHaveBeenCalledWith('r1'));
  });

  it('a non-Admin gets no scheduled-reports controls and no read', async () => {
    renderUi('Finance');
    await screen.findByText('Approval requests');
    expect(screen.queryByText('Scheduled reports')).toBeNull();
    expect(sched.list).not.toHaveBeenCalled();
  });

  it('renders the labels in Bahasa Indonesia', async () => {
    renderUi('Admin', 'id');
    expect(await screen.findByRole('heading', { name: 'Laporan terjadwal' })).toBeInTheDocument();
    expect(await screen.findByText(/Ringkasan kemajuan harian · Setiap hari pukul 08:00/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tambah laporan terjadwal' })).toBeInTheDocument();
  });
});

const renderStandalone = (role: Role, builtInRole: string | null, shared = false, client?: QueryClient, standalone = true) =>
  render(
    <I18nextProvider i18n={i18n('en')}>
      <QueryClientProvider client={client ?? new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
        <AuthContext.Provider value={{ currentUser: { id: 'u-pcm', org_id: 'org-1', role, built_in_role: builtInRole } } as never}>
          <ImpersonationProvider realRole={role}>
            <ToastProvider>
              {client ? <MemoryRouter><SettingsSaveProvider administration>
                <Link to="/administration/users">Users</Link><ScheduledReportsSetting standalone={standalone} /><SettingsSaveAction />
              </SettingsSaveProvider></MemoryRouter> : shared ? <SettingsSaveProvider><ScheduledReportsSetting standalone /><SettingsSaveAction /></SettingsSaveProvider> : <ScheduledReportsSetting standalone />}
            </ToastProvider>
          </ImpersonationProvider>
        </AuthContext.Provider>
      </QueryClientProvider>
    </I18nextProvider>,
  );

describe('TC-PC-19 Project Control Manager scheduled reports', () => {
  it('an enabled Project Control Manager manages the role\'s own schedules and sees only non-light recipients', async () => {
    // The server lists a Project Control Manager only the schedules that role created.
    sched.list.mockResolvedValue([{ ...REPORT, id: 'r-pcm', name: 'PCM summary', managedBy: 'project_control_manager' }]);
    sched.recipientOptions.mockResolvedValue([
      { id: 'u1', name: 'Sari', builtInRole: 'project_manager' },
      { id: 'u2', name: 'Budi', builtInRole: 'foreman' },
      { id: 'u3', name: 'Dian', builtInRole: 'field_user' },
    ]);
    renderStandalone('Project Manager', 'project_control_manager');
    expect(await screen.findByText('PCM summary')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Project Control Managers can schedule/i })).toBeNull();

    const pcmItem = screen.getByText('PCM summary').closest('li')!;
    expect(within(pcmItem).getByRole('switch', { name: 'PCM summary' })).toBeInTheDocument();
    expect(within(pcmItem).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(within(pcmItem).getByRole('button', { name: 'Archive' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add a scheduled report' }));
    const form = await screen.findByRole('form', { name: 'Scheduled report' });
    expect(await within(form).findByRole('checkbox', { name: 'Sari' })).toBeInTheDocument();
    expect(within(form).queryByRole('checkbox', { name: 'Budi' })).toBeNull();
    expect(within(form).queryByRole('checkbox', { name: 'Dian' })).toBeNull();
  });

  it('a Project Control Manager editing a schedule an Admin later gave a field account never sees that person, and the save still goes through', async () => {
    sched.list.mockResolvedValue([{ ...REPORT, id: 'r-pcm', name: 'PCM summary', managedBy: 'project_control_manager', recipientUserIds: ['u1', 'u2'], recipientRoles: [] }]);
    sched.recipientOptions.mockResolvedValue([
      { id: 'u1', name: 'Sari', builtInRole: 'project_manager' },
      { id: 'u2', name: 'Budi', builtInRole: 'foreman' },
    ]);
    renderStandalone('Project Manager', 'project_control_manager');
    const item = (await screen.findByText('PCM summary')).closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Edit' }));
    const form = await screen.findByRole('form', { name: 'Scheduled report' });
    expect(await within(form).findByRole('checkbox', { name: 'Sari' })).toBeChecked();
    expect(within(form).queryByRole('checkbox', { name: 'Budi' })).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Save report' }));
    await waitFor(() => expect(sched.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'r-pcm', recipientUserIds: ['u1'] })));
  });

  it('an Admin is offered every active person, field accounts included', async () => {
    sched.recipientOptions.mockResolvedValue([
      { id: 'u1', name: 'Sari', builtInRole: 'project_manager' },
      { id: 'u2', name: 'Budi', builtInRole: 'foreman' },
    ]);
    renderUi();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a scheduled report' }));
    const form = await screen.findByRole('form', { name: 'Scheduled report' });
    expect(await within(form).findByRole('checkbox', { name: 'Budi' })).toBeInTheDocument();
  });

  it('a Project Control Manager has no access when the org setting is off, and a plain PM never does', async () => {
    switches.read.mockResolvedValue(false);
    renderStandalone('Project Manager', 'project_control_manager');
    await waitFor(() => expect(switches.read).toHaveBeenCalledWith('pcmScheduledReports'));
    expect(screen.queryByText('Scheduled reports')).toBeNull();
    expect(sched.list).not.toHaveBeenCalled();

    switches.read.mockResolvedValue(true);
    renderStandalone('Project Manager', 'project_manager');
    expect(screen.queryByText('Scheduled reports')).toBeNull();
    expect(sched.list).not.toHaveBeenCalled();
  });

  it('T2 #3478: standalone, renders inside a SettingsSection with the title as its h2', async () => {
    const { container } = renderStandalone('Admin', null);
    await screen.findByText('Morning progress');
    expect(container.querySelector('[data-settings-section]')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Scheduled reports' })).toBeInTheDocument();
  });
});

describe('scheduled report section drafts', () => {
  it('stages a switch, resets it, then retains a failed save for retry', async () => {
    sched.setEnabled.mockRejectedValueOnce(new Error('failed'));
    renderStandalone('Admin', null, true);
    const toggle = await screen.findByRole('switch', { name: REPORT.name });
    fireEvent.click(toggle);
    expect(sched.setEnabled).not.toHaveBeenCalled();
    expect(toggle).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(/Some changes were not saved/);
    expect(toggle).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sched.setEnabled).toHaveBeenCalledTimes(2));
    expect(sched.setEnabled).toHaveBeenLastCalledWith('r1', false);
  });
  it('guards pending switch and archive through a failed list refresh and retry', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    sched.list.mockResolvedValue([REPORT, { ...REPORT, id: 'r2', name: 'Other report' }]);
    renderStandalone('Admin', null, true, client);
    fireEvent.click(await screen.findByRole('switch', { name: REPORT.name }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Archive' })[1]);
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Archive' }));
    await screen.findByText('Will be archived when you save.');
    sched.list.mockRejectedValueOnce(new Error('offline'));
    await client.invalidateQueries({ queryKey: ['scheduledReports'] });
    await screen.findByText('Scheduled reports could not be loaded.');
    fireEvent.click(screen.getByRole('link', { name: 'Users' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stay on this page' }));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(screen.getByText('Will be archived when you save.')).toBeVisible();
    expect(screen.getByRole('switch', { name: REPORT.name })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(sched.archive).toHaveBeenCalledWith('r2'));
    expect(sched.setEnabled).toHaveBeenCalledWith('r1', false);
  });
  it('retries only the unsuccessful schedule in a partial save', async () => {
    const other = { ...REPORT, id: 'r2', name: 'Other report' };
    sched.list.mockResolvedValue([REPORT, other]);
    sched.setEnabled.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('failed'));
    renderStandalone('Admin', null, true);
    fireEvent.click(await screen.findByRole('switch', { name: REPORT.name }));
    fireEvent.click(screen.getByRole('switch', { name: other.name }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(/Some changes were not saved/);
    expect(screen.getByRole('switch', { name: other.name })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sched.setEnabled.mock.calls).toEqual([['r1', false], ['r2', false], ['r2', false]]));
  });
  it('leaves the report in place until a confirmed archive is saved', async () => {
    renderStandalone('Admin', null, true);
    fireEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(sched.archive).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sched.archive).toHaveBeenCalledWith('r1'));
  });
  it('saves new reports only through the section, after validation', async () => {
    renderStandalone('Admin', null, true);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a scheduled report' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'New report' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Sari' }));
    fireEvent.submit(screen.getByRole('form'));
    expect(sched.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sched.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'New report', recipientUserIds: ['u1'] })));
  });
});

it('stages embedded Integrations report controls in the Administration section', async () => {
  renderStandalone('Admin', null, true, new QueryClient(), false);
  const toggle = await screen.findByRole('switch', { name: REPORT.name });
  fireEvent.click(toggle);
  expect(toggle).not.toBeChecked();
  expect(sched.setEnabled).not.toHaveBeenCalled();
  expect(screen.getByText('Changed')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(toggle).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.queryByRole('button', { name: 'Save report' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Archive' }));
  await screen.findByText('Will be archived when you save.');
  expect(sched.archive).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(sched.archive).toHaveBeenCalledWith('r1'));
});
