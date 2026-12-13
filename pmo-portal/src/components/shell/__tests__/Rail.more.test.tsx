/**
 * Rail groups use one fixed order per role (site work first for an engineer, money first for finance). Every group starts expanded, can be collapsed by keyboard or
 * pointer, remembers its state on this device, and the active group stays open on route changes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { Rail } from '../Rail';
import { RailDrawerContext } from '../railDrawerContext';

const roleState = vi.hoisted(() => ({ role: 'Executive' }));
const builtInRoleKeys = vi.hoisted(() => ({
  Executive: 'executive',
  'Project Manager': 'project_manager',
  Finance: 'finance_manager',
  Engineer: 'engineer',
  Admin: 'administrator',
}));

import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
const auth = { currentUser: { id: 'u1', org_id: 'org-1' } } as unknown as AuthContextValue;
const standing = vi.hoisted(() => ({ offered: true }));
vi.mock('@/src/hooks/useWaitingForYou', () => ({ useApprovalsEntryOffered: () => standing.offered }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: roleState.role, realRole: roleState.role }),
}));
vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({
    data: { crm: true, procurement: true, timesheets: true, revenue: true, management_pack: true, financial_statements: true, imprest: true, stock: true, sales_pipeline: true, incidents: true },
    isPending: false,
    isError: false,
  }) }));
vi.mock('@/src/hooks/useUserViews', () => ({ useUserViews: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useHasTimesheetApprovalWork: () => ({ data: false }),
}));
vi.mock('../ApprovalsNavCount', () => ({ ApprovalsNavCount: () => null }));
vi.mock('@/src/hooks/useOverdueInvoiceCount', () => ({ useOverdueInvoiceCount: () => ({ isPending: true }) }));
vi.mock('@/src/auth/useIsOperator', () => ({ useIsOperator: () => false }));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => () => true,
  useBuiltInRoleKey: () => builtInRoleKeys[roleState.role as keyof typeof builtInRoleKeys] ?? null,
}));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => false }));

const renderRail = (entry = '/', drawer = false) =>
  render(
    <AuthContext.Provider value={roleState.role === 'Engineer' ? auth : undefined}><MemoryRouter initialEntries={[entry]}>
      <RailDrawerContext.Provider value={drawer}>
        <Rail />
      </RailDrawerContext.Provider>
    </MemoryRouter></AuthContext.Provider>,
  );

beforeEach(() => { roleState.role = 'Executive'; });

describe('Rail navigation groups', () => {
  beforeEach(() => localStorage.removeItem('shell.navigation.collapsedGroups'));

  it.each([
    ['Executive', ['/approvals', '/', '/finance', '/finance/billing-board', '/finance/receivables', '/finance/payables', '/finance/reports', '/finance/statements', '/journals', '/imprest', '/sales', '/companies', '/contacts', '/projects', '/work-orders', '/procurement', '/stock', '/equipment', '/equipment/assets', '/site-reports', '/incidents', '/meetings', '/calendar', '/timesheets', '/expenses', '/material-requests', '/people', '/crews', '/expiring-documents']],
    ['Project Manager', ['/approvals', '/', '/projects', '/work-orders', '/procurement', '/stock', '/equipment', '/equipment/assets', '/site-reports', '/incidents', '/meetings', '/calendar', '/timesheets', '/expenses', '/imprest', '/material-requests', '/my-tasks', '/sales', '/companies', '/contacts', '/people', '/crews', '/expiring-documents']],
    ['Finance', ['/approvals', '/', '/finance', '/finance/billing-board', '/finance/receivables', '/finance/payables', '/finance/reports', '/finance/statements', '/journals', '/imprest', '/projects', '/work-orders', '/procurement', '/stock', '/equipment', '/equipment/assets', '/site-reports', '/incidents', '/meetings', '/calendar', '/expenses', '/material-requests', '/my-tasks', '/sales', '/companies', '/contacts', '/people', '/crews', '/expiring-documents']],
    ['Engineer', ['/approvals', '/', '/projects', '/work-orders', '/procurement', '/stock', '/equipment', '/equipment/assets', '/site-reports', '/incidents', '/meetings', '/calendar', '/timesheets', '/expenses', '/material-requests', '/my-tasks', '/people', '/crews', '/expiring-documents']],
    ['Admin', ['/approvals', '/', '/projects', '/work-orders', '/procurement', '/stock', '/equipment', '/equipment/assets', '/site-reports', '/incidents', '/meetings', '/calendar', '/sales', '/companies', '/contacts', '/finance', '/finance/billing-board', '/finance/receivables', '/finance/payables', '/finance/reports', '/finance/statements', '/journals', '/timesheets', '/expenses', '/imprest', '/material-requests', '/my-tasks', '/people', '/crews', '/expiring-documents']],
  ] as const)('%s keeps its destination set, in the order that role works', (role, expectedHrefs) => {
    roleState.role = role;
    renderRail();
    const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
    const pinned = nav.querySelector('[data-rail-pinned-approvals]');
    const scrollRegion = nav.querySelector('[data-rail-scroll-region]');
    const hrefs = [...nav.querySelectorAll('a[href]')].map((link) => link.getAttribute('href'));

    // Exact href membership is the pre-redesign destination-set baseline; sequence asserts the
    // role's working order while also proving the role and feature gates did not add or remove items.
    expect(new Set(hrefs)).toEqual(new Set(expectedHrefs));
    expect(hrefs).toEqual(expectedHrefs);
    if (expectedHrefs.some((href) => href === '/approvals')) {
      expect(pinned).not.toBeNull();
      expect([...pinned!.querySelectorAll('a[href]')].map((link) => link.getAttribute('href'))).toEqual(['/approvals']);
      expect(nav.firstElementChild).toBe(pinned);
    } else {
      expect(pinned).toBeNull();
    }
    expect(scrollRegion).not.toBeNull();
    for (const group of ['My work', 'Delivery', 'Sales', 'Finance']) {
      const heading = screen.queryByRole('button', { name: group });
      if (heading) expect(heading).toHaveAttribute('aria-expanded', 'true');
    }
  });

  it('opens the current group and scrolls its active item into view', async () => {
    const scrollIntoView = vi.fn();
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    try {
      renderRail('/contacts');
      expect(screen.getByRole('link', { name: 'Contacts' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sales' })).toHaveAttribute('aria-expanded', 'true');
      // The reveal runs after paint (#3392), so the link is still brought into view — just later.
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' }));
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });

  it('keeps the current group open even when this device saved it as collapsed', () => {
    localStorage.setItem('shell.navigation.collapsedGroups', JSON.stringify(['Delivery']));
    renderRail('/projects');
    expect(screen.getByRole('button', { name: 'Delivery' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Projects' })).toBeInTheDocument();
  });

  it('collapses a group by keyboard and persists the choice on this device', async () => {
    const first = renderRail();
    const delivery = screen.getByRole('button', { name: 'Delivery' });
    delivery.focus();
    await userEvent.keyboard('{Enter}');
    expect(delivery).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Procurement' })).not.toBeInTheDocument();
    expect(localStorage.getItem('shell.navigation.collapsedGroups')).toContain('Delivery');
    first.unmount();
    renderRail();
    expect(screen.getByRole('button', { name: 'Delivery' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('collapses the current group when its header is clicked, so the chevron always works', async () => {
    renderRail('/projects');
    const delivery = screen.getByRole('button', { name: 'Delivery' });
    expect(delivery).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(delivery);
    expect(delivery).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Projects' })).not.toBeInTheDocument();
    await userEvent.click(delivery);
    expect(screen.getByRole('link', { name: 'Projects' })).toBeInTheDocument();
  });

  it('keeps the full ordered groups available to an Engineer', () => {
    roleState.role = 'Engineer';
    renderRail();
    expect(screen.getByRole('link', { name: 'Calendar' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Procurement' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Projects' })).toBeInTheDocument();
  });
});
