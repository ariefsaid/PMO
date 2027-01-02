import { describe, expect, it } from 'vitest';
import { entityRoute } from '../notificationEntity';
import { breadcrumbForPath, railParentForPath } from '../routeMatch';

describe('the page that each payment request notice opens', () => {
  it('a payment request opens its own page, and a payment list opens its own page', () => {
    expect(entityRoute({ type: 'payment_request', id: 'r1', label: 'PR-1' })).toBe('/payment-requests/r1');
    expect(entityRoute({ type: 'payment_list', id: 'l1', label: 'January' })).toBe('/finance/payment-lists/l1');
  });
  it.each([
    ['/finance/payment-lists', '/finance/payment-lists', ['Finance', 'Payment lists']],
    ['/finance/payment-lists/l1', '/finance/payment-lists', ['Finance', 'Payment lists']],
  ])('%s lights its entry in the rail and never reads "Not found"', (path, parent, labels) => {
    expect(railParentForPath(path)).toBe(parent);
    expect(breadcrumbForPath(path).map((crumb) => crumb.label)).toEqual(labels);
  });
  it('a payment request lights its own menu entry, and its trail names the list and the request', () => {
    for (const path of ['/payment-requests', '/payment-requests/new', '/payment-requests/r1']) expect(railParentForPath(path)).toBeUndefined();
    expect(breadcrumbForPath('/payment-requests').map((crumb) => crumb.label)).toEqual(['Payment requests']);
    expect(breadcrumbForPath('/payment-requests/new').map((crumb) => crumb.label)).toEqual(['Payment requests', 'New request']);
    expect(breadcrumbForPath('/payment-requests/r1', 'Crane, October').map((crumb) => crumb.label)).toEqual(['Payment requests', 'Crane, October']);
  });
  it('a record links back to its list', () => {
    expect(breadcrumbForPath('/payment-requests/r1')[0].href).toBe('/payment-requests');
    expect(breadcrumbForPath('/finance/payment-lists/l1')[1].href).toBe('/finance/payment-lists');
  });
});
