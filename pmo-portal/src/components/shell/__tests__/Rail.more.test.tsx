/**
 * Rail groups use one fixed order per role (site work first for an engineer, money first for finance). Every group starts open, a click anywhere on its
 * heading row or Enter or Space folds it, the closed groups are remembered on this device, and landing on a page inside a closed group opens it once.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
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
  beforeEach(() => { localStorage.removeItem('shell.navigation.collapsedGroups'); sessionStorage.clear(); });

  it.each([
    ['Executive', ['/approvals', '/', '/finance', '/finance/billing-board', '/finance/receivables', '/finance/payables', '/finance/reports', '/finance/statements', '/journals', '/imprest', '/sales', '/companies', '/contacts', '/projects', '/work-orders', '/procurement', '/stock', '/equipment', '/equipment/assets', '/site-reports', '/daily-sales', '/daily-profit', '/incidents', '/meetings', '/calendar', '/timesheets', '/expenses', '/material-requests', '/people', '/crews', '/expiring-documents']],
    ['Project Manager', ['/approvals', '/', '/projects', '/work-orders', '/procurement', '/stock', '/equipment', '/equipment/assets', '/site-reports', '/daily-sales', '/daily-profit', '/incidents', '/meetings', '/calendar', '/timesheets', '/expenses', '/imprest', '/material-requests', '/my-tasks', '/sales', '/companies', '/contacts', '/people', '/crews', '/expiring-documents']],
    ['Finance', ['/approvals', '/', '/finance', '/finance/billing-board', '/finance/receivables', '/finance/payables', '/finance/reports', '/finance/statements', '/journals', '/imprest', '/projects', '/work-orders', '/procurement', '/stock', '/equipment', '/equipment/assets', '/site-reports', '/daily-sales', '/daily-profit', '/incidents', '/meetings', '/calendar', '/expenses', '/material-requests', '/my-tasks', '/sales', '/companies', '/contacts', '/people', '/crews', '/expiring-documents']],
    ['Engineer', ['/approvals', '/', '/projects', '/work-orders', '/procurement', '/stock', '/equipment', '/equipment/assets', '/site-reports', '/daily-sales', '/daily-profit', '/incidents', '/meetings', '/calendar', '/timesheets', '/expenses', '/material-requests', '/my-tasks', '/people', '/crews', '/expiring-documents']],
    ['Admin', ['/approvals', '/', '/projects', '/work-orders', '/procurement', '/stock', '/equipment', '/equipment/assets', '/site-reports', '/daily-sales', '/daily-profit', '/incidents', '/meetings', '/calendar', '/sales', '/companies', '/contacts', '/finance', '/finance/billing-board', '/finance/receivables', '/finance/payables', '/finance/reports', '/finance/statements', '/journals', '/timesheets', '/expenses', '/imprest', '/material-requests', '/my-tasks', '/people', '/crews', '/expiring-documents']],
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
      const heading = screen.queryByRole('group', { name: group });
      if (heading) expect(heading.querySelector('button[data-rail-group-label]')).not.toBeNull();
    }
  });

  it('opens the current group and scrolls its active item into view', async () => {
    const scrollIntoView = vi.fn();
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    try {
      renderRail('/contacts');
      expect(screen.getByRole('link', { name: 'Contacts' })).toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'Sales' })).toBeInTheDocument();
      // The reveal runs after paint (#3392), so the link is still brought into view — just later.
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' }));
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });

  it('starts with every group open and every heading a button that says so', () => {
    renderRail();
    const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
    const headings = [...nav.querySelectorAll<HTMLButtonElement>('button[data-rail-group-label]')];
    expect(headings.map((h) => h.textContent)).toEqual(['Finance', 'Sales', 'Delivery', 'My work', 'HR']);
    for (const heading of headings) {
      expect(heading).toHaveAttribute('aria-expanded', 'true');
      const panel = document.getElementById(heading.getAttribute('aria-controls')!);
      expect(panel).not.toBeNull();
      expect(panel).not.toHaveAttribute('hidden');
      expect(panel!.querySelector('a[href]')).not.toBeNull();
    }
  });

  it('draws the heading as the approved row: 32px, foreground, weight 600, arrow on the right, no icon besides the arrow', () => {
    renderRail();
    const delivery = screen.getByRole('button', { name: 'Delivery' });
    expect(delivery.className).toEqual(expect.stringContaining('h-8'));
    expect(delivery.className).toEqual(expect.stringContaining('w-full'));
    expect(delivery.className).toEqual(expect.stringContaining('text-foreground'));
    expect(delivery.className).toEqual(expect.stringContaining('font-semibold'));
    expect(delivery.className).toEqual(expect.stringContaining('hover:bg-surface-hover'));
    expect(delivery.className).toEqual(expect.stringContaining('focus-visible:outline'));
    expect(delivery.className).toEqual(expect.stringContaining('mt-2'));
    expect(delivery.querySelectorAll('svg')).toHaveLength(1);
    expect(delivery.lastElementChild?.tagName.toLowerCase()).toBe('svg');
    expect(delivery.querySelector('svg')!.getAttribute('class')).toEqual(expect.stringContaining('rotate-90'));
    expect(screen.getByRole('group', { name: 'Delivery' }).className).not.toEqual(expect.stringContaining('border-l'));
  });

  it('folds a group when the row is clicked, drops the 8px above it and turns the arrow right', async () => {
    renderRail();
    const delivery = screen.getByRole('button', { name: 'Delivery' });
    await userEvent.click(delivery);
    expect(delivery).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Procurement' })).not.toBeInTheDocument();
    expect(delivery.className).not.toEqual(expect.stringContaining('mt-2'));
    expect(delivery.querySelector('svg')!.getAttribute('class')).not.toEqual(expect.stringContaining('rotate-90'));
    await userEvent.click(delivery);
    expect(delivery).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Procurement' })).toBeInTheDocument();
  });

  it.each(['{Enter}', ' '])('folds a group by keyboard (%j) and remembers it on this device', async (key) => {
    const first = renderRail();
    const delivery = screen.getByRole('button', { name: 'Delivery' });
    delivery.focus();
    await userEvent.keyboard(key);
    expect(delivery).toHaveAttribute('aria-expanded', 'false');
    expect(localStorage.getItem('shell.navigation.collapsedGroups')).toBe(JSON.stringify(['Delivery']));
    first.unmount();
    renderRail();
    expect(screen.getByRole('button', { name: 'Delivery' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Procurement' })).not.toBeInTheDocument();
  });

  it('reads the saved list tolerantly: junk, the wrong shape and unknown names all start open', () => {
    for (const saved of ['not json', '{"a":1}', '"Delivery"', '[1,null,"Nonsense"]']) {
      localStorage.setItem('shell.navigation.collapsedGroups', saved);
      const view = renderRail();
      expect(screen.queryAllByRole('button', { expanded: false })).toHaveLength(0);
      view.unmount();
    }
    localStorage.setItem('shell.navigation.collapsedGroups', JSON.stringify(['Nonsense', 'Sales']));
    renderRail();
    expect(screen.getByRole('button', { name: 'Sales' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Finance' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps two rails on this device in step, the drawer and the desktop rail alike', async () => {
    renderRail('/');
    renderRail('/', true);
    const [desktop, drawer] = screen.getAllByRole('button', { name: 'Sales' });
    await userEvent.click(desktop);
    expect(desktop).toHaveAttribute('aria-expanded', 'false');
    expect(drawer).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(drawer);
    expect(desktop).toHaveAttribute('aria-expanded', 'true');
  });

  it('follows a change made in another tab', async () => {
    renderRail();
    localStorage.setItem('shell.navigation.collapsedGroups', JSON.stringify(['HR']));
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'shell.navigation.collapsedGroups' })); });
    expect(screen.getByRole('button', { name: 'HR' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens a closed group once when the person lands on a page inside it, then lets them close it', async () => {
    localStorage.setItem('shell.navigation.collapsedGroups', JSON.stringify(['Delivery', 'Sales']));
    renderRail('/projects');
    const delivery = screen.getByRole('button', { name: 'Delivery' });
    expect(delivery).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Sales' })).toHaveAttribute('aria-expanded', 'false');
    expect(localStorage.getItem('shell.navigation.collapsedGroups')).toBe(JSON.stringify(['Sales']));
    await userEvent.click(delivery);
    expect(delivery).toHaveAttribute('aria-expanded', 'false');
    expect(delivery.className).toEqual(expect.stringContaining('bg-accent'));
    expect(delivery).not.toHaveAttribute('aria-current');
    expect(delivery).toHaveAccessibleDescription('Contains the current page');
    expect(screen.getByRole('button', { name: 'Sales' }).className).not.toEqual(expect.stringContaining('bg-accent'));
    await userEvent.click(delivery);
    expect(delivery).toHaveAttribute('aria-expanded', 'true');
    expect(delivery).not.toHaveAccessibleDescription('Contains the current page');
    expect(delivery.className).not.toEqual(expect.stringContaining('bg-accent'));
  });

  it('keeps the current page\'s group closed when the drawer is opened again', async () => {
    const first = renderRail('/projects', true);
    await userEvent.click(screen.getByRole('button', { name: 'Delivery' }));
    first.unmount();
    renderRail('/projects', true);
    expect(screen.getByRole('button', { name: 'Delivery' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens the group again when the person leaves it and comes back', async () => {
    const first = renderRail('/projects');
    await userEvent.click(screen.getByRole('button', { name: 'Delivery' }));
    first.unmount();
    renderRail('/').unmount();
    renderRail('/projects');
    expect(screen.getByRole('button', { name: 'Delivery' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('still folds when the browser blocks storage', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    try {
      renderRail('/projects');
      await userEvent.click(screen.getByRole('button', { name: 'Finance' }));
      expect(screen.getByRole('button', { name: 'Finance' })).toHaveAttribute('aria-expanded', 'false');
    } finally { get.mockRestore(); set.mockRestore(); }
  });

  it('opens the landing group in the rail and the drawer together without a React warning', () => {
    localStorage.setItem('shell.navigation.collapsedGroups', '["Delivery"]');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(<MemoryRouter initialEntries={['/projects']}><Rail /><RailDrawerContext.Provider value><Rail /></RailDrawerContext.Provider></MemoryRouter>);
      for (const heading of screen.getAllByRole('button', { name: 'Delivery' })) expect(heading).toHaveAttribute('aria-expanded', 'true');
      expect(error).not.toHaveBeenCalled();
    } finally { error.mockRestore(); }
  });

  it('keeps the full ordered groups available to an Engineer', () => {
    roleState.role = 'Engineer';
    renderRail();
    expect(screen.getByRole('link', { name: 'Calendar' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Procurement' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Projects' })).toBeInTheDocument();
  });
});
