import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/** AC-SRC-007: a foreman's new report defaults to the crew they lead; any crew or none can be chosen (docs/specs/site-report-crew-link.spec.md). */
const h = vi.hoisted(() => ({
  userId: 'u1', save: vi.fn(),
  people: [{ id: 'p1', name: 'Roster person', code: 'P-1' }] as unknown[],
  projects: { data: [{ id: 'p1', name: 'Pipeline', short_name: null, project_code: null }] as unknown[] | undefined, isPending: false, isError: false, isFetching: false, refetch: vi.fn() },
  wo: vi.fn(),
  crews: [{ id: 'c1', code: 'CR-1', name: 'Other crew', field_controller_id: 'u9' }, { id: 'c2', code: 'CR-2', name: 'Own crew', field_controller_id: 'u1' }] as unknown[],
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'o1' } }) }));
vi.mock('@/src/hooks/useCrews', () => ({ useCrews: () => ({ data: h.crews }) }));
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: h.projects.data ?? [], status: 'ready', onQueryChange: () => undefined, onOpenChange: () => undefined, onRetry: () => undefined, hasMore: false, onLoadMore: () => undefined }) }));
vi.mock('@/src/hooks/useDailySiteReports', () => ({ useDailySiteReportMutations: () => ({ save: { mutateAsync: h.save, isPending: false } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  workOrder: { list: (id: string) => h.wo(id) },
  dailySiteReport: { listLinkPeople: async () => h.people },
} }));

import { NewSiteReportDialog } from './NewSiteReportDialog';


const pickProject = async (user: ReturnType<typeof userEvent.setup>, id: string) => {
  await user.click(screen.getByRole('combobox', { name: /Project/ }));
  const row = (h.projects.data as Array<{id: string; name: string}>).find((p) => p.id === id)!;
  await user.click(await screen.findByRole('option', { name: new RegExp(row.name) }));
};


const pickFrom = async (user: ReturnType<typeof userEvent.setup>, field: RegExp, option: RegExp) => {
  await user.click(screen.getByRole('combobox', { name: field }));
  await user.click(await screen.findByRole('option', { name: option }));
};
const clearField = async (user: ReturnType<typeof userEvent.setup>, noun: RegExp) => { await user.click(screen.getByRole('button', { name: noun })); };

const open = async () => {
  const user = userEvent.setup();
  const onCreated = vi.fn();
  const view = render(<QueryClientProvider client={new QueryClient()}><NewSiteReportDialog onClose={vi.fn()} onCreated={onCreated} /></QueryClientProvider>);
  await pickProject(user, 'p1');
  await waitFor(() => expect(screen.getByRole('option', { name: /WO-1/ })).toBeInTheDocument());
  await user.selectOptions(screen.getByRole('combobox', { name: /Work order/ }), 'w1');
  return { user, onCreated, view };
};

const ISSUED = [{ id: 'w1', wo_number: 'WO-1', title: 'Pipe run', status: 'Issued' }];
beforeEach(() => {
  h.userId = 'u1'; h.save = vi.fn().mockResolvedValue('r1'); window.localStorage.clear();
  h.projects = { data: [{ id: 'p1', name: 'Pipeline', short_name: null, project_code: null }], isPending: false, isError: false, isFetching: false, refetch: vi.fn() };
  h.wo = vi.fn(async () => ISSUED);
});

describe('NewSiteReportDialog crew', () => {
  it('AC-SRC-007 a foreman\'s report defaults to the crew they lead', async () => {
    const { user } = await open();
    expect(screen.getByRole('combobox', { name: /Crew/ })).toHaveTextContent('Own crew');
    await user.click(screen.getByRole('button', { name: 'Start report' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ workOrderId: 'w1', crewId: 'c2' })));
  });

  it('AC-SRC-007 the foreman may pick another crew, or none', async () => {
    const { user } = await open();
    await clearField(user, /Clear crew/i);
    await user.click(screen.getByRole('button', { name: 'Start report' }));
    await waitFor(() => expect(h.save).toHaveBeenCalled());
    expect(h.save.mock.calls[0][0]).not.toHaveProperty('crewId');
  });

  it('AC-SRC-007 someone who leads no crew starts with no crew', async () => {
    h.userId = 'u2';
    await open();
    expect(screen.getByRole('combobox', { name: /Crew/ })).toHaveTextContent('No crew');
  });

  it('AC-SRC-008 a new report can name a person when no crew applies', async () => {
    const { user } = await open();
    await clearField(user, /Clear crew/i);
    await pickFrom(user, /Person/, /Roster person/);
    await user.click(screen.getByRole('button', { name: 'Start report' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ workOrderId: 'w1', personId: 'p1' })));
    expect(h.save.mock.calls[0][0]).not.toHaveProperty('crewId');
  });
});

