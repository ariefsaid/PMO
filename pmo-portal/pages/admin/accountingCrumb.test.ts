import { describe, expect, it } from 'vitest';
import { withAccountingGroupCrumb } from '@/src/lib/admin/settingsGroups';

const t = ((_key: string, fallback: string) => fallback) as never;
const parts = [{ label: 'Administration', href: '/administration/users' }, { label: 'Accounting setup', i18nKey: 'admin.nav.accounting' }];

describe('breadcrumb of the accounting pages', () => {
  it.each([
    ['', 'Tax and fiscal year'],
    ['#accounting-approvals', 'Spend approvals'],
    ['#accounting-orders', 'Purchasing rules'],
    ['#accounting-posting', 'Costs and account mapping'],
    ['#org-hide-prices', 'Purchasing rules'],
  ])('names the open page for %s', (hash, name) => {
    const next = withAccountingGroupCrumb(parts, '/administration/accounting', hash, t);
    expect(next.at(-1)).toEqual({ label: name });
    expect(next[0]).toBe(parts[0]);
  });
  it('leaves every other route alone', () => {
    expect(withAccountingGroupCrumb(parts, '/administration/projects', '#projects-site', t)).toBe(parts);
  });
});
