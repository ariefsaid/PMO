import { describe, expect, it } from 'vitest';
import { breadcrumbForPath, modulesForRole, MODULES, railParentForPath } from '../routeMatch';
import { UserRole } from '@/types';

describe('Finance route matching', () => {
  it('keeps billing destinations distinct and gives each finance page its Finance trail', () => {
    for (const [path, label] of [
      ['/finance/billing-board', 'Billing board'],
      ['/finance/billing-plan', 'Billing plan'],
      ['/finance/opening-balances', 'Opening balances'],
      ['/finance/receivables', 'Receivables'],
      ['/finance/payables', 'Payables'],
      ['/finance/reports', 'Reports'],
      ['/finance/statements', 'Statements'],
      ['/finance/work-in-hand', 'Work in hand'],
    ]) {
      expect(breadcrumbForPath(path).map((part) => part.label)).toEqual(['Finance', label]);
    }
    expect(railParentForPath('/finance/billing-board')).not.toBe('/finance/receivables');
    expect(railParentForPath('/finance/billing-plan')).not.toBe('/finance/receivables');
    expect(railParentForPath('/finance/opening-balances')).toBe('/finance');
  });
  it('uses Finance for the hub and Finance › area breadcrumbs', () => {
    expect(breadcrumbForPath('/finance')).toEqual([
      { label: 'Finance', i18nKey: 'shell.nav.finance' },
    ]);
    expect(breadcrumbForPath('/finance/receivables')).toEqual([
      { label: 'Finance', i18nKey: 'shell.nav.finance', href: '/finance', onClick: expect.any(Function) },
      { label: 'Receivables', i18nKey: 'shell.nav.receivables' },
    ]);
    expect(breadcrumbForPath('/sales-invoices/invoice-1').map((part) => part.label)).toEqual(['Finance', 'Receivables', 'Invoice record']);
    expect(breadcrumbForPath('/incoming-payments/receipt-1').map((part) => part.label)).toEqual(['Finance', 'Receivables', 'Payment record']);
    expect(railParentForPath('/sales-invoices/invoice-1')).toBe('/finance/receivables');
    expect(MODULES.find((module) => module.module === 'finance')).toMatchObject({ label: 'Finance', labelKey: 'shell.nav.finance' });
  });

  it('exposes the Finance destinations to Exec, Finance and Admin; PM and Engineer get only the gated billing plan', () => {
    const expected = ['/finance', '/finance/billing-board', '/finance/receivables', '/finance/payables', '/finance/payment-lists', '/finance/reports', '/finance/statements'];
    for (const role of [UserRole.Executive, UserRole.Finance, UserRole.Admin]) {
      expect(modulesForRole(role).filter((item) => item.module.startsWith('finance')).map((item) => item.path)).toEqual(expected);
    }
    for (const role of [UserRole.ProjectManager, UserRole.Engineer]) {
      expect(modulesForRole(role).filter((item) => item.module.startsWith('finance')).map((item) => [item.path, item.permission])).toEqual([['/finance/billing-plan', ['view', 'billingPlan']]]);
    }
  });
});
