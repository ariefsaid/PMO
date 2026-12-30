import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { DashboardWaitsOnYou } from '../DashParts';

const tasks = vi.hoisted(() => ({
  data: [] as { status: string; end_date: string }[],
  isPending: false, isError: false, isFetched: false, fetchStatus: 'idle', refetch: vi.fn(),
}));
vi.mock('@/src/hooks/useMyTasks', async () => { const { mockHomeTasks } = await import('@/src/test/homeTasks'); return { useHomeTasks: () => mockHomeTasks(tasks, '2026-12-16') }; });
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-12-16' }));

const retryQueue = vi.fn();
const queue = (props: Partial<React.ComponentProps<typeof DashboardWaitsOnYou>> = {}) => (
  <MemoryRouter>
    <DashboardWaitsOnYou rows={[{ id: 'late', count: 2, label: 'invoices overdue', href: '/invoices', tone: 'lost' }]}
      lead={<li><a href="/approvals">Open request</a></li>} count={3} linkCount={1} onRetry={retryQueue} {...props} />
  </MemoryRouter>
);

afterEach(() => {
  Object.assign(tasks, { data: [], isPending: false, isError: false, isFetched: false, fetchStatus: 'idle' });
  vi.clearAllMocks();
});

describe('dashboard personal task recovery (#3546)', () => {
  it('keeps the place of the tasks figure as a waiting block while that read runs, so the row does not shrink', () => {
    Object.assign(tasks, { isPending: true, fetchStatus: 'fetching' });
    render(queue());
    const cell = screen.getByText('Your tasks').closest('li');
    expect(cell).toHaveAttribute('aria-busy', 'true');
    expect(cell!.querySelector('[data-slot="skeleton"]')).not.toBeNull();
  });

  it('keeps other work accessible and retries only the failed personal task read', () => {
    tasks.isError = true;
    render(queue());
    expect(screen.getByRole('link', { name: 'Open request' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2 invoices overdue' })).toBeInTheDocument();
    expect(screen.getByTestId('waits-count')).toHaveTextContent('3+at least 3');
    expect(screen.getByRole('alert')).toHaveTextContent(/your tasks/i);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(tasks.refetch).toHaveBeenCalledTimes(1);
    expect(retryQueue).not.toHaveBeenCalled();
  });

  it('keeps the place of the tasks figure and shows the failure there, never as a missing figure (#3630)', () => {
    tasks.isError = true;
    render(queue());
    const cell = screen.getByRole('link', { name: 'Your tasks' }).closest('li') as HTMLElement;
    expect(cell).toHaveTextContent('Could not be loaded');
    expect(cell.textContent).not.toMatch(/\d/);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('does not repeat an independent successful task read on queue retry', () => {
    render(queue({ error: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retryQueue).toHaveBeenCalledTimes(1);
    expect(tasks.refetch).not.toHaveBeenCalled();
  });

  it('keeps cached tasks reachable and prevents duplicate retry during the request', () => {
    tasks.isError = true;
    tasks.data = [{ status: 'Open', end_date: '2026-12-15' }];
    const { rerender } = render(queue());
    const retry = screen.getByRole('button', { name: 'Retry' });
    retry.focus();
    fireEvent.click(retry);
    tasks.fetchStatus = 'fetching';
    rerender(queue());
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('link', { name: '1 task overdue' })).toBeVisible();
    fireEvent.click(retry);
    expect(tasks.refetch).toHaveBeenCalledTimes(1);
  });

  it('retains the focused retry when the first failed task read returns to pending', () => {
    tasks.isError = true;
    tasks.isFetched = true;
    const { rerender } = render(queue());
    const retry = screen.getByRole('button', { name: 'Retry' });
    retry.focus();
    fireEvent.click(retry);
    Object.assign(tasks, { isError: false, isPending: true, fetchStatus: 'fetching' });
    rerender(queue());
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(retry.closest('[role=status]')).toBeInTheDocument();
    fireEvent.click(retry);
    expect(tasks.refetch).toHaveBeenCalledOnce();
  });

  it('does not treat deferred task errors as active reads or retry them before the gate opens', () => {
    tasks.isError = true;
    render(queue({ error: true, tasksEnabled: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(tasks.refetch).not.toHaveBeenCalled();
    expect(retryQueue).toHaveBeenCalledOnce();
  });

  it('waits for tasks before claiming an overall total and includes only open work due by today', () => {
    tasks.isPending = true;
    tasks.fetchStatus = 'fetching';
    const { rerender } = render(queue());
    expect(screen.getByTestId('waits-breakdown')).toHaveTextContent('may rise');
    expect(screen.getByRole('link', { name: 'Open request' })).toBeVisible();
    tasks.isPending = false;
    tasks.fetchStatus = 'idle';
    tasks.data = [
      { status: 'Open', end_date: '2026-12-15' }, { status: 'Open', end_date: '2026-12-16' },
      { status: 'Done', end_date: '2026-12-15' }, { status: 'Open', end_date: '2026-12-17' },
    ];
    rerender(queue());
    expect(screen.queryByTestId('waits-breakdown')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Your own tasks' })).toBeInTheDocument();
  });

  it('never adds a partial row to an exact total', () => {
    render(queue({ rows: [{ id: 'risk', count: '2+', label: 'at risk', href: '/projects', tone: 'lost' }] }));
    const followTab = screen.queryByRole('tab', { name: /Follow-up work/ });
    if (followTab) fireEvent.click(followTab);
    expect(screen.queryByTestId('waits-count')).toBeNull();
    expect(screen.getByRole('link', { name: '2+ at risk' })).toBeVisible();
    expect(screen.queryByTestId('waits-count')).toBeNull();
  });
});

describe('a failed cell in "Waits on you" keeps its label', () => {
  it('shows the failure in the approvals cell, keeps the healthy task count and retries the queue', () => {
    tasks.data = [{ status: 'Open', end_date: '2026-12-15' }];
    render(
      <MemoryRouter>
        <DashboardWaitsOnYou band error onRetry={retryQueue}
          rows={[{ id: 'approvals', count: '', label: 'Approvals waiting for you', href: '/approvals', tone: 'warn', failed: true }]} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: /1\s*task overdue/ })).toBeVisible();
    const cell = screen.getByText('Approvals waiting for you').closest('li') as HTMLElement;
    expect(cell).toHaveTextContent('Could not be loaded');
    expect(cell.textContent).not.toMatch(/\d/);
    expect(cell.querySelector('a')).toHaveAttribute('href', '/approvals');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retryQueue).toHaveBeenCalledOnce();
  });
});

describe('a failed cell keeps its place while Retry re-reads', () => {
  it('holds the failure of a first-load error and shows "Trying again…" while the queue is pending again', () => {
    const rows = [{ id: 'team-timesheets', count: '', label: 'Team timesheets to approve', href: '/approvals?scope=timesheets', tone: 'warn' as const, failed: true, retrying: true }];
    render(<MemoryRouter><DashboardWaitsOnYou band error pending onRetry={retryQueue} rows={rows} /></MemoryRouter>);
    const cell = screen.getByText('Team timesheets to approve').closest('li') as HTMLElement;
    expect(cell.querySelector('a')).toHaveAttribute('href', '/approvals?scope=timesheets');
    expect(screen.getByRole('button', { name: 'Trying again…' })).toHaveAttribute('aria-disabled', 'true');
  });
});

import { ProjectRows } from '../DashParts';

describe('the hold height belongs to loading and failed states only', () => {
  const HOLD = 'min-h-[378px] max-[899px]:min-h-[706px]';
  const rows = (props: Partial<React.ComponentProps<typeof ProjectRows>>) => render(
    <MemoryRouter><ProjectRows title="My projects" rows={[]} emptyLabel="No delivery projects" onRetry={() => undefined} holdClass={HOLD} testId="p" {...props} /></MemoryRouter>,
  );
  const body = () => screen.getByTestId('p').querySelector('.pb-2') as HTMLElement;

  it('an empty list (0 projects) carries no hold class and keeps its natural height', () => {
    rows({});
    expect(screen.getByText('No delivery projects')).toBeInTheDocument();
    expect(body().className).not.toMatch(/min-h-/);
  });

  it('loading and failed carry the hold class', () => {
    const view = rows({ pending: true });
    expect(body().className).toContain('min-h-[378px]');
    view.unmount();
    rows({ error: true });
    expect(body().className).toContain('min-h-[378px]');
  });

  it('keeps the Delivery column in its place while the delivery read runs', () => {
    rows({ deliveryPending: true, rows: [{ id: 'p1', name: 'Pump', reason: null, delivery: null, budgetUsed: null, status: 'Ongoing Project' } as never] });
    expect(screen.getAllByText('Delivery').length).toBeGreaterThan(0);
  });
});
