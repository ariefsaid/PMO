import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * Volume test for #2970: with a long history, the first read of each screen transfers one page and the exact count.
 * The screens run on their real hooks, repositories and data functions. Only the Supabase client is replaced: it holds
 * the whole history, answers at most the range that a request names, and records every row that it sends.
 */
const HISTORY = 5000;
const h = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const state = { tables: {} as Record<string, Row[]>, requests: [] as Array<{ source: string; rows: number; nested: number }>, myTasks: null as null | ((args: Record<string, unknown>) => { rows: unknown[] }) };
  const request = (source: string, options?: { count?: string }) => {
    let from = 0; let to = 999; let counted = options?.count === 'exact';
    let nestedRange: [number, number] | null = null;
    const b: Record<string, unknown> = {};
    for (const op of ['eq', 'is', 'or', 'order']) b[op] = () => b;
    b.select = (_columns?: string, selectOptions?: { count?: string }) => { counted ||= selectOptions?.count === 'exact'; return b; };
    b.limit = (n: number) => { to = from + n - 1; return b; };
    b.range = (first: number, last: number, nested?: { referencedTable: string }) => {
      if (nested) nestedRange = [first, last]; else { from = first; to = last; }
      return b;
    };
    b.then = (resolve: (value: unknown) => unknown) => {
      const all = state.tables[source] ?? [];
      const data = all.slice(from, Math.min(to, from + 999) + 1).map((row) => (Array.isArray(row.rates)
        ? { ...row, rates: nestedRange ? row.rates.slice(nestedRange[0], nestedRange[1] + 1) : row.rates } : row));
      state.requests.push({ source, rows: data.length, nested: data.reduce((n, row) => n + ((row as Row).rates as unknown[] | undefined ?? []).length, 0) });
      return resolve({ data, error: null, count: counted ? all.length : null });
    };
    return b;
  };
  const rpc = (name: string, args: Record<string, number>, options?: { count?: string }) => {
    if (name === 'my_tasks_page') {
      const data = state.myTasks!(args);
      state.requests.push({ source: name, rows: data.rows.length, nested: 0 });
      return Promise.resolve({ data, error: null });
    }
    if (name !== 'timesheet_review_page') return request(name, options);
    const all = state.tables.timesheets;
    const start = (args.p_page - 1) * args.p_size;
    const rows = all.slice(start, start + args.p_size);
    state.requests.push({ source: name, rows: rows.length, nested: 0 });
    return Promise.resolve({ data: { total: all.length, all: all.length, people: [], rows }, error: null });
  };
  return { state, request, rpc };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: (table: string) => h.request(table), rpc: h.rpc } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', built_in_role: 'hr_officer' }, role: 'Engineer' }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-06-01', orgDayNow: () => '2026-06-01' }));

import { ToastProvider } from '@/src/components/blocks/Toast';
import { answerMyTasksPage } from '@/pages/__tests__/myTasksPage';
import type { MyTask, MyTasksPageInput } from '@/src/lib/db/tasks';
import MyTasks from '../MyTasks';
import TimesheetReview from '../TimesheetReview';
import RateCatalogue from '../project-detail/RateCatalogue';
import { BillingReconciliation } from '../project-detail/tabs/BillingReconciliation';

const mount = (ui: React.ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><ToastProvider>{ui}</ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);
const history = (row: (i: number) => Record<string, unknown>) => Array.from({ length: HISTORY }, (_, i) => row(i));

beforeEach(() => { h.state.tables = {}; h.state.requests.length = 0; });

it('timesheet review reads one page of a long history and counts all of it', async () => {
  h.state.tables.timesheets = history((i) => ({ id: `ts-${i}`, user_id: `u-${i}`, week_start_date: '2026-05-25', status: 'Approved', owner: { id: `u-${i}`, full_name: `Person ${i}` }, entries: [] }));
  mount(<TimesheetReview />);
  expect(await screen.findByText('Person 0')).toBeInTheDocument();
  expect(screen.getAllByText(/of 5,000/).length).toBeGreaterThan(0);
  expect(h.state.requests).toEqual([{ source: 'timesheet_review_page', rows: 25, nested: 0 }]);
});

