import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/** AC-SRC-007: a foreman's new report defaults to the crew they lead; any crew or none can be chosen (docs/specs/site-report-crew-link.spec.md). */
const h = vi.hoisted(() => ({
  userId: 'u1', save: vi.fn(),
  people: [{ id: 'p1', name: 'Roster person', code: 'P-1' }] as unknown[],
  crews: [{ id: 'c1', code: 'CR-1', name: 'Other crew', field_controller_id: 'u9' }, { id: 'c2', code: 'CR-2', name: 'Own crew', field_controller_id: 'u1' }] as unknown[],
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'o1' } }) }));
vi.mock('@/src/hooks/useCrews', () => ({ useCrews: () => ({ data: h.crews }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [{ id: 'p1', name: 'Pipeline', short_name: null, code: null }] }) }));
vi.mock('@/src/hooks/useDailySiteReports', () => ({ useDailySiteReportMutations: () => ({ save: { mutateAsync: h.save, isPending: false } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  workOrder: { list: async () => [{ id: 'w1', wo_number: 'WO-1', title: 'Pipe run', status: 'Issued' }, { id: 'w-closed', wo_number: 'WO-2', title: 'Closed', status: 'Closed' }] },
  dailySiteReport: { listLinkPeople: async () => h.people },
} }));

import { NewSiteReportDialog } from './NewSiteReportDialog';

const open = async () => {
  const user = userEvent.setup();
  const onCreated = vi.fn();
  const view = render(<QueryClientProvider client={new QueryClient()}><NewSiteReportDialog onClose={vi.fn()} onCreated={onCreated} /></QueryClientProvider>);
  await user.selectOptions(screen.getByRole('combobox', { name: /Project/ }), 'p1');
  await waitFor(() => expect(screen.getByRole('option', { name: /WO-1/ })).toBeInTheDocument());
  await user.selectOptions(screen.getByRole('combobox', { name: /Work order/ }), 'w1');
  return { user, onCreated, view };
};

beforeEach(() => { window.localStorage.clear(); h.userId = 'u1'; h.save = vi.fn().mockResolvedValue('r1'); });

describe('NewSiteReportDialog crew', () => {
  it('AC-SRC-007 a foreman\'s report defaults to the crew they lead', async () => {
    const { user } = await open();
    expect(screen.getByRole('combobox', { name: /Crew/ })).toHaveValue('c2');
    await user.click(screen.getByRole('button', { name: 'Start report' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ workOrderId: 'w1', crewId: 'c2' })));
  });

  it('AC-SRC-007 the foreman may pick another crew, or none', async () => {
    const { user } = await open();
    await user.selectOptions(screen.getByRole('combobox', { name: /Crew/ }), '');
    await user.click(screen.getByRole('button', { name: 'Start report' }));
    await waitFor(() => expect(h.save).toHaveBeenCalled());
    expect(h.save.mock.calls[0][0]).not.toHaveProperty('crewId');
  });

  it('AC-SRC-007 someone who leads no crew starts with no crew', async () => {
    h.userId = 'u2';
    await open();
    expect(screen.getByRole('combobox', { name: /Crew/ })).toHaveValue('');
  });

  it('AC-SRC-008 a new report can name a person when no crew applies', async () => {
    const { user } = await open();
    await user.selectOptions(screen.getByRole('combobox', { name: /Crew/ }), '');
    const person = await screen.findByRole('combobox', { name: /Person/ });
    await user.selectOptions(person, 'p1');
    await user.click(screen.getByRole('button', { name: 'Start report' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ workOrderId: 'w1', personId: 'p1' })));
    expect(h.save.mock.calls[0][0]).not.toHaveProperty('crewId');
  });
});

describe('#3570 a lost reply to Start report', () => {
  it('a retry in a reopened dialog sends the same request id, so the server returns the one report; a success clears it', async () => {
    h.save = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue('r1');
    const first = await open();
    await first.user.click(screen.getByRole('button', { name: 'Start report' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    first.view.unmount();
    const second = await open();
    await second.user.click(screen.getByRole('button', { name: 'Start report' }));
    await waitFor(() => expect(second.onCreated).toHaveBeenCalledWith('r1'));
    const [a, b] = h.save.mock.calls.map((c) => c[0].clientRequestId);
    expect(a).toBeTruthy();
    expect(b).toBe(a);
    expect(window.localStorage.length).toBe(0);
  });

  it('a refusal because a report already exists does not keep the request id', async () => {
    h.save = vi.fn().mockRejectedValue(Object.assign(new Error('A report exists for this date'), { code: '23505' }));
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Start report' }));
    await screen.findByText('A report exists for this date');
    expect(Object.keys(window.localStorage).filter((k) => k.includes(':new:'))).toEqual([]);
  });
});

describe('NewSiteReportDialog interruption (#3570)', () => {
  const choiceKeys = () => Object.keys(window.localStorage).filter((k) => k.includes('new-choices'));
  const again = () => render(<QueryClientProvider client={new QueryClient()}><NewSiteReportDialog onClose={vi.fn()} onCreated={vi.fn()} /></QueryClientProvider>);
  const seed = (over: Record<string, unknown> = {}, key = 'o1:u1') => window.localStorage.setItem(`pmo:dsr:v1:new-choices:${key}`, JSON.stringify({
    projectId: 'p1', project: { id: 'p1', name: 'Pipeline', short_name: null, code: null }, workOrderId: 'w1', workDate: '2026-01-01', crewId: 'c1', personId: '', savedAt: Date.now(), ...over,
  }));

  it('brings back the choices after the dialog is closed, and a confirmed create removes them', async () => {
    const first = await open();
    await first.user.selectOptions(screen.getByRole('combobox', { name: /Crew/ }), 'c1');
    first.view.unmount();
    const view = again();
    expect(screen.getByRole('combobox', { name: /Project/ })).toHaveValue('p1');
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveValue('w1'));
    expect(screen.getByRole('combobox', { name: /Crew/ })).toHaveValue('c1');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Start report' }));
    await waitFor(() => expect(h.save).toHaveBeenCalled());
    await waitFor(() => expect(choiceKeys()).toEqual([]));
    view.unmount();
  });

  it('Start over removes the saved choices on purpose', async () => {
    const { user } = await open();
    expect(choiceKeys()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.getByRole('combobox', { name: /Work order/ })).toBeDisabled();
    expect(choiceKeys()).toEqual([]);
  });

  it('another user or organisation does not see these choices', () => {
    seed();
    h.userId = 'u2';
    again();
    expect(screen.getByRole('combobox', { name: /Work order/ })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: /Project/ })).toHaveValue('');
  });

  it('a saved work order that is no longer open, a person who left and an archived crew count as empty; "No crew" stays', async () => {
    seed({ workOrderId: 'w-closed', crewId: 'c-archived', personId: 'gone' });
    again();
    await waitFor(() => expect(screen.getByRole('option', { name: /WO-1/ })).toBeInTheDocument());
    expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveValue('');
    expect(screen.getByRole('combobox', { name: /Crew/ })).toHaveValue('c2');
  });

  it('a saved "No crew" with a person is restored as chosen', async () => {
    seed({ workOrderId: 'w1', crewId: '', personId: 'p1' });
    again();
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveValue('w1'));
    expect(screen.getByRole('combobox', { name: /Crew/ })).toHaveValue('');
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Person/ })).toHaveValue('p1'));
  });
});
