/**
 * AC-PLN-013 [Vitest] — "Your plan" (FR-PLN-014): the org Admin's READ-ONLY page.
 *
 * It must list the plan, the switches that are on, and the limits — and nothing on it may be
 * editable (only the Operator changes plans and switches, D7). Usage against a limit is honestly
 * shown as "not tracked yet" until S5 ships the meters; inventing a number here would be the exact
 * failure the page exists to avoid.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { api, permissionState } = vi.hoisted(() => ({
  api: {
    getOwnPlan: vi.fn(),
    listOwn: vi.fn(),
  },
  permissionState: { canViewPlan: true, isOperator: false },
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' }),
}));

vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, entity: string) =>
    permissionState.canViewPlan && action === 'view' && entity === 'user',
}));

vi.mock('@/src/auth/useIsOperator', () => ({
  useIsOperator: () => permissionState.isOperator,
}));

vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    orgFeature: {
      getOwnPlan: () => api.getOwnPlan(),
      listOwn: () => api.listOwn(),
    },
  },
}));

import YourPlan from './YourPlan';

const makeQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

const renderPage = () =>
  render(
    <QueryClientProvider client={makeQc()}>
      <YourPlan />
    </QueryClientProvider>,
  );

beforeEach(() => {
  permissionState.canViewPlan = true;
  permissionState.isOperator = false;
  api.getOwnPlan.mockResolvedValue({
    planId: 'starter',
    name: 'Starter',
    seatLimit: 10,
    projectLimit: 25,
    aiMonthlyMessages: 300,
  });
  api.listOwn.mockResolvedValue({
    display: { crm: true, stock: false, incidents: true, feedback_surveys: true },
    states: {
      crm: { enabled: true, displayEnabled: true, source: 'plan' },
      stock: { enabled: false, displayEnabled: false, source: 'plan' },
      incidents: { enabled: true, displayEnabled: true, source: 'override' },
      feedback_surveys: { enabled: true, displayEnabled: true, source: 'plan' },
    },
  });
});

describe('AC-PLN-013 — Your plan is read-only', () => {
  it('AC-PLN-013: lists the plan name, the limits and each limit’s usage state', async () => {
    renderPage();
    expect(await screen.findByText('Starter')).toBeInTheDocument();
    // #2086: both sections are named by their own heading.
    expect(screen.getByRole('region', { name: 'Limits' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Features on this plan' })).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText('25')).toBeInTheDocument();
    expect(screen.getByText('300')).toBeInTheDocument();
    // One honest line for all three limits: usage is not metered yet (S5 owns the meters).
    expect(screen.getAllByText(/usage not tracked yet/i)).toHaveLength(1);
  });

  it('AC-PLN-013: lists which switches are on, from the resolved set', async () => {
    renderPage();
    // On is plain text (read as ": On"); only an Off feature carries a mark, so a full plan repeats nothing.
    const crm = (await screen.findByText('CRM (Companies, Contacts)')) as HTMLElement;
    expect(crm).toHaveTextContent(': On');
    expect(within(crm).queryByText('Off')).toBeNull();
    const stock = screen.getByText('Stock') as HTMLElement;
    expect(within(stock).getByText('Off')).toBeInTheDocument();
  });

  it('AC-PLN-013: ships NO editable control at all', async () => {
    renderPage();
    await screen.findByText('Starter');
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('AC-PLN-013: a failed plan read shows the retry state, not an invented plan', async () => {
    api.getOwnPlan.mockRejectedValue(new Error('boom'));
    renderPage();
    expect(await screen.findByText(/could not be loaded/i)).toBeInTheDocument();
    expect(screen.queryByText('Starter')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    await waitFor(() => expect(api.getOwnPlan).toHaveBeenCalled());
  });

  it('AC-NBR-037 (P) features pending: the plan card and limits render and only the features card loads', async () => {
    api.listOwn.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(await screen.findByText('Starter')).toBeInTheDocument();
    expect(screen.getByText('300')).toBeInTheDocument();
    const features = screen.getByTestId('your-plan-loading');
    expect(features).toBeInTheDocument();
    expect(screen.queryByText('Stock')).toBeNull();
    expect(screen.getAllByTestId('your-plan-loading')).toHaveLength(1);
  });

  it('AC-NBR-037 (P) plan pending: the features card renders and only the plan card loads', async () => {
    api.getOwnPlan.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(await screen.findByText('Stock')).toBeInTheDocument();
    expect(screen.getByTestId('your-plan-plan-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('your-plan-loading')).toBeNull();
    expect(screen.queryByText('Current plan')).toBeNull();
    expect(screen.queryByText('Starter')).toBeNull();
  });

  it('AC-NBR-037 (F) features failed: the plan card keeps its figures and the features card says it could not load', async () => {
    api.listOwn.mockRejectedValue(new Error('boom'));
    renderPage();
    expect(await screen.findByText('Starter')).toBeInTheDocument();
    expect(await screen.findByText(/could not be loaded/i)).toBeInTheDocument();
    expect(screen.getByText('25')).toBeInTheDocument();
    expect(screen.queryByText('Stock')).toBeNull();
  });

  it('AC-PLN-013: a non-admin viewer without the Operator role is told who can see it', async () => {
    permissionState.canViewPlan = false;
    permissionState.isOperator = false;
    renderPage();
    expect(await screen.findByText(/visible to the organisation/i)).toBeInTheDocument();
  });
});
