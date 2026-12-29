import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
/**
 * AC-EML-014 — Administration email settings and the per-user opt-out. An Admin toggles events, picks extra roles and the
 * email language; a non-Admin gets no controls; the labels read in Bahasa Indonesia; the opt-out switch saves.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { I18nextProvider } from 'react-i18next';
import i18next from 'i18next';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import en from '../../../public/locales/en/emailNotifications.json';
import id from '../../../public/locales/id/emailNotifications.json';

const repo = vi.hoisted(() => ({
  getSettings: vi.fn(), setEvent: vi.fn(), setLocale: vi.fn(), getMyOptOut: vi.fn(), setMyOptOut: vi.fn(),
}));
vi.mock('@/src/lib/repositories/emailNotifications', () => ({ emailNotificationsRepository: repo }));

import { EmailNotificationsSetting } from './EmailNotificationsSetting';
import { EmailOptOutSetting } from './EmailOptOutSetting';

const DEFAULTS = {
  locale: 'en',
  events: ['approval_request', 'billing_step', 'overdue_item', 'document_expiry'].map((event) => ({ event, enabled: false, extraRoles: [] as string[] })),
};

function i18n(lng: 'en' | 'id') {
  const inst = i18next.createInstance();
  void inst.init({ lng, fallbackLng: 'en', ns: ['emailNotifications'], defaultNS: 'emailNotifications', resources: { en: { emailNotifications: en }, id: { emailNotifications: id } }, initImmediate: false });
  return inst;
}
const renderUi = (ui: React.ReactElement, role: 'Admin' | 'Finance' = 'Admin', lng: 'en' | 'id' = 'en') =>
  render(
    <I18nextProvider i18n={i18n(lng)}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
        <ImpersonationProvider realRole={role}><ToastProvider>{ui}</ToastProvider></ImpersonationProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  );

beforeEach(() => {
  Object.values(repo).forEach((f) => f.mockReset());
  repo.getSettings.mockResolvedValue(DEFAULTS);
  repo.setEvent.mockResolvedValue(undefined);
  repo.setLocale.mockResolvedValue(undefined);
  repo.getMyOptOut.mockResolvedValue(false);
  repo.setMyOptOut.mockResolvedValue(undefined);
});

describe('AC-EML-014 Administration email settings', () => {
  it('shows every event off by default and an Admin switches one on', async () => {
    renderUi(<EmailNotificationsSetting />);
    const sw = await screen.findByRole('switch', { name: 'Approval requests' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(screen.getAllByRole('switch')).toHaveLength(4);
    fireEvent.click(sw);
    await waitFor(() => expect(repo.setEvent).toHaveBeenCalledWith('approval_request', true, []));
  });

  it('an enabled event offers extra roles and saves the chosen role', async () => {
    repo.getSettings.mockResolvedValue({ ...DEFAULTS, events: DEFAULTS.events.map((e) => (e.event === 'overdue_item' ? { ...e, enabled: true } : e)) });
    renderUi(<EmailNotificationsSetting />);
    const finance = await screen.findByRole('checkbox', { name: 'Finance' });
    fireEvent.click(finance);
    await waitFor(() => expect(repo.setEvent).toHaveBeenCalledWith('overdue_item', true, ['Finance']));
  });

  it('an Admin changes the email language', async () => {
    renderUi(<EmailNotificationsSetting />);
    const select = await screen.findByLabelText('Email language');
    fireEvent.change(select, { target: { value: 'id' } });
    await waitFor(() => expect(repo.setLocale).toHaveBeenCalledWith('id'));
  });

  it('a non-Admin gets no switch and no language control', async () => {
    renderUi(<EmailNotificationsSetting />, 'Finance');
    await screen.findByText('Approval requests');
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByLabelText('Email language')).toBeNull();
  });

  it('reads in Bahasa Indonesia', async () => {
    renderUi(<EmailNotificationsSetting />, 'Admin', 'id');
    expect(await screen.findByRole('switch', { name: 'Permintaan persetujuan' })).toBeInTheDocument();
    expect(screen.getByText(/Kirim email selain/)).toBeInTheDocument();
    expect(screen.getByLabelText('Bahasa email')).toBeInTheDocument();
  });

  it('a failed load offers a retry', async () => {
    repo.getSettings.mockRejectedValueOnce(new Error('x'));
    renderUi(<EmailNotificationsSetting />);
    expect(await screen.findByText('Email settings could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('switch', { name: 'Approval requests' })).toBeInTheDocument();
  });
});

describe('AC-EML-014 per-user opt-out', () => {
  it('is on by default and opting out saves', async () => {
    renderUi(<EmailOptOutSetting />, 'Finance');
    const sw = await screen.findByRole('switch', { name: 'Send me email notifications' });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(sw);
    await waitFor(() => expect(repo.setMyOptOut).toHaveBeenCalledWith(true));
  });

  it.each([false, true])('labels the stored opt-out state %s without reversing the switch', async (optedOut) => {
    repo.getMyOptOut.mockResolvedValue(optedOut);
    renderUi(<EmailOptOutSetting />, 'Finance');
    const sw = await screen.findByRole('switch', { name: 'Send me email notifications' });
    expect(sw).toHaveAttribute('aria-checked', String(!optedOut));
    expect(screen.getByText('Receive emails from PMO about approvals, overdue items and expiring documents. In-app notifications are not affected.')).toBeInTheDocument();
    expect(screen.getByText(optedOut ? 'Email notifications are off' : 'Email notifications are on')).toBeInTheDocument();
    expect(repo.setMyOptOut).not.toHaveBeenCalled();
  });

  it('reads in Bahasa Indonesia', async () => {
    renderUi(<EmailOptOutSetting />, 'Finance', 'id');
    expect(await screen.findByRole('switch', { name: 'Kirim notifikasi email kepada saya' })).toBeInTheDocument();
  });
});

describe('Email preferences on a settings page', () => {
  it('stages notification polarity until the page Save is selected', async () => {
    renderUi(<SettingsSaveProvider><SettingsSaveAction /><EmailOptOutSetting /></SettingsSaveProvider>);
    const sw = await screen.findByRole('switch', { name: 'Send me email notifications' });
    fireEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(repo.setMyOptOut).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Save', { selector: 'button' }));
    await waitFor(() => expect(repo.setMyOptOut).toHaveBeenCalledWith(true));
  });
  it('saves changed organisation events and locale together without writing while editing', async () => {
    renderUi(<SettingsSaveProvider><SettingsSaveAction /><EmailNotificationsSetting /></SettingsSaveProvider>);
    fireEvent.click(await screen.findByRole('switch', { name: 'Approval requests' }));
    fireEvent.change(screen.getByLabelText('Email language'), { target: { value: 'id' } });
    expect(repo.setEvent).not.toHaveBeenCalled(); expect(repo.setLocale).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Save', { selector: 'button' }));
    await waitFor(() => expect(repo.setLocale).toHaveBeenCalledWith('id'));
    expect(repo.setEvent).toHaveBeenCalledWith('approval_request', true, []);
  });
});

describe('Administration email section', () => {
  it('registers its own route using the organization audience', async () => {
    const { ADMINISTRATION_SECTIONS } = await import('@/src/components/shell/navRegistry');
    const { administratorSectionFor } = await import('@/pages/admin/panels');
    expect(administratorSectionFor('email-notifications')).toBe('email-notifications');
    expect(ADMINISTRATION_SECTIONS.find((entry) => entry.id === 'email-notifications')).toMatchObject({ audience: 'organization' });
  });
  it('retains failed event edits and retries through the shared bar', async () => {
    const { MemoryRouter } = await import('react-router');
    repo.setEvent.mockRejectedValueOnce(new Error('Save failed'));
    renderUi(<MemoryRouter><SettingsSaveProvider administration><SettingsSaveAction /><EmailNotificationsSetting /></SettingsSaveProvider></MemoryRouter>);
    const sw = await screen.findByRole('switch', { name: 'Approval requests' });
    fireEvent.click(sw);
    expect(repo.setEvent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Some changes were not saved. Try again.')).toBeVisible();
    expect(sw).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(repo.setEvent).toHaveBeenCalledTimes(2));
  });
  it('discards staged email changes with the shared reset', async () => {
    const { MemoryRouter } = await import('react-router');
    renderUi(<MemoryRouter><SettingsSaveProvider administration><SettingsSaveAction /><EmailNotificationsSetting /></SettingsSaveProvider></MemoryRouter>);
    const sw = await screen.findByRole('switch', { name: 'Approval requests' });
    fireEvent.click(sw);
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(repo.setEvent).not.toHaveBeenCalled();
  });
});

it('guards email navigation and discards its staged event', async () => {
  const { MemoryRouter, Link } = await import('react-router');
  renderUi(<MemoryRouter initialEntries={['/administration/email-notifications']}><SettingsSaveProvider administration><Link to="/administration/terminology">Terminology</Link><SettingsSaveAction /><EmailNotificationsSetting /></SettingsSaveProvider></MemoryRouter>);
  const sw = await screen.findByRole('switch', { name: 'Approval requests' });
  fireEvent.click(sw);
  fireEvent.click(screen.getByRole('link', { name: 'Terminology' }));
  expect(screen.getByRole('alertdialog')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Stay on this page' }));
  expect(sw).toHaveAttribute('aria-checked', 'true');
  fireEvent.click(screen.getByRole('link', { name: 'Terminology' }));
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(sw).toHaveAttribute('aria-checked', 'false');
  expect(repo.setEvent).not.toHaveBeenCalled();
});

it('clears the save bar when email changes are reverted', async () => {
  const { MemoryRouter } = await import('react-router');
  renderUi(<MemoryRouter><SettingsSaveProvider administration><SettingsSaveAction /><EmailNotificationsSetting /></SettingsSaveProvider></MemoryRouter>);
  const sw = await screen.findByRole('switch', { name: 'Approval requests' });
  fireEvent.click(sw);
  fireEvent.click(sw);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument());
  expect(repo.setEvent).not.toHaveBeenCalled();
});

it('opens the dedicated email panel and saves its event through the Administration bar', async () => {
  const { MemoryRouter } = await import('react-router');
  const { default: EmailNotificationsPanel } = await import('@/pages/admin/panels/EmailNotifications');
  renderUi(<MemoryRouter><SettingsSaveProvider administration><SettingsSaveAction /><EmailNotificationsPanel label={() => 'Email notifications'} isOperator={false} orgId="org-1" /></SettingsSaveProvider></MemoryRouter>);
  fireEvent.click(await screen.findByRole('switch', { name: 'Approval requests' }));
  expect(repo.setEvent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(repo.setEvent).toHaveBeenCalledWith('approval_request', true, []));
});

it('holds remaining email changes and allows Reset if access changes during Save', async () => {
  const { MemoryRouter } = await import('react-router');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = (role: 'Admin' | 'Finance') => (
    <I18nextProvider i18n={i18n('en')}>
      <QueryClientProvider client={client}>
        <ImpersonationProvider realRole={role}><ToastProvider><MemoryRouter>
          <SettingsSaveProvider administration>
            <SettingsSaveAction /><EmailNotificationsSetting showScheduled={false} />
          </SettingsSaveProvider>
        </MemoryRouter></ToastProvider></ImpersonationProvider>
      </QueryClientProvider>
    </I18nextProvider>
  );
  let finish!: () => void;
  repo.setEvent.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
  const view = render(ui('Admin'));
  fireEvent.click(await screen.findByRole('switch', { name: 'Approval requests' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Billing steps' }));
  fireEvent.change(screen.getByLabelText('Email language'), { target: { value: 'id' } });
  expect(screen.getAllByText('Changed')).toHaveLength(3);
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(repo.setEvent).toHaveBeenCalledTimes(1));
  view.rerender(ui('Finance'));
  finish();
  await waitFor(() => expect(client.isMutating()).toBe(0));
  expect(repo.setEvent).toHaveBeenCalledTimes(1);
  expect(repo.setLocale).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  view.rerender(ui('Admin'));
  expect(screen.getByRole('switch', { name: 'Billing steps' })).toHaveAttribute('aria-checked', 'false');
  expect(screen.getByLabelText('Email language')).toHaveValue('en');
});

it('stops the email queue when the first write succeeds but its settings refresh fails', async () => {
  const { MemoryRouter } = await import('react-router');
  repo.getSettings.mockResolvedValueOnce(DEFAULTS).mockRejectedValue(new Error('Unavailable'));
  renderUi(<MemoryRouter><SettingsSaveProvider administration><SettingsSaveAction /><EmailNotificationsSetting showScheduled={false} /></SettingsSaveProvider></MemoryRouter>);
  fireEvent.click(await screen.findByRole('switch', { name: 'Approval requests' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Billing steps' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText('Email settings could not be loaded.');
  expect(repo.setEvent).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

describe('#3546 the email switch while its read is open or failed', () => {
  it('keeps the card and shows loading, never a switch, until the stored choice is known', async () => {
    let answer!: (v: boolean) => void;
    repo.getMyOptOut.mockReturnValueOnce(new Promise<boolean>((resolve) => { answer = resolve; }));
    renderUi(<EmailOptOutSetting />, 'Finance');
    expect(screen.getByRole('region', { name: 'Email notifications' })).toBeInTheDocument();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
    answer(false);
    expect(await screen.findByRole('switch', { name: 'Send me email notifications' })).toBeChecked();
    expect(screen.queryByTestId('liststate-loading')).toBeNull();
  });
  it('keeps the card on a failed read, names what failed, and Retry reads the choice again', async () => {
    repo.getMyOptOut.mockRejectedValueOnce(new Error('down'));
    renderUi(<EmailOptOutSetting />, 'Finance');
    expect(await screen.findByText('Your email setting could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Email notifications' })).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
    repo.getMyOptOut.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('switch', { name: 'Send me email notifications' })).not.toBeChecked();
    expect(repo.getMyOptOut).toHaveBeenCalledTimes(2);
    expect(repo.getSettings).not.toHaveBeenCalled();
    expect(screen.queryByText('Your email setting could not be loaded.')).toBeNull();
  });
});
