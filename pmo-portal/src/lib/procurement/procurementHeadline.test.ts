import { describe, expect, it } from 'vitest';
import { canShowProcurementHeadline } from './procurementHeadline';

describe('unfiltered procurement headline', () => {
  it.each(['Admin', 'Executive', 'Finance'] as const)('allows the unfiltered %s list', (role) => {
    expect(canShowProcurementHeadline(role, '?view=board')).toBe(true);
  });
  it.each(['?q=steel', '?status=Paid', '?project=1', '?supplier=1', '?raisedBy=1', '?category=1', '?stage=pay', '?next=done', '?tab=needs-you', '?tab=orphans', '?create=1'])('does not show organisation totals for %s', (search) => {
    expect(canShowProcurementHeadline('Admin', search)).toBe(false);
  });
  it('shows them to the Executive at the orphans address, which opens the full list for that role', () => {
    expect(canShowProcurementHeadline('Executive', '?tab=orphans')).toBe(true);
    expect(canShowProcurementHeadline('Finance', '?tab=orphans')).toBe(false);
  });
  it('does not show organisation totals for narrower roles', () => {
    expect(canShowProcurementHeadline('Engineer', '')).toBe(false);
    expect(canShowProcurementHeadline('Project Manager', '')).toBe(false);
    expect(canShowProcurementHeadline(null, '')).toBe(false);
  });
});
