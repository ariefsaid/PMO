import { describe, expect, it } from 'vitest';
import { breadcrumbForPath, CHILD_PAGE_CRUMB } from '../routeMatch';

describe('place-name coherence (R2-NAMES-FIX)', () => {
  it('for each fixed stock/equipment sub-route, the top-bar current crumb equals the tab/child nav label', () => {
    const fixedChildRoutes = [
      { path: '/stock/documents', expected: 'Documents' },
      { path: '/stock/ledger', expected: 'Ledger' },
      { path: '/stock/reorder', expected: 'Reorder' },
      { path: '/equipment/assets', expected: 'Assets' },
      { path: '/equipment/availability', expected: 'Availability' },
    ] as const;

    for (const { path, expected } of fixedChildRoutes) {
      const crumbs = breadcrumbForPath(path);
      const topBarName = crumbs[crumbs.length - 1].label;
      const childConfig = CHILD_PAGE_CRUMB[path];
      expect(childConfig, `CHILD_PAGE_CRUMB config for ${path}`).toBeDefined();
      expect(topBarName, `Top-bar name for ${path}`).toBe(childConfig.label);
      expect(topBarName, `Top-bar name for ${path}`).toBe(expected);
    }
  });
});
