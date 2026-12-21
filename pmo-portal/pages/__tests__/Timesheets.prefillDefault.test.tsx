import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { CostAttribution } from '@/src/lib/repositories/workOrderCosts';

const state = vi.hoisted(() => ({ orders: undefined as Array<{ id: string; status: string; wo_number: string; title: string }> | undefined, sheets: [] as Array<Record<string, unknown>> }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'engineer', org_id: 'org' } }) }));
vi.mock('@/src/hooks/useTimesheets', () => ({ useTimesheets: () => ({ data: state.sheets, isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [{ id: 'p1', name: 'Project One', code: 'P1', status: 'Ongoing Project' }], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({ useTimesheetMutations: () => ({ submit: { isPending: false }, reopen: { isPending: false } }), useTimesheetsAwaitingApproval: () => ({ data: [] }), useOwnTimesheetPushState: () => ({ data: null }) }));
vi.mock('@/src/hooks/useTimesheetEntries', () => ({ useTimesheetEntryMutations: () => ({ saveWeek: { isPending: false }, deleteRow: { isPending: false } }) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: state.orders }) }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => ({ data: [] }) }));
vi.mock('@/pages/timesheets/useTimesheetSpkRequirements', () => ({ useTimesheetSpkRequirements: (_user: unknown, rows: Array<{ projectId: string; rowId?: string; attribution: CostAttribution }>) => ({ requirements: Object.fromEntries(rows.map((r) => [r.projectId, state.orders === undefined ? 'unknown' : state.orders.length ? 'required' : 'optional'])), ordersByProject: state.orders === undefined ? {} : { p1: state.orders }, missing: [], unavailable: false }) }));
vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({ CostAttributionFields: ({ value, onChange }: { value: CostAttribution; onChange: (value: CostAttribution) => void }) => <div><span data-testid="attribution-value">{value.workOrderId ?? 'none'}</span><button onClick={() => onChange({ ...value, workOrderId: 'manual' })}>Choose manual</button><button onClick={() => onChange({ ...value, workOrderId: null })}>Clear order</button></div> }));
import TimesheetsPage from '../Timesheets';

const order = (id: string) => ({ id, status: 'Issued', wo_number: id, title: `${id} title` });
const app = () => <ImpersonationProvider realRole="Engineer"><MemoryRouter initialEntries={['/timesheets?project=p1&week=2031-01-06']}><ToastProvider><TimesheetsPage /></ToastProvider></MemoryRouter></ImpersonationProvider>;
beforeEach(() => { state.orders = undefined; state.sheets = []; });

describe('desktop prefilled project work order', () => {
  it('defaults exactly one work order', async () => {
    state.orders = [order('sole')];
    render(app());
    expect(await screen.findByText('sole · sole title')).toBeInTheDocument();
  });
  it.each([{ orders: [] }, { orders: [order('first'), order('second')] }])('does not default zero or multiple orders', async ({ orders }) => {
    state.orders = orders;
    render(app());
    await screen.findByLabelText('Project One, Mon hours');
    expect(screen.getByTestId('timesheets-row-attribution')).not.toHaveTextContent('title');
  });
  it('does not replace or later reapply a default after a manual choice or clear', async () => {
    const view = render(app());
    const row = await screen.findByTestId('timesheets-row-attribution');
    await userEvent.click(within(row).getByRole('button', { name: 'Edit work order and discipline' }));
    await userEvent.click(within(row).getByRole('button', { name: 'Choose manual' }));
    state.orders = [order('sole')];
    view.rerender(app());
    await waitFor(() => expect(within(row).getByTestId('attribution-value')).toHaveTextContent('manual'));
    await userEvent.click(within(row).getByRole('button', { name: 'Clear order' }));
    state.orders = [order('sole')];
    view.rerender(app());
    await waitFor(() => expect(row).not.toHaveTextContent('sole · sole title'));
  });
  it('does not apply a new default after an empty result or after entering hours', async () => {
    state.orders = [];
    const view = render(app());
    const input = await screen.findByLabelText('Project One, Mon hours');
    state.orders = [order('sole')];
    view.rerender(app());
    expect(screen.getByTestId('timesheets-row-attribution')).not.toHaveTextContent('sole · sole title');
    view.unmount();
    state.orders = undefined;
    const second = render(app());
    await userEvent.type(await screen.findByLabelText('Project One, Mon hours'), '2');
    state.orders = [order('sole')];
    second.rerender(app());
    expect(screen.getByTestId('timesheets-row-attribution')).not.toHaveTextContent('sole · sole title');
    expect(input).not.toBeInTheDocument();
  });

  it('does not change a saved row already attributed to a different work order', async () => {
    state.orders = [order('sole')];
    state.sheets = [{ id: 'sheet', user_id: 'engineer', week_start_date: '2031-01-06', status: 'Draft', entries: [{ id: 'entry', project_id: 'p1', entry_date: '2031-01-06', hours: 2, work_order_id: 'saved', project: { name: 'Project One', code: 'P1' } }] }];
    render(app());
    const row = await screen.findByTestId('timesheets-row-attribution');
    await userEvent.click(within(row).getByRole('button', { name: 'Edit work order and discipline' }));
    expect(within(row).getByTestId('attribution-value')).toHaveTextContent('saved');
  });

  it('does not apply a pending default to a row deleted and added again', async () => {
    const view = render(app());
    await screen.findByLabelText('Project One, Mon hours');
    await userEvent.click(screen.getByRole('button', { name: 'Delete Project One row' }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete row' }));
    await userEvent.click(within(screen.getByTestId('timesheets-add-project-control')).getByRole('button', { name: 'Add row' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Add a project' }));
    await userEvent.click(await screen.findByRole('option', { name: /Project One/ }));
    await userEvent.click(within(screen.getByRole('group', { name: 'Add row' })).getByRole('button', { name: 'Add row' }));
    state.orders = [order('sole')];
    view.rerender(app());
    expect(screen.getByTestId('timesheets-row-attribution')).not.toHaveTextContent('sole · sole title');
  });

  it('preserves a manual choice when the draft sheet loads after prefill', async () => {
    const view = render(app());
    const row = await screen.findByTestId('timesheets-row-attribution');
    await userEvent.click(within(row).getByRole('button', { name: 'Edit work order and discipline' }));
    await userEvent.click(within(row).getByRole('button', { name: 'Choose manual' }));
    state.orders = [order('sole'), order('manual')];
    state.sheets = [{ id: 'sheet', user_id: 'engineer', week_start_date: '2031-01-06', status: 'Draft', entries: [{ id: 'entry', project_id: 'p2', entry_date: '2031-01-06', hours: 1, project: { name: 'Other project', code: 'P2' } }] }];
    view.rerender(app());
    expect(await screen.findByText('manual · manual title')).toBeInTheDocument();
  });

});