it('the rate catalogue reads one page of items, and one page of dates for each, from a long history', async () => {
  h.state.tables.rate_catalogue_variants = [{ id: 'v1', project_id: 'p1', name: 'Remote', is_default: true }];
  h.state.tables.rate_catalogue_items = history((i) => ({
    id: `i-${i}`, project_id: 'p1', category: '', class: '', item_code: `C-${i}`, description: `Weld ${i}`, unit: 'm', work_method: '', test_type: '',
    rates: Array.from({ length: 300 }, (_, day) => ({ item_id: `i-${i}`, variant_id: 'v1', rate: 100 + day, effective_from: new Date(Date.UTC(2026, 0, 1 - day)).toISOString().slice(0, 10) })),
  }));
  mount(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
  expect(await screen.findByText('C-0')).toBeInTheDocument();
  expect(screen.getByText(/5,000 items/)).toBeInTheDocument();
  // 11 dates for each item: the 10 that show, and one that says older dates exist.
  expect(h.state.requests).toEqual(expect.arrayContaining([{ source: 'rate_catalogue_items', rows: 20, nested: 220 }, { source: 'rate_catalogue_variants', rows: 1, nested: 0 }]));
  expect(h.state.requests).toHaveLength(2);
});

it('billing reconciliation reads one page of a long history, counts all of it, and turns to the last page', async () => {
  h.state.tables.billing_reconciliation = history((i) => ({ boq_item_id: `b-${i}`, item_code: `L-${i}`, description: `Line ${i}`, unit: 'm', status: 'unbilled', progress_qty: 0 }));
  mount(<BillingReconciliation projectId="p1" workOrderId={null} currency="IDR" />);
  expect(await screen.findByText('L-0')).toBeInTheDocument();
  // 51 lines: the 50 that show, and one that says more exist.
  expect(h.state.requests).toEqual([{ source: 'billing_reconciliation', rows: 51, nested: 0 }]);
  expect(screen.getByText('Showing 1 to 50 of 5,000')).toBeInTheDocument();
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Pagination' })).getByRole('button', { name: 'Page 100' }));
  expect(await screen.findByText('L-4999')).toBeInTheDocument();
  expect(screen.getByText('Showing 4,951 to 5,000 of 5,000')).toBeInTheDocument();
  expect(h.state.requests.map((r) => r.rows)).toEqual([51, 50]);
});

it('my tasks reads one page of a long history, counts all of it, and loads finished tasks a page at a time', async () => {
  // 4,000 finished tasks and 1,000 open ones, 900 of them late. A later task is due earlier, so the read's order is not the page's.
  const tasks = history((i) => ({ id: `t-${i}`, name: `Task ${i}`, status: i < 4000 ? 'Done' : 'To Do', project_id: null, project_name: null, work_order_id: null, priority: null,
    end_date: new Date(Date.UTC(2026, 5, 1 + (i < 4000 ? -5000 + i : 4099 - i))).toISOString().slice(0, 10) })) as unknown as MyTask[];
  h.state.myTasks = (args) => {
    const page = answerMyTasksPage(tasks, { queue: args.p_queue, search: args.p_search, today: args.p_today, page: args.p_page, pageSize: args.p_size } as MyTasksPageInput);
    return { ...page, work_orders: [], project_order: page.projectOrder };
  };
  const reads = () => h.state.requests.filter((r) => r.source === 'my_tasks_page' || r.source === 'tasks').map((r) => r.rows);
  mount(<MyTasks />);
  expect(await screen.findByText('Task 4999')).toBeInTheDocument();
  expect(reads()).toEqual([50]);
  expect(h.state.requests.reduce((n, r) => n + r.rows, 0)).toBeLessThan(200);
  expect(screen.getByTestId('my-tasks-open-count')).toHaveTextContent('1000');
  expect(screen.getByTestId('my-tasks-overdue-count')).toHaveTextContent('900');
  expect(screen.getByText('Showing 1 to 50 of 1,000')).toBeInTheDocument();
  expect(screen.getAllByTestId(/^my-task-row-/)[0]).toHaveAttribute('data-testid', 'my-task-row-t-4999');

  await userEvent.click(screen.getByRole('button', { name: /^Completed/ }));
  expect(await screen.findByText('Showing 1 to 50 of 4,000')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(await screen.findByText('Showing 51 to 100 of 4,000')).toBeInTheDocument();
  expect(reads()).toEqual([50, 50, 50]);
});
