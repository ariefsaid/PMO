import { describe, expect, it } from 'vitest';
import { namespacesForPath, preloadRuleForPath } from '@/routePreload';
import { NAV_REGISTRY } from '@/src/components/shell/navRegistry';

describe('the payment request addresses', () => {
  it.each([
    ['/payment-requests', '/payment-requests'], ['/payment-requests/new', '/payment-requests/new'], ['/payment-requests/abc', '/payment-requests/:id'],
    ['/finance/payment-lists', '/finance/payment-lists'], ['/finance/payment-lists/abc', '/finance/payment-lists/:id'],
  ])('%s opens the row %s with its words', (address, row) => {
    expect(preloadRuleForPath(address)?.path).toBe(row);
    expect(namespacesForPath(address)).toContain('paymentRequests');
  });

  it('the purchase pages and the list of settings name the requests, and no other page that existed before loads the words', () => {
    for (const address of ['/procurement', '/procurement/abc', '/administration/all-settings']) expect(namespacesForPath(address).filter((name) => name.startsWith('payment')), address).toEqual(['paymentRequests']);
    for (const address of ['/finance/payables', '/approvals', '/administration/setup-workflows']) {
      expect(namespacesForPath(address).filter((name) => name.startsWith('payment')), address).toEqual([]);
    }
  });

  it('has one menu entry for the requests and one for the payment lists', () => {
    expect(NAV_REGISTRY.map((item) => item.path).filter((path) => /payment-requests|payment-lists/.test(path)).sort()).toEqual(['/finance/payment-lists', '/payment-requests']);
  });
});
