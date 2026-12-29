import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const h = vi.hoisted(() => ({
  findOpen: vi.fn(),
  create: vi.fn(),
  can: vi.fn(() => true),
  peopleLoading: vi.fn(() => false),
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { task: { findOpenForRecord: h.findOpen, create: h.create } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1', full_name: 'Officer One', email: 'o1@example.com' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => h.can }));
vi.mock('@/src/hooks/useTasks', () => ({
  useAssignableProfiles: () => (h.peopleLoading() ? { data: undefined, isPending: true, isError: false, refetch: vi.fn() } : {
    data: [
      { id: 'u1', full_name: 'Officer One', email: 'o1@example.com', role: 'Engineer', status: 'active' },
      { id: 'u2', full_name: 'Second Person', email: 'o2@example.com', role: 'Engineer', status: 'active' },
    ],
    isPending: false, isError: false, refetch: vi.fn(),
  }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, def?: string) => (typeof def === 'string' ? def : _k),
  }),
}));

import { FollowUpTaskButton } from './FollowUpTaskButton';

const renderIt = (props: Partial<React.ComponentProps<typeof FollowUpTaskButton>> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter>
        <FollowUpTaskButton type="expense_claim" recordId="c1" projectId="p1" defaultName="EXP-0007" {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => { vi.clearAllMocks(); h.can.mockReturnValue(true); h.peopleLoading.mockReturnValue(false); h.findOpen.mockResolvedValue(null); h.create.mockResolvedValue({ id: 'new' }); });

describe('AC-RLT-015 create-from-record', () => {
  it('with an open task already present it opens that task and offers no second', async () => {
    h.findOpen.mockResolvedValue({ id: 't9', name: 'Chase', project_id: 'p1' });
    renderIt();
    const link = await screen.findByRole('link', { name: 'Open follow-up task' });
    expect(link).toHaveAttribute('href', '/tasks/t9');
    expect(screen.queryByRole('button', { name: 'Create follow-up task' })).toBeNull();
  });

  it('a project-less open task also opens via /tasks/:id', async () => {
    h.findOpen.mockResolvedValue({ id: 't9', name: 'Chase it', project_id: null });
    renderIt();
    expect(await screen.findByRole('link', { name: 'Open follow-up task' })).toHaveAttribute('href', '/tasks/t9');
  });

  it('with none it prefills the name and creates a task carrying exactly that record link', async () => {
    renderIt();
    await userEvent.click(await screen.findByRole('button', { name: 'Create follow-up task' }));
    expect(screen.getByLabelText(/What needs following up/)).toHaveValue('EXP-0007');
    await userEvent.click(screen.getByRole('button', { name: 'Create task' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledTimes(1));
    expect(h.create).toHaveBeenCalledWith({
      project_id: 'p1', name: 'EXP-0007', status: 'To Do', assignee_id: 'u1', expense_claim_id: 'c1',
    });
  });

  it('a finished record offers no new task', async () => {
    renderIt({ finished: true });
    await waitFor(() => expect(h.findOpen).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Create follow-up task' })).toBeNull();
  });

  it('shows nothing to someone who may not create tasks', () => {
    h.can.mockReturnValue(false);
    const { container } = renderIt();
    expect(container).toBeEmptyDOMElement();
  });
});

it('lets the host place the follow-up in a menu without losing its form', async () => {
  renderIt({ renderAction: (item) => item ? <button type="button" onClick={item.onSelect}>Menu: {item.label}</button> : null });
  await userEvent.click(await screen.findByRole('button', { name: 'Menu: Create follow-up task' }));
  expect(screen.getByLabelText(/What needs following up/)).toHaveValue('EXP-0007');
});

it('still renders the host without a menu item when task creation is not permitted', () => {
  h.can.mockReturnValue(false);
  renderIt({ renderAction: (item) => <div>{item ? item.label : 'No action'}</div> });
  expect(screen.getByText('No action')).toBeInTheDocument();
  expect(screen.queryByText('Create follow-up task')).not.toBeInTheDocument();
});

it('keeps the host header mounted when the follow-up lookup resolves', async () => {
  let resolveLookup!: (value: null) => void;
  h.findOpen.mockReturnValue(new Promise<null>((resolve) => { resolveLookup = resolve; }));
  renderIt({ renderAction: (item) => <div><input aria-label="Header draft" />{item && <button type="button" onClick={item.onSelect}>{item.label}</button>}</div> });
  const draft = screen.getByRole('textbox', { name: 'Header draft' });
  await userEvent.type(draft, 'kept');
  resolveLookup(null);
  await screen.findByRole('button', { name: 'Create follow-up task' });
  expect(screen.getByRole('textbox', { name: 'Header draft' })).toBe(draft);
  expect(draft).toHaveValue('kept');
});

it('opens the existing task from the host menu action', async () => {
  h.findOpen.mockResolvedValue({ id: 't9', name: 'Chase', project_id: 'p1' });
  const Location = () => <output data-testid="follow-up-path">{useLocation().pathname}</output>;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>
    <Location />
    <FollowUpTaskButton type="procurement" recordId="p1" defaultName="Purchase" renderAction={(item) => item ? <button type="button" onClick={item.onSelect}>{item.label}</button> : null} />
  </MemoryRouter></QueryClientProvider>);
  await userEvent.click(await screen.findByRole('button', { name: 'Open follow-up task' }));
  expect(screen.getByTestId('follow-up-path')).toHaveTextContent('/tasks/t9');
});

describe('#3850 expiry document follow-up', () => {
  const renderExpiry = (extra: Partial<React.ComponentProps<typeof FollowUpTaskButton>> = {}) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
        <MemoryRouter>
          <FollowUpTaskButton type="expiry_document" recordId="d1" projectId={null} defaultName="Renew Road permit · Truck"
            lookup={false} choose={{ endDate: '2026-12-30' }} actionLabel="Create task" actionAriaLabel="Create task to renew Road permit of Truck" {...extra} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it('reads no open task of its own (the list already carries it) and shows the one-click button', () => {
    renderExpiry();
    expect(h.findOpen).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Create task to renew Road permit of Truck' })).toBeInTheDocument();
  });

  it('creates a project-less task for the document, assigned to the signed-in officer, ending on the given date', async () => {
    renderExpiry();
    await userEvent.click(screen.getByRole('button', { name: 'Create task to renew Road permit of Truck' }));
    expect(screen.getByLabelText(/What needs following up/)).toHaveValue('Renew Road permit · Truck');
    expect(screen.getByLabelText(/Assigned to/)).toBeInTheDocument();
    expect(screen.getByLabelText(/End date/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create task' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledTimes(1));
    expect(h.create).toHaveBeenCalledWith({
      project_id: null, name: 'Renew Road permit · Truck', status: 'To Do', assignee_id: 'u1', end_date: '2026-12-30', expiry_document_id: 'd1',
    });
  });

  it('names the signed-in officer as the assignee while the people list still loads, never "Unassigned"', async () => {
    h.peopleLoading.mockReturnValue(true);
    renderExpiry();
    await userEvent.click(screen.getByRole('button', { name: 'Create task to renew Road permit of Truck' }));
    expect(screen.getByLabelText(/Assigned to/)).toHaveTextContent('Officer One');
    expect(screen.queryByText('Unassigned')).toBeNull();
  });

  it('stands the dialog fields apart with the app standard field spacing', async () => {
    renderExpiry();
    await userEvent.click(screen.getByRole('button', { name: 'Create task to renew Road permit of Truck' }));
    const grid = screen.getByLabelText(/What needs following up/).closest('.grid');
    expect(grid).not.toBeNull();
    expect(grid?.className).toContain('gap-y-3.5');
    expect(grid?.contains(screen.getByLabelText(/End date/))).toBe(true);
  });

  it('keeps the name field of the other record types in the same spaced grid', async () => {
    renderIt();
    await userEvent.click(await screen.findByRole('button', { name: 'Create follow-up task' }));
    expect(screen.getByLabelText(/What needs following up/).closest('.grid')?.className).toContain('gap-y-3.5');
  });

  it('sends nothing on a second press while the first is saving', async () => {
    h.create.mockReturnValue(new Promise(() => {}));
    renderExpiry();
    await userEvent.click(screen.getByRole('button', { name: 'Create task to renew Road permit of Truck' }));
    const save = screen.getByRole('button', { name: 'Create task' });
    await userEvent.click(save);
    await userEvent.click(save);
    expect(h.create).toHaveBeenCalledTimes(1);
  });

  it('shows nothing to someone who may not create tasks', () => {
    h.can.mockReturnValue(false);
    const { container } = renderExpiry();
    expect(container).toBeEmptyDOMElement();
  });
});
