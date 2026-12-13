import { describe, expect, it } from 'vitest';
import { breadcrumbForPath, railParentForPath } from '../routeMatch';

describe('billing pages read Finance > page and have their own rail entries', () => {
  it.each([
    ['/finance/billing-board', 'Billing board', 'finance:billingBoard.title'],
    ['/finance/billing-plan', 'Billing plan', 'finance:billingPlan.title'],
  ])('%s resolves its title with Finance as the parent', (path, label, i18nKey) => {
    const crumbs = breadcrumbForPath(path);
    expect(crumbs.map((c) => c.label)).toEqual(['Finance', label]);
    expect(crumbs[1].i18nKey).toBe(i18nKey);
    expect(crumbs[0].href).toBe('/finance');
    expect(railParentForPath(path)).toBeUndefined();
  });
});
