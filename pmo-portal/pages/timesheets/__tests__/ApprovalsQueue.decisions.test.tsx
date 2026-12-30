/**
 * OE-04 — the individual timesheet approve/return flow, pinned end-to-end from the
 * TimesheetApprovalPreview (panel + inline surfaces): the confirm-gated write (nothing fires on
 * a single click), the exact success toast per action, and the separation-of-duties rule, which
 * the approve confirm always states in its description.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter } from 'react-router';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';

const { queue, approveMutate, rejectMutate } = vi.hoisted(() => ({
  queue: {
    data: [
      {
        id: 's1',
        status: 'Submitted',
        week_start_date: '2026-06-01',
        owner: { full_name: 'Dana Report' },
        entries: [
          { project_id: 'p-1', entry_date: '2026-06-01', hours: 8 },
          { project_id: 'p-1', entry_date: '2026-06-02', hours: 4 },
        ],
      },
    ] as Array<Record<string, unknown>>,
  },
  approveMutate: vi.fn(),
  rejectMutate: vi.fn(),
}));

vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useTimesheetMutations: () => ({
    approve: { mutateAsync: approveMutate, isPending: false },
    reject: { mutateAsync: rejectMutate, isPending: false },
  }),
}));

import { DecisionBarProvider } from '@/src/components/blocks/DecisionBar';
import { TimesheetApprovalPreview } from '../ApprovalsQueue';

const sheet = queue.data[0] as unknown as Parameters<typeof TimesheetApprovalPreview>[0]['sheet'];

const renderPreview = (
  surface: 'panel' | 'inline',
  role: Parameters<typeof ImpersonationProvider>[0]['realRole'] = 'Project Manager',
) =>
  render(
    <MemoryRouter>
      <ImpersonationProvider realRole={role}>
        <ToastProvider>
          <TimesheetApprovalPreview sheet={sheet} surface={surface} onRetryEvidence={() => undefined} />
        </ToastProvider>
      </ImpersonationProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  approveMutate.mockReset();
  rejectMutate.mockReset();
  approveMutate.mockResolvedValue(undefined);
  rejectMutate.mockResolvedValue(undefined);
});

it('closes a pending decision when its evidence disappears, and it stays closed when the evidence returns', async () => {
  const tree = (current: typeof sheet) => <MemoryRouter><ImpersonationProvider realRole="Project Manager"><ToastProvider>
    <TimesheetApprovalPreview sheet={current} onRetryEvidence={() => undefined} />
  </ToastProvider></ImpersonationProvider></MemoryRouter>;
  const view = render(tree(sheet));
  await userEvent.click(screen.getByRole('button', { name: /^approve$/i }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  view.rerender(tree({ ...sheet, entries: undefined as never }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  view.rerender(tree(sheet));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(approveMutate).not.toHaveBeenCalled();
  expect(rejectMutate).not.toHaveBeenCalled();
});

it('localizes the decision and its confirmation with the owner name', async () => {
  const i18n = i18next.createInstance();
  const resources = Object.fromEntries(['en', 'id'].map((lng) => [lng, Object.fromEntries(['common', 'timesheets'].map((ns) => [ns, JSON.parse(readFileSync(join(process.cwd(), `public/locales/${lng}/${ns}.json`), 'utf8'))]))]));
  await i18n.init({ lng: 'id', fallbackLng: 'en', defaultNS: 'common', fallbackNS: 'common', resources });
  render(<I18nextProvider i18n={i18n}><MemoryRouter><ImpersonationProvider realRole="Project Manager"><ToastProvider>
    <TimesheetApprovalPreview sheet={sheet} onRetryEvidence={() => undefined} />
  </ToastProvider></ImpersonationProvider></MemoryRouter></I18nextProvider>);
  await userEvent.click(screen.getByRole('button', { name: 'Setujui' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Setujui minggu Dana Report?');
});

describe('OE-04 — approve/return from the TimesheetApprovalPreview', () => {
  it('panel: approve is confirm-gated and fires the approve mutation with its toast', async () => {
    const user = userEvent.setup();
    renderPreview('panel');

    expect(screen.queryByText('Policy: a different person approves each timesheet.')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /approve/i }));
    expect(approveMutate).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Approve Dana Report's week\?/)).toBeInTheDocument();
    // The separation-of-duties rule is stated in the confirm itself.
    expect(within(dialog).getByText(/separation of duties is enforced/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(approveMutate).toHaveBeenCalledWith({ id: 's1' }));
    expect(await findToastAnnouncement('status', /timesheet approved/i)).toBeInTheDocument();
    expect(await findToastAnnouncement('status', /Dana Report's week approved/i)).toBeInTheDocument();
  });

  it('cancelling the confirm writes nothing', async () => {
    const user = userEvent.setup();
    renderPreview('panel');

    await user.click(screen.getByRole('button', { name: /approve/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /cancel/i }));

    expect(approveMutate).not.toHaveBeenCalled();
    expect(rejectMutate).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('panel: return asks for a reason and fires the reject mutation with it', async () => {
    const user = userEvent.setup();
    renderPreview('panel');

    await user.click(screen.getByRole('button', { name: /return/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Return Dana Report's timesheet/)).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/Reason for returning/), 'Wrong project on Monday');
    await user.click(within(dialog).getByRole('button', { name: 'Return' }));
    await waitFor(() => expect(rejectMutate).toHaveBeenCalledWith({ id: 's1', notes: 'Wrong project on Monday' }));
    expect(await findToastAnnouncement('status', 'Returned')).toBeInTheDocument();
    expect(await findToastAnnouncement('status', /Sent back to Dana Report for changes/i)).toBeInTheDocument();
  });

  it('inline surface keeps the decisions and shows no policy paragraph', async () => {
    const user = userEvent.setup();
    renderPreview('inline');

    expect(screen.queryByText('Policy: a different person approves each timesheet.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /approve/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /return/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /approve/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(approveMutate).toHaveBeenCalledWith({ id: 's1' }));
    expect(await findToastAnnouncement('status', /timesheet approved/i)).toBeInTheDocument();
  });

  it('a non-approver sees the preview without approve/return buttons', () => {
    // The panel preview infers the approver gate from the real role (no eligibleFromQueue).
    renderPreview('panel', 'Finance');
    expect(screen.queryByRole('button', { name: /approve/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /return/i })).not.toBeInTheDocument();
  });

  it('an approve refusal keeps the dialog open with the classified error, not the raw message', async () => {
    const user = userEvent.setup();
    const pgPermissionError = Object.assign(new Error('permission denied for table timesheets'), {
      code: '42501',
    });
    approveMutate.mockRejectedValueOnce(pgPermissionError);
    renderPreview('panel');

    await user.click(screen.getByRole('button', { name: /approve/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(await findToastAnnouncement('alert', /you don't have permission to do that/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /permission denied for table timesheets/i })).not.toBeInTheDocument();
    expect(within(await screen.findByRole('dialog')).getByRole('alert')).toHaveTextContent("You don't have permission to do that.");
  });
});

it('blocks approval and explains when a submitted week belongs to the viewer', () => {
  render(<MemoryRouter><ImpersonationProvider realRole="Project Manager"><ToastProvider>
    <TimesheetApprovalPreview sheet={{ ...sheet, user_id: 'me' }} viewerId="me" onRetryEvidence={() => undefined} />
  </ToastProvider></ImpersonationProvider></MemoryRouter>);
  expect(screen.getByRole('button', { name: /^approve$/i })).toBeDisabled();
  expect(screen.getByText(/another user must approve/i)).toBeInTheDocument();
});

it('places the timesheet decision bar after its hours evidence', () => {
  renderPreview('panel');
  const bar = screen.getByRole('group', { name: /decision for dana report/i });
  expect(within(bar).getByRole('button', { name: /^approve$/i })).toBeEnabled();
});

it('names the next item in the success message', async () => {
  render(<MemoryRouter><ImpersonationProvider realRole="Project Manager"><ToastProvider>
    <TimesheetApprovalPreview sheet={sheet} onDecided={() => 'Next purchase'} onRetryEvidence={() => undefined} />
  </ToastProvider></ImpersonationProvider></MemoryRouter>);
  await userEvent.click(screen.getByRole('button', { name: /^approve$/i }));
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^approve$/i }));
  expect(await findToastAnnouncement('status', /next: next purchase/i)).toBeInTheDocument();
});

it('disables both timesheet decisions and offers retry when the hours evidence is missing', async () => {
  const retry = vi.fn();
  render(<MemoryRouter><ImpersonationProvider realRole="Project Manager"><ToastProvider>
    <TimesheetApprovalPreview sheet={{ ...sheet, entries: undefined as never }} onRetryEvidence={retry} />
  </ToastProvider></ImpersonationProvider></MemoryRouter>);
  expect(screen.getByRole('button', { name: /^approve$/i })).toBeDisabled();
  expect(screen.getByRole('button', { name: /^return$/i })).toBeDisabled();
  expect(screen.getByText(/evidence has not loaded/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /retry/i }));
  expect(retry).toHaveBeenCalledOnce();
});

it('places timesheet actions in the shared queue bar', () => {
  const Harness = () => {
    const [target, setTarget] = React.useState<HTMLDivElement | null>(null);
    return <DecisionBarProvider target={target}><section aria-label="Evidence"><TimesheetApprovalPreview sheet={sheet} onRetryEvidence={() => undefined} /></section><div ref={setTarget} role="region" aria-label="Decision bar" /></DecisionBarProvider>;
  };
  render(<MemoryRouter><ImpersonationProvider realRole="Project Manager"><ToastProvider><Harness /></ToastProvider></ImpersonationProvider></MemoryRouter>);
  expect(within(screen.getByRole('region', { name: 'Decision bar' })).getByRole('button', { name: /^approve$/i })).toBeEnabled();
  expect(within(screen.getByRole('region', { name: 'Evidence' })).queryByRole('button', { name: /^approve$/i })).toBeNull();
});

it('keeps both decisions disabled for the submitter in the shared decision bar', async () => {
  const ownSheet = { ...sheet, user_id: 'viewer' };
  const Harness = () => {
    const [target, setTarget] = React.useState<HTMLDivElement | null>(null);
    return <DecisionBarProvider target={target}><TimesheetApprovalPreview sheet={ownSheet} viewerId="viewer" eligibleFromQueue onRetryEvidence={() => undefined} /><div ref={setTarget} role="region" aria-label="Decision bar" /></DecisionBarProvider>;
  };
  render(<MemoryRouter><ImpersonationProvider realRole="Project Manager"><ToastProvider><Harness /></ToastProvider></ImpersonationProvider></MemoryRouter>);
  const bar = within(screen.getByRole('region', { name: 'Decision bar' }));
  expect(bar.getByRole('button', { name: /^approve$/i })).toBeDisabled();
  expect(bar.getByRole('button', { name: /^return$/i })).toBeDisabled();
  expect(screen.getByText(/another user must approve it/i)).toBeVisible();
  expect(approveMutate).not.toHaveBeenCalled();
  expect(rejectMutate).not.toHaveBeenCalled();
});
