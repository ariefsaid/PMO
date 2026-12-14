import { describe, expect, it } from 'vitest';
import { breadcrumbForPath, railParentForPath } from '../routeMatch';

describe('purchase type settings navigation', () => {
  it('names the settings page under Administration', () => {
    const path = '/purchase-types/settings';
    const crumbs = breadcrumbForPath(path);
    expect(crumbs.map((crumb) => crumb.label)).toEqual(['Administration', 'Purchase types']);
    expect(crumbs[0].href).toBe('/administration');
    expect(crumbs[1].i18nKey).toBe('purchaseTypes:settings.title');
    expect(railParentForPath(path)).toBe('/administration');
  });

  it.each([
    ['/administration/plan', '/administration', ['Administration', 'Your plan']],
    ['/equipment-plans', '/procurement', ['Procurement', 'Monthly equipment plan']],
    ['/equipment-plans/settings', '/administration', ['Administration', 'Monthly plan settings']],
    ['/material-requests/settings', '/administration', ['Administration', 'Material request settings']],
    ['/equipment/expiring', '/expiring-documents', ['Expiring documents']],
    ['/site-reports/crews', '/site-reports', ['Site reports', 'Crews on time']],
    ['/sales', undefined, ['Sales Pipeline']],
  ])('keeps %s aligned with its menu', (path, parent, labels) => {
    expect(railParentForPath(path)).toBe(parent);
    expect(breadcrumbForPath(path).map((part) => part.label)).toEqual(labels);
  });
});
