/**
 * Request count: the rail is on every page, so its saved-views read runs only for an org that has the
 * user_views module (the hook gets the entitlement as `enabled`).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import React from 'react';

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: 'Executive', realRole: 'Executive', canImpersonate: false, viewAs: vi.fn() }),
}));
const { useUserViews, orgFeaturesState } = vi.hoisted(() => ({
  useUserViews: vi.fn((_enabled?: boolean) => ({ data: [], isPending: false, isError: false })),
  orgFeaturesState: { value: undefined as Record<string, boolean | undefined> | undefined },
}));
vi.mock('@/src/hooks/useUserViews', () => ({ useUserViews }));
vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({ data: orgFeaturesState.value }) }));
vi.mock('@/src/auth/useIsOperator', () => ({ useIsOperator: () => false }));
import { Rail } from '../Rail';

const renderRail = () => render(<MemoryRouter><Rail /></MemoryRouter>);

describe('Rail saved-views read', () => {
  beforeEach(() => useUserViews.mockClear());
  afterEach(() => vi.unstubAllGlobals());

  it('starts the saved-views read when its rail section becomes visible', () => {
    const observers: Array<{ target?: Element; fire: () => void }> = [];
    class Observer {
      target?: Element;
      callback: IntersectionObserverCallback;
      constructor(callback: IntersectionObserverCallback) { this.callback = callback; observers.push(this); }
      observe(target: Element) { this.target = target; }
      disconnect() {} unobserve() {} takeRecords() { return []; }
      fire() { this.callback([{ target: this.target, isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
    }
    vi.stubGlobal('IntersectionObserver', Observer);
    orgFeaturesState.value = { user_views: true };
    renderRail();
    expect(useUserViews.mock.calls.at(-1)?.[0]).toBe(false);
    const observer = observers.find((o) => o.target?.hasAttribute('data-rail-user-views'));
    expect(observer).toBeDefined();
    act(() => observer!.fire());
    expect(useUserViews.mock.calls.at(-1)?.[0]).toBe(true);
  });

  it('starts immediately on a saved-view route even when the rail section is offscreen', () => {
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} takeRecords() { return []; } });
    orgFeaturesState.value = { user_views: true };
    render(<MemoryRouter initialEntries={['/views/v1']}><Rail /></MemoryRouter>);
    expect(useUserViews.mock.calls.at(-1)?.[0]).toBe(true);
  });

  it('is not enabled for an org without the user_views module', () => {
    orgFeaturesState.value = { user_views: false };
    renderRail();
    expect(useUserViews).toHaveBeenCalled();
    expect(useUserViews.mock.calls.every(([enabled]) => enabled === false)).toBe(true);
  });

  it('is enabled for an org with the module', () => {
    orgFeaturesState.value = { user_views: true };
    renderRail();
    expect(useUserViews).toHaveBeenCalled();
    expect(useUserViews.mock.calls.every(([enabled]) => enabled === true)).toBe(true);
  });
});
