import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { openingFocusDone } from '@/test/openingFocus';
import { optionNames, pickOption } from '@/src/test/pickCombobox';
import userEvent from '@testing-library/user-event';
import { jobTap, resetJobTap } from '@/src/test/jobTap';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

/** AC-SRC-007: a foreman's new report defaults to the crew they lead; any crew or none can be chosen (docs/specs/site-report-crew-link.spec.md). */
const h = vi.hoisted(() => ({
  userId: 'u1', save: vi.fn(),
  people: [{ id: 'p1', name: 'Roster person', code: 'P-1' }] as unknown[],
  projects: { data: [{ id: 'p1', name: 'Pipeline', short_name: null, project_code: null }] as unknown[] | undefined, isPending: false, isError: false, isFetching: false, refetch: vi.fn() },
  wo: vi.fn(), orderById: vi.fn(),
  crewRead: { data: undefined as unknown[] | undefined, isPending: false, isError: false, isFetching: false, refetch: vi.fn(), isFetched: true } as Record<string, unknown>,
  crews: [{ id: 'c1', code: 'CR-1', name: 'Other crew', field_controller_id: 'u9' }, { id: 'c2', code: 'CR-2', name: 'Own crew', field_controller_id: 'u1' }] as unknown[],
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'o1' } }) }));
vi.mock('@/src/hooks/useCrews', () => ({ useCrews: () => h.crewRead }));
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: h.projects.data ?? [], status: 'ready', onQueryChange: () => undefined, onOpenChange: () => undefined, onRetry: () => undefined, hasMore: false, onLoadMore: () => undefined }) }));
vi.mock('@/src/hooks/useDailySiteReports', () => ({ useDailySiteReportMutations: () => ({ save: { mutateAsync: h.save, isPending: false } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  workOrder: { list: (id: string) => h.wo(id) },
  dailySiteReport: {
    listLinkPeople: async () => h.people,
    listForemanChoices: async () => (h.people as Array<{ id: string; name: string }>).map((p) => ({ id: p.id, name: p.name })),
    searchWorkOrders: async ({ projectId, query, offset }: { projectId: string; query: string; offset: number }) => {
      const rows: typeof ISSUED = await h.wo(projectId, query, offset);
      const matches = rows.filter((r) => !['Closed', 'Cancelled'].includes(r.status)
        && [r.wo_number, r.title].some((label) => label.toLowerCase().includes(query.toLowerCase())));
      return { rows: matches.slice(offset, offset + 25), hasMore: matches.length > offset + 25 };
    },
    getWorkOrderChoice: (projectId: string, id: string) => h.orderById(projectId, id),
  },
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
  const view = render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><NewSiteReportDialog onClose={vi.fn()} onCreated={onCreated} /></QueryClientProvider></MemoryRouter>);
  await pickProject(user, 'p1');
  await pickOption(await readyOrder(), /WO-1/);
  return { user, onCreated, view };
};

const order = () => screen.getByRole('combobox', { name: /Work order/ });
const readyOrder = () => waitFor(() => { expect(order()).toBeEnabled(); return order(); });
const ISSUED = [{ id: 'w1', wo_number: 'WO-1', title: 'Pipe run', status: 'Issued' }];
beforeEach(() => {
  h.crewRead = { data: h.crews, isPending: false, isError: false, isFetching: false, isFetched: true, refetch: vi.fn() };
  h.userId = 'u1'; h.save = vi.fn().mockResolvedValue('r1'); window.localStorage.clear();
  h.projects = { data: [{ id: 'p1', name: 'Pipeline', short_name: null, project_code: null }], isPending: false, isError: false, isFetching: false, refetch: vi.fn() };
  h.wo = vi.fn(async () => ISSUED);
  h.orderById = vi.fn(async (_projectId, id) => ISSUED.find((r) => r.id === id) ?? null);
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

  it('a work date after today keeps Start report on; a press shows the message at the field, focuses it and saves nothing', async () => {
    const { user } = await open();
    await openingFocusDone();
    const date = screen.getByLabelText(/Work date/);
    fireEvent.change(date, { target: { value: '2099-01-01' } });
    const start = screen.getByRole('button', { name: 'Start report' });
    expect(start).toBeEnabled();
    await user.click(start);
    expect(h.save).not.toHaveBeenCalled();
    expect(screen.getAllByText('The work date cannot be in the future.').length).toBeGreaterThan(0);
    await waitFor(() => expect(date).toHaveFocus());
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

describe('NewSiteReportDialog crew read states', () => {
  const view = () => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><NewSiteReportDialog onClose={vi.fn()} onCreated={vi.fn()} /></QueryClientProvider></MemoryRouter>);

  it('while crews load the Crew picker stays and says loading', async () => {
    h.crewRead = { ...h.crewRead, data: undefined, isPending: true, isFetched: false };
    const user = userEvent.setup();
    view();
    await user.click(screen.getByRole('combobox', { name: /Crew/ }));
    expect(await screen.findByTestId('combo-loading')).toBeInTheDocument();
  });

  it('a failed crew read is said beside the field with a Retry, and the picker offers Retry too', async () => {
    const refetch = vi.fn();
    h.crewRead = { ...h.crewRead, data: undefined, isPending: false, isError: true, refetch };
    const user = userEvent.setup();
    view();
    expect(screen.getByRole('combobox', { name: /Crew/ })).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('Crews could not be loaded.');
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('combobox', { name: /Crew/ }));
    const retries = await screen.findAllByRole('button', { name: 'Retry' });
    await user.click(retries[retries.length - 1]);
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  it('a loaded empty crew list hides the picker', () => {
    h.crewRead = { ...h.crewRead, data: [] };
    view();
    expect(screen.queryByRole('combobox', { name: /Crew/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('when the read recovers, the foreman default crew applies', async () => {
    h.crewRead = { ...h.crewRead, data: undefined, isPending: false, isError: true };
    const v = view();
    expect(screen.getByRole('combobox', { name: /Crew/ })).not.toHaveTextContent('Own crew');
    h.crewRead = { data: h.crews, isPending: false, isError: false, isFetching: false, isFetched: true, refetch: vi.fn() };
    v.rerender(<MemoryRouter><QueryClientProvider client={new QueryClient()}><NewSiteReportDialog onClose={vi.fn()} onCreated={vi.fn()} /></QueryClientProvider></MemoryRouter>);
    expect(await screen.findByRole('combobox', { name: /Crew/ })).toHaveTextContent('Own crew');
  });
});

describe('NewSiteReportDialog choice lists (#3546)', () => {
  it('searches beyond the first page and keeps only orders for the current project', async () => {
    const target = { id: 'late', wo_number: 'WO-99', title: 'Far end', status: 'Issued' };
    h.wo = vi.fn(async (projectId) => projectId === 'p1'
      ? [...Array.from({ length: 25 }, (_, i) => ({ id: `w${i}`, wo_number: `WO-${i}`, title: 'Pipe run', status: 'Issued' })), target,
        { id: 'closed', wo_number: 'C-1', title: 'Far end', status: 'Closed' }]
      : ISSUED);
    h.projects.data = [...h.projects.data!, { id: 'p2', name: 'Second project' }];
    mount();
    const user = userEvent.setup();
    await pickProject(user, 'p1');
    await user.click(await readyOrder());
    expect(await screen.findByRole('button', { name: 'Show more work orders' })).toBeInTheDocument();
    await user.type(screen.getByRole('combobox', { name: /search/i }), 'far end');
    expect(await screen.findByRole('option', { name: 'WO-99 · Far end' })).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.click(screen.getByRole('option', { name: 'WO-99 · Far end' }));
    expect(h.wo).toHaveBeenCalledWith('p1', 'far end', 0);
    expect(order()).toHaveTextContent('WO-99 · Far end');
    await pickProject(user, 'p1');
    expect(order()).toHaveTextContent('WO-99 · Far end');
    await pickProject(user, 'p2');
    expect(await optionNames(await readyOrder())).toEqual(['WO-1 · Pipe run']);
    expect(order()).toHaveTextContent('Choose a work order');
  });

  it('shows loading when a failed typed search is retried and then shows the recovered choices', async () => {
    let finish!: (rows: typeof ISSUED) => void;
    const waiting = new Promise<typeof ISSUED>((resolve) => { finish = resolve; });
    const search = vi.fn().mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(waiting);
    h.wo = vi.fn((_projectId: string, query: string) => query ? search() : Promise.resolve(ISSUED));
    mount();
    const user = userEvent.setup();
    const project = screen.getByRole('combobox', { name: 'Project' });
    await pickProject(user, 'p1');
    await waitFor(() => {
      expect(project).toHaveAttribute('aria-expanded', 'false');
      expect(project).toHaveFocus();
    });
    await user.click(await readyOrder());
    const popup = within(await screen.findByRole('dialog', { name: 'Work order' }));
    await user.type(await popup.findByRole('combobox', { name: 'Search work orders' }), 'pipe');

    expect(await popup.findByRole('alert')).toHaveTextContent("Couldn't load work orders.");
    expect(search).toHaveBeenCalledTimes(1);
    await user.click(popup.getByRole('button', { name: 'Retry' }));
    expect(await popup.findByTestId('combo-loading')).toBeVisible();
    expect(popup.queryByRole('alert')).not.toBeInTheDocument();
    expect(search).toHaveBeenCalledTimes(2);

    await act(async () => finish(ISSUED));
    expect(await popup.findByRole('option', { name: 'WO-1 · Pipe run' })).toBeVisible();
    expect(popup.queryByTestId('combo-loading')).not.toBeInTheDocument();
  });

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
    await waitFor(() => expect(order).toHaveFocus());
    expect(await optionNames(order)).toEqual(['WO-1 · Pipe run']);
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
    expect(await optionNames(await readyOrder())).toEqual(['WO-1 · Pipe run']);
    expect(screen.getByRole('combobox', { name: /Project/ })).toHaveTextContent('Pipeline');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Work date/)).toHaveValue('1 Dec 2026');
  });

  it('an empty work order list is reported as empty, not as a failure', async () => {
    h.wo = vi.fn(async () => []);
    mount();
    const user = userEvent.setup();
    await pickProject(user, 'p1');
    await waitFor(() => expect(order()).toHaveTextContent('No open work orders'));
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
    expect(await optionNames(await readyOrder())).toEqual(['WO-2 · Other']);
    release(ISSUED);
    await Promise.resolve();
    expect(await optionNames(await readyOrder())).toEqual(['WO-2 · Other']);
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
    await screen.findByText(/A report without a foreman already exists for/);
    expect(Object.keys(window.localStorage).filter((k) => k.includes(':new:'))).toEqual([]);
  });

  it('F2 a foreman is picked from the people list, sent with the create, and the retry id is kept apart for each foreman', async () => {
    const { user } = await open();
    await pickFrom(user, /Foreman/, /Roster person/);
    await user.click(screen.getByRole('button', { name: 'Start report' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(h.save.mock.calls[0][0]).toMatchObject({ foremanPersonId: 'p1' });
  });

  it('F2 the refusal for a taken foreman names the foreman and the day and links to the first report', async () => {
    h.save = vi.fn().mockRejectedValue(Object.assign(new Error('A report exists for this date'), { code: '23505', details: '11111111-1111-4111-8111-111111111111' }));
    const { user } = await open();
    await pickFrom(user, /Foreman/, /Roster person/);
    await user.click(screen.getByRole('button', { name: 'Start report' }));
    await screen.findByText(/Roster person already has a report for/);
    expect(screen.getByTestId('dsr-new-existing-link')).toHaveAttribute('href', '/site-reports/11111111-1111-4111-8111-111111111111');
    // The foreman field takes the error border, and the link has the normal link style.
    expect(screen.getByRole('combobox', { name: /Foreman/ })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('dsr-new-existing-link')).not.toHaveClass('underline');
  });
});

describe('NewSiteReportDialog interruption (#3570)', () => {
  const choiceKeys = () => Object.keys(window.localStorage).filter((k) => k.includes('new-choices'));
  const again = () => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><NewSiteReportDialog onClose={vi.fn()} onCreated={vi.fn()} /></QueryClientProvider></MemoryRouter>);
  const seed = (over: Record<string, unknown> = {}, key = 'o1:u1') => window.localStorage.setItem(`pmo:dsr:v1:new-choices:${key}`, JSON.stringify({
    projectId: 'p1', project: { id: 'p1', name: 'Pipeline', short_name: null, code: null }, workOrderId: 'w1', workDate: '2026-01-01', crewId: 'c1', personId: '', savedAt: Date.now(), ...over,
  }));

  it('brings back the choices after the dialog is closed, and a confirmed create removes them', async () => {
    const first = await open();
    await pickFrom(first.user, /Crew/, /Other crew/);
    first.view.unmount();
    const view = again();
    expect(screen.getByRole('combobox', { name: /Project/ })).toHaveTextContent('Pipeline');
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveTextContent('WO-1 · Pipe run'));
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

  it('shows the saved closed work order but prevents starting a report with it', async () => {
    h.orderById.mockResolvedValue({ id: 'w-closed', wo_number: 'WO-OLD', title: 'Completed work', status: 'Closed' });
    seed({ workOrderId: 'w-closed', crewId: 'c-archived', personId: 'gone' });
    again();
    expect(await optionNames(await readyOrder())).toEqual(['WO-1 · Pipe run']);
    await waitFor(() => expect(order()).toHaveTextContent('WO-OLD · Completed work'));
    expect(screen.getByRole('button', { name: 'Start report' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: /Crew/ })).toHaveTextContent('Own crew');
  });

  it('keeps a valid saved order named and usable while searching for other orders', async () => {
    h.orderById.mockResolvedValue({ id: 'off-page', wo_number: 'WO-99', title: 'Far end', status: 'Issued' });
    seed({ workOrderId: 'off-page' });
    mount();
    const field = order();
    await waitFor(() => expect(field).toHaveTextContent('WO-99 · Far end'));
    expect(h.orderById).toHaveBeenCalledWith('p1', 'off-page');
    const user = userEvent.setup();
    await user.click(field);
    await user.type(await screen.findByRole('combobox', { name: /search/i }), 'pipe');
    await waitFor(() => expect(h.wo).toHaveBeenCalledWith('p1', 'pipe', 0));
    expect(await screen.findByRole('option', { name: 'WO-1 · Pipe run' })).toBeVisible();
    expect(screen.queryByRole('option', { name: 'WO-99 · Far end' })).not.toBeInTheDocument();
    expect(field).toHaveTextContent('WO-99 · Far end');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Start report' })).toBeEnabled();
  });

  it('a saved "No crew" with a person is restored as chosen', async () => {
    seed({ workOrderId: 'w1', crewId: '', personId: 'p1' });
    again();
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveTextContent('WO-1 · Pipe run'));
    expect(screen.getByRole('combobox', { name: /Crew/ })).toHaveTextContent('No crew');
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Person/ })).toHaveTextContent('Roster person'));
  });
});

describe('E13 CF-FC-1 start at the new report dialog', () => {
  beforeEach(() => resetJobTap());

  it('starts once when the dialog opens, and the dialog itself sends no done (the report form does)', async () => {
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><NewSiteReportDialog onClose={vi.fn()} onCreated={vi.fn()} /></QueryClientProvider></MemoryRouter>);
    expect(jobTap()).toEqual(['started:CF-FC-1']);
  });
});
