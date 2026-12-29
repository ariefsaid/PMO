/**
 * The "More below" button: it sits over the foot of the scrolling list while content continues below, scrolls the list down by about one view,
 * and goes away at the end. Layout does not exist in jsdom, so each test states the list's geometry.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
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

beforeEach(() => { roleState.role = 'Executive'; localStorage.clear(); sessionStorage.clear(); });

const geometry = { scrollHeight: 1200, clientHeight: 500 };
let scrollBy: ReturnType<typeof vi.fn>;
const original = {
  scrollHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight'),
  clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight'),
};
beforeEach(() => {
  geometry.scrollHeight = 1200;
  geometry.clientHeight = 500;
  scrollBy = vi.fn();
  Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get() { return (this as HTMLElement).hasAttribute('data-rail-scroll-region') ? geometry.scrollHeight : 0; } });
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get() { return (this as HTMLElement).hasAttribute('data-rail-scroll-region') ? geometry.clientHeight : 0; } });
  Element.prototype.scrollBy = scrollBy as unknown as typeof Element.prototype.scrollBy;
  // Like the browser, a ResizeObserver reports once when it starts watching; `resized()` plays a later size change.
  watchers.length = 0;
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: () => void) {}
    observe() { watchers.push(this.callback); this.callback(); }
    unobserve() {}
    disconnect() {}
  });
});
const watchers: Array<() => void> = [];
const resized = () => act(() => { for (const callback of watchers) callback(); });
afterEach(() => {
  for (const key of ['scrollHeight', 'clientHeight'] as const) {
    if (original[key]) Object.defineProperty(Element.prototype, key, original[key]!);
    else Reflect.deleteProperty(Element.prototype, key);
  }
  Reflect.deleteProperty(Element.prototype, 'scrollBy');
  vi.unstubAllGlobals();
});
const region = () => document.querySelector<HTMLElement>('[data-rail-scroll-region]')!;
const more = () => screen.queryByRole('button', { name: 'More below' });

describe('Rail "More below" button', () => {
  it('shows while the list continues below, 32px high, on the panel with a top border, and replaces the thin line', () => {
    renderRail();
    const button = more()!;
    expect(button).toBeInTheDocument();
    expect(button.className).toEqual(expect.stringContaining('h-8'));
    expect(button.className).toEqual(expect.stringContaining('border-t'));
    expect(button.className).toEqual(expect.stringContaining('bg-surface-panel'));
    expect(button.className).toEqual(expect.stringContaining('absolute'));
    expect(button.querySelector('svg')!.getAttribute('class')).toEqual(expect.stringContaining('rotate-90'));
    expect(document.querySelector('.h-px.bg-border')).toBeNull();
  });

  it('stays over the foot of the list on a touch screen, so it never covers the Assistant entry below the list', () => {
    // On a coarse pointer the unlayered `.touch-target` rule makes its element `position: relative`. That beats a plain `absolute`
    // utility and drops the button onto the row below the list. Its 44px touch area must also end at its own lower edge.
    expect(readFileSync(resolve(process.cwd(), 'index.css'), 'utf8')).toMatch(/@media \(pointer: coarse\) \{\s*\.touch-target \{ position: relative; \}/);
    renderRail();
    expect(more()!).toHaveClass('touch-target', '!absolute', 'bottom-0', 'pointer-coarse:h-11');
  });

  it('is absent when everything fits', () => {
    geometry.scrollHeight = 500;
    renderRail();
    expect(more()).toBeNull();
  });

  it('scrolls the list down by about one view, smooth', async () => {
    renderRail();
    await userEvent.click(more()!);
    expect(scrollBy).toHaveBeenCalledWith({ top: 436, behavior: 'smooth' });
  });

  it('scrolls at once when the person asks for reduced motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }));
    renderRail();
    await userEvent.click(more()!);
    expect(scrollBy).toHaveBeenCalledWith({ top: 436, behavior: 'auto' });
  });

  it('goes away at the end of the list and comes back when scrolled up', () => {
    renderRail();
    region().scrollTop = 700;
    fireEvent.scroll(region());
    expect(more()).toBeNull();
    region().scrollTop = 300;
    fireEvent.scroll(region());
    expect(more()).toBeInTheDocument();
  });

  it('comes back when a group opens and makes the list longer', async () => {
    geometry.scrollHeight = 700;
    localStorage.setItem('shell.navigation.collapsedGroups', JSON.stringify(['Finance']));
    renderRail();
    region().scrollTop = 200;
    fireEvent.scroll(region());
    expect(more()).toBeNull();
    geometry.scrollHeight = 1200;
    await userEvent.click(screen.getByRole('button', { name: 'Finance' }));
    resized();
    expect(more()).toBeInTheDocument();
  });

  it('keeps keyboard focus on a link clear of the button, and hands focus on when the button goes away', () => {
    renderRail();
    expect(region().className).toEqual(expect.stringContaining('scroll-pb-11'));
    more()!.focus();
    region().scrollTop = 700;
    fireEvent.scroll(region());
    expect(more()).toBeNull();
    expect(document.activeElement?.tagName).toBe('A');
  });

  it('hands focus to a visible destination when the last group is closed', () => {
    localStorage.setItem('shell.navigation.collapsedGroups', '["HR"]');
    renderRail();
    more()!.focus();
    region().scrollTop = 700;
    fireEvent.scroll(region());
    expect(document.activeElement?.tagName).toBe('A');
    expect(document.activeElement?.closest('[hidden]')).toBeNull();
  });

  it('scrolls a link into view for the keyboard only, so a mouse press never moves the link away from the pointer', () => {
    const scrollIntoView = vi.fn();
    const originalScroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    const matches = vi.spyOn(Element.prototype, 'matches');
    try {
      renderRail();
      const link = screen.getByRole('link', { name: 'Stock' });
      matches.mockImplementation((selector) => selector !== ':focus-visible');
      fireEvent.focus(link);
      expect(scrollIntoView.mock.contexts).not.toContain(link);
      matches.mockImplementation(() => true);
      fireEvent.focus(link);
      expect(scrollIntoView.mock.contexts).toContain(link);
    } finally {
      matches.mockRestore();
      Element.prototype.scrollIntoView = originalScroll;
    }
  });

  it('adds no clipping: links stay clickable and unhidden', () => {
    renderRail();
    for (const link of screen.getAllByRole('link')) {
      expect(link.style.opacity).toBe('');
      expect(link.style.pointerEvents).toBe('');
    }
  });

  it('brings the current page clear of the button when the button would cover it', async () => {
    const scrollIntoView = vi.fn();
    const originalScroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    // The list ends at 500 and the button covers 468 to 500: a link at 466 to 498 is inside the list and still hidden.
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.hasAttribute('data-rail-scroll-region')) return new DOMRect(0, 0, 250, 500);
      if (this.getAttribute('aria-current') === 'page') return new DOMRect(0, 466, 250, 32);
      return new DOMRect(0, 0, 0, 0);
    });
    try {
      renderRail('/stock');
      await vi.waitFor(() => expect(scrollIntoView.mock.contexts).toContain(screen.getByRole('link', { name: 'Stock' })));
    } finally {
      rect.mockRestore();
      Element.prototype.scrollIntoView = originalScroll;
    }
  });
});
