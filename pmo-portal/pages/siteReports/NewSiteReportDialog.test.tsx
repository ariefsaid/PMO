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
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => h.projects }));
vi.mock('@/src/hooks/useDailySiteReports', () => ({ useDailySiteReportMutations: () => ({ save: { mutateAsync: h.save, isPending: false } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  workOrder: { list: (id: string) => h.wo(id) },
  dailySiteReport: { listLinkPeople: async () => h.people },
} }));

import { NewSiteReportDialog } from './NewSiteReportDialog';

const open = async () => {
  const user = userEvent.setup();
  const onCreated = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><NewSiteReportDialog onClose={vi.fn()} onCreated={onCreated} /></QueryClientProvider>);
  await user.selectOptions(screen.getByRole('combobox', { name: /Project/ }), 'p1');
  await waitFor(() => expect(screen.getByRole('option', { name: /WO-1/ })).toBeInTheDocument());
  await user.selectOptions(screen.getByRole('combobox', { name: /Work order/ }), 'w1');
  return { user, onCreated };
};

const ISSUED = [{ id: 'w1', wo_number: 'WO-1', title: 'Pipe run', status: 'Issued' }];
beforeEach(() => {
  h.userId = 'u1'; h.save = vi.fn().mockResolvedValue('r1');
  h.projects = { data: [{ id: 'p1', name: 'Pipeline', short_name: null, project_code: null }], isPending: false, isError: false, isFetching: false, refetch: vi.fn() };
  h.wo = vi.fn(async () => ISSUED);
});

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

const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><NewSiteReportDialog onClose={vi.fn()} onCreated={vi.fn()} /></QueryClientProvider>);

describe('NewSiteReportDialog choice lists (#3546)', () => {
  it('shows loading, not a blank field, while projects load', () => {
    h.projects = { ...h.projects, data: undefined, isPending: true };
    mount();
    expect(screen.getByRole('option', { name: 'Loading projects…' })).toBeInTheDocument();
  });

  it('a failed project list says so and retries only the projects, once while fetching', async () => {
    h.projects = { ...h.projects, data: undefined, isPending: false, isError: true };
    const { rerender } = mount();
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load projects");
    expect(screen.queryByText('No projects available')).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.projects.refetch).toHaveBeenCalledTimes(1);
    expect(h.wo).not.toHaveBeenCalled();
    h.projects = { ...h.projects, isFetching: true };
    rerender(<QueryClientProvider client={new QueryClient()}><NewSiteReportDialog onClose={vi.fn()} onCreated={vi.fn()} /></QueryClientProvider>);
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.projects.refetch).toHaveBeenCalledTimes(1);
  });

  it('a genuinely empty project list is reported as empty, with no retry', () => {
    h.projects = { ...h.projects, data: [] };
    mount();
    expect(screen.getByRole('option', { name: 'No projects available' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('keeps a work order retry beside its field and focused while the choices reload', async () => {
    let finish!: (rows: typeof ISSUED) => void;
    const waiting = new Promise<typeof ISSUED>((resolve) => { finish = resolve; });
    h.wo = vi.fn().mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(waiting);
    mount();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByRole('combobox', { name: /Project/ }), 'p1');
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
    await user.selectOptions(screen.getByRole('combobox', { name: /Project/ }), 'p1');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load work orders"));
    expect(screen.queryByRole('option', { name: 'No open work orders' })).not.toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByRole('option', { name: /WO-1/ })).toBeInTheDocument());
    expect(screen.getByRole('combobox', { name: /Project/ })).toHaveValue('p1');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Work date/)).toHaveValue('1 Dec 2026');
  });

  it('an empty work order list is reported as empty, not as a failure', async () => {
    h.wo = vi.fn(async () => []);
    mount();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByRole('combobox', { name: /Project/ }), 'p1');
    expect(await screen.findByRole('option', { name: 'No open work orders' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('a slow old project response never fills the new project\'s choices', async () => {
    h.projects = { ...h.projects, data: [{ id: 'p1', name: 'One', short_name: null, project_code: null }, { id: 'p2', name: 'Two', short_name: null, project_code: null }] };
    let release: (v: unknown[]) => void = () => {};
    h.wo = vi.fn((id: string) => id === 'p1' ? new Promise((r) => { release = r; }) : Promise.resolve([{ id: 'w2', wo_number: 'WO-2', title: 'Other', status: 'Issued' }]));
    mount();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByRole('combobox', { name: /Project/ }), 'p1');
    await user.selectOptions(screen.getByRole('combobox', { name: /Project/ }), 'p2');
    await screen.findByRole('option', { name: /WO-2/ });
    release(ISSUED);
    await Promise.resolve();
    expect(screen.queryByRole('option', { name: /WO-1/ })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: /WO-2/ })).toBeInTheDocument();
  });
});
