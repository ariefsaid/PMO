import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { PMDashboard } from '../PMDashboard';
import { pinHomeLayout } from '@/test/homeLayout';

pinHomeLayout('focused');

const { projectsRefetch, needsItems } = vi.hoisted(() => ({ projectsRefetch: vi.fn(), needsItems: { current: [] as unknown[] } }));


// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useDashboard', () => ({
  usePMDashboardProjects: () => ({
    data: undefined,
    isPending: false,
    isError: true,
    refetch: projectsRefetch,
  }),
}));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({
  useProjectsDelivery: () => ({ data: undefined }),
}));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useTimesheetsAwaitingApproval: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: [], isPending: false, refetch: vi.fn() }),
}));
vi.mock('../restructure/useNeedsYou', () => ({
  useNeedsYou: () => ({ items: needsItems.current, pmOverdueTasksByProject: {}, isPending: false, isError: false }),
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Project Manager' }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'pm-1', org_id: 'org-1' }, role: 'Project Manager' }),
}));

const renderPMDashboard = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><PMDashboard /></MemoryRouter>
    </QueryClientProvider>,
  );

const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('PMDashboard follows the hub order (E11-REQ-07)', () => {
  it('shows what waits first, then My projects, then Position, then Lists', () => {
    renderPMDashboard();
    const waits = screen.getByText('Waits on you');
    const projects = screen.getByTestId('pm-projects');
    const position = screen.getByText('Position');
    const lists = screen.getByText('Lists');
    expect(before(waits, projects)).toBe(true);
    expect(before(projects, position)).toBe(true);
    expect(before(position, lists)).toBe(true);
  });
  it('draws the waiting panel in the calmer beige, not the director yellow', () => {
    needsItems.current = [{ id: 'overdue-invoices', label: 'client invoices overdue', href: '/finance/receivables?overdue=true', count: 3, tone: 'lost' }];
    renderPMDashboard();
    const panel = screen.getByTestId('waits-on-you');
    expect(panel.className).toContain('bg-waiting-surface-calm');
    expect(panel.className).not.toMatch(/(^|\s)bg-waiting-surface(\s|$)/);
    needsItems.current = [];
  });
});
