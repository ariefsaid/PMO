import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

const h = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { task: { listOpenByWorkOrder: h.list } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string, _fallback?: string, options?: { count?: number }) => options?.count == null ? k : `${options.count} open tasks` }) }));

import { WorkOrderOpenTasks } from './WorkOrderOpenTasks';

const Probe = () => <output data-testid="route-probe">{useLocation().pathname + useLocation().search}</output>;
const wrap = (url = '/projects/p1/contract') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/projects/p1/contract" element={<><WorkOrderOpenTasks projectId="p1" workOrderId="wo-1" /><Probe /></>} />
          <Route path="/projects/p1/tasks" element={<Probe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('AC-TWOP-009 a project SPK card links to its open task count', () => {
  it('shows the count and opens Tasks pre-filtered to the SPK', async () => {
    h.list.mockResolvedValue([
      { id: 'a', name: 'Pour slab' },
      { id: 'b', name: 'Cure check' },
    ]);
    wrap();
    const link = await screen.findByRole('link', { name: '2 open tasks' });
    expect(link).toHaveAttribute('href', '/projects/p1/tasks?wo=wo-1');
    await userEvent.click(link);
    expect(screen.getByTestId('route-probe')).toHaveTextContent('/projects/p1/tasks?wo=wo-1');
    expect(screen.queryByText('Pour slab')).not.toBeInTheDocument();
    expect(h.list).toHaveBeenCalledWith('wo-1', expect.any(AbortSignal));
  });

  it('keeps a zero count available as a link to the SPK task filter', async () => {
    h.list.mockResolvedValue([]);
    wrap();
    const link = await screen.findByRole('link', { name: '0 open tasks' });
    expect(link).toHaveAttribute('href', '/projects/p1/tasks?wo=wo-1');
  });
});