const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><NewSiteReportDialog onClose={vi.fn()} onCreated={vi.fn()} /></QueryClientProvider>);

describe('NewSiteReportDialog choice lists (#3546)', () => {






  it('keeps a work order retry beside its field and focused while the choices reload', async () => {
    let finish!: (rows: typeof ISSUED) => void;
    const waiting = new Promise<typeof ISSUED>((resolve) => { finish = resolve; });
    h.wo = vi.fn().mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(waiting);
    mount();
    const user = userEvent.setup();
    await pickProject(user, 'p1');
    const retry = await screen.findByRole('button', { name: 'Retry' });
    const order = screen.getByRole('combobox', { name: /Work order/ });
    expect(order).toHaveAccessibleDescription(/load work orders/i);
    await user.click(retry);
    await waitFor(() => expect(retry).toHaveAttribute('aria-disabled', 'true'));
    expect(retry).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(h.wo).toHaveBeenCalledTimes(2);
    finish(ISSUED);
    expect(await screen.findByRole('option', { name: /WO-1/ })).toBeInTheDocument();
    expect(order).toHaveFocus();
    expect(h.save).not.toHaveBeenCalled();
  });

  it('a failed work order read is distinct from empty, retries that read, and keeps the draft', async () => {
    let fail = true;
    h.wo = vi.fn(async () => { if (fail) throw new Error('boom'); return ISSUED; });
    mount();
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText(/Work date/));
    await user.type(screen.getByLabelText(/Work date/), '2026-12-01');
    await pickProject(user, 'p1');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load work orders"));
    expect(screen.queryByRole('option', { name: 'No open work orders' })).not.toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByRole('option', { name: /WO-1/ })).toBeInTheDocument());
    expect(screen.getByRole('combobox', { name: /Project/ })).toHaveTextContent('Pipeline');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Work date/)).toHaveValue('1 Dec 2026');
  });

  it('an empty work order list is reported as empty, not as a failure', async () => {
    h.wo = vi.fn(async () => []);
    mount();
    const user = userEvent.setup();
    await pickProject(user, 'p1');
    expect(await screen.findByRole('option', { name: 'No open work orders' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('a slow old project response never fills the new project\'s choices', async () => {
    h.projects = { ...h.projects, data: [{ id: 'p1', name: 'One', short_name: null, project_code: null }, { id: 'p2', name: 'Two', short_name: null, project_code: null }] };
    let release: (v: unknown[]) => void = () => {};
    h.wo = vi.fn((id: string) => id === 'p1' ? new Promise((r) => { release = r; }) : Promise.resolve([{ id: 'w2', wo_number: 'WO-2', title: 'Other', status: 'Issued' }]));
    mount();
    const user = userEvent.setup();
    await pickProject(user, 'p1');
    await pickProject(user, 'p2');
    await screen.findByRole('option', { name: /WO-2/ });
    release(ISSUED);
    await Promise.resolve();
    expect(screen.queryByRole('option', { name: /WO-1/ })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: /WO-2/ })).toBeInTheDocument();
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
    await pickFrom(first.user, /Crew/, /Other crew/);
    first.view.unmount();
    const view = again();
    expect(screen.getByRole('combobox', { name: /Project/ })).toHaveTextContent('Pipeline');
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveValue('w1'));
    expect(screen.getByRole('combobox', { name: /Crew/ })).toHaveTextContent('Other crew');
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
    expect(screen.getByRole('combobox', { name: /Project/ })).not.toHaveTextContent('Pipeline');
  });

  it('a saved work order that is no longer open, a person who left and an archived crew count as empty; "No crew" stays', async () => {
    seed({ workOrderId: 'w-closed', crewId: 'c-archived', personId: 'gone' });
    again();
    await waitFor(() => expect(screen.getByRole('option', { name: /WO-1/ })).toBeInTheDocument());
    expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveValue('');
    expect(screen.getByRole('combobox', { name: /Crew/ })).toHaveTextContent('Own crew');
  });

  it('a saved "No crew" with a person is restored as chosen', async () => {
    seed({ workOrderId: 'w1', crewId: '', personId: 'p1' });
    again();
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveValue('w1'));
    expect(screen.getByRole('combobox', { name: /Crew/ })).toHaveTextContent('No crew');
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Person/ })).toHaveTextContent('Roster person'));
  });
});
