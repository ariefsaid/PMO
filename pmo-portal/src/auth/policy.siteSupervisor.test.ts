import { describe, expect, it } from 'vitest';
import { can } from './policy';

// 2886: the site supervisor's site stock and default validation (its own work orders), mirrored from the server (UX only).
describe('site supervisor rights (2886)', () => {
  const sup = { realRole: 'Engineer' as const, builtInRoleKey: 'site_supervisor', currentUserId: 'u1' };
  const keeper = { realRole: 'Engineer' as const, builtInRoleKey: 'storekeeper', currentUserId: 'u1' };

  it('S1 the supervisor sends from a supervised site; nobody else sends from a site they do not keep', () => {
    expect(can('send', 'stockTransfer', { ...sup, record: { supervisesSite: true } })).toBe(true);
    expect(can('send', 'stockTransfer', { ...sup, record: { supervisesSite: false } })).toBe(false);
    expect(can('send', 'stockTransfer', { ...keeper, record: { supervisesSite: true } })).toBe(false);
    expect(can('send', 'stockTransfer', { ...keeper, record: { isKeeper: true } })).toBe(true);
    expect(can('send', 'stockTransfer', { ...sup, record: { supervisesSite: true, viewOnly: true } })).toBe(false);
  });

  it('S1 a shortfall is settled by a party to the transfer, not by the supervisor who counted it', () => {
    expect(can('resolve', 'stockTransfer', { ...sup, record: { isParty: false } })).toBe(false);
    expect(can('resolve', 'stockTransfer', { ...keeper, record: { isParty: true } })).toBe(true);
    expect(can('resolve', 'stockTransfer', { realRole: 'Admin', record: {} })).toBe(true);
  });

  it('S1 the supervisor validates another person\'s report by default on its own work orders, never their own, and not once an Admin list leaves them out', () => {
    const approve = (key: string | null, roles: string[], author = 'u2', supervisesWorkOrder?: boolean) =>
      can('approve', 'dailySiteReport', { realRole: 'Engineer', builtInRoleKey: key, currentUserId: 'u1', dailyReportValidateRoles: roles, record: { author_id: author, supervisesWorkOrder } });
    expect(approve('site_supervisor', [])).toBe(true);
    expect(approve('site_supervisor', [], 'u2', true)).toBe(true);
    expect(approve('site_supervisor', [], 'u2', false)).toBe(false);
    expect(approve('site_supervisor', [], 'u1')).toBe(false);
    expect(approve('site_supervisor', ['quantity_surveyor'])).toBe(false);
    expect(approve('storekeeper', [])).toBe(false);
  });
});
