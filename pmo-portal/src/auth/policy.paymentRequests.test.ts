import { describe, expect, it } from 'vitest';
import { ALL_ROLES } from './coarseRoles';
import { visibleNavItems } from '@/src/components/shell/navVisibility';
import { UserRole } from '@/types';
import { can, type Action, type Entity, type PolicyContext, type Role } from './policy';

const roles = (action: Action, entity: Entity, rest: Partial<PolicyContext> = {}) =>
  (ALL_ROLES as readonly Role[]).filter((realRole) => can(action, entity, { realRole, currentUserId: 'me', ...rest })).sort();
const ALL = [...ALL_ROLES].sort();
const mine = { requester_id: 'me' };

describe('payment requests (the database functions decide; this hides what they refuse)', () => {
  it('every full account reads and starts a request', () => {
    expect(roles('view', 'paymentRequest')).toEqual(ALL);
    expect(roles('create', 'paymentRequest')).toEqual(ALL);
  });

  it('a light account, an inactive member and a person who views as another have no write', () => {
    const light = { builtInRoleKey: 'field_user' };
    for (const rest of [light, { activeMember: false }]) {
      expect(roles('view', 'paymentRequest', rest)).toEqual([]);
      expect(roles('create', 'paymentRequest', rest)).toEqual([]);
      expect(roles('create', 'paymentList', rest)).toEqual([]);
    }
    expect(roles('create', 'paymentRequest', { record: { viewOnly: true } })).toEqual([]);
    expect(roles('send', 'paymentRequest', { record: { ...mine, status: 'draft', viewOnly: true } })).toEqual([]);
  });

  it('only the requester edits and sends, while the request is a draft or returned', () => {
    for (const action of ['edit', 'send'] as const) {
      for (const status of ['draft', 'returned']) expect(roles(action, 'paymentRequest', { record: { ...mine, status } })).toEqual(ALL);
      for (const status of ['waiting', 'approved', 'rejected', 'cancelled', 'imported']) expect(roles(action, 'paymentRequest', { record: { ...mine, status } })).toEqual([]);
      expect(roles(action, 'paymentRequest', { record: { requester_id: 'other', status: 'draft' } })).toEqual([]);
    }
  });

  it('the requester cancels until the approval; Finance and Admin cancel a returned request, or an open one while the organisation is paused', () => {
    for (const status of ['draft', 'waiting', 'returned']) expect(roles('cancel', 'paymentRequest', { record: { ...mine, status } })).toEqual(ALL);
    expect(roles('cancel', 'paymentRequest', { record: { ...mine, status: 'approved' } })).toEqual([]);
    expect(roles('cancel', 'paymentRequest', { record: { requester_id: 'other', status: 'returned' } })).toEqual(['Admin', 'Finance']);
    expect(roles('cancel', 'paymentRequest', { record: { requester_id: 'other', status: 'waiting' } })).toEqual([]);
    expect(roles('cancel', 'paymentRequest', { record: { requester_id: 'other', status: 'waiting', paused: true } })).toEqual(['Admin', 'Finance']);
  });

  it('only a holder of the open step decides, never the requester', () => {
    expect(roles('decide', 'paymentRequest', { record: { requester_id: 'other', holdsStep: true } })).toEqual(['Admin', 'Executive', 'Finance', 'Project Manager']);
    expect(roles('decide', 'paymentRequest', { record: { requester_id: 'other' } })).toEqual([]);
    expect(roles('decide', 'paymentRequest', { record: { ...mine, holdsStep: true } })).toEqual([]);
  });

  it('Finance takes over a request and links its order; only Admin manages the settings', () => {
    expect(roles('reassign', 'paymentRequest')).toEqual(['Finance']);
    expect(roles('link', 'paymentRequest')).toEqual(['Finance']);
    expect(roles('manage', 'paymentRequest')).toEqual(['Admin']);
  });
});

describe('the Billing Officer reads no payment', () => {
  const finance = (action: Action, entity: Entity, rest: Partial<PolicyContext> = {}) => can(action, entity, { realRole: 'Finance', currentUserId: 'me', builtInRoleKey: 'billing_officer', ...rest });

  it('has no right on a payment list', () => {
    for (const action of ['view', 'create', 'edit', 'send', 'pay'] as const) expect(finance(action, 'paymentList'), action).toBe(false);
  });

  it('the menu hides the payment lists and keeps the payment requests', () => {
    const menu = (builtInRoleKey: string) => visibleNavItems({
      role: UserRole.Finance, realRole: UserRole.Finance, featureEnabled: () => true, canViewStatements: true, userViewsEnabled: true, hasEligibleTimesheets: true, paymentRequestsEnabled: true,
      may: (action, entity) => finance(action, entity, { builtInRoleKey }),
    }).map((item) => item.to).filter((to) => to === '/finance/payment-lists' || to === '/payment-requests');
    expect(menu('finance_officer')).toEqual(['/finance/payment-lists', '/payment-requests']);
    expect(menu('billing_officer')).toEqual(['/payment-requests']);
  });

  it('has the rights of a requester on a payment request, and none of Finance', () => {
    for (const action of ['view', 'create'] as const) expect(finance(action, 'paymentRequest'), action).toBe(true);
    for (const action of ['reassign', 'link'] as const) expect(finance(action, 'paymentRequest'), action).toBe(false);
    expect(finance('decide', 'paymentRequest', { record: { requester_id: 'other', holdsStep: true } })).toBe(false);
    expect(finance('cancel', 'paymentRequest', { record: { requester_id: 'other', status: 'returned' } })).toBe(false);
    expect(finance('cancel', 'paymentRequest', { record: { ...mine, status: 'returned' } })).toBe(true);
  });
});

describe('payment lists', () => {
  it('Finance builds and sends; Finance, Executive and Admin read; Finance and Admin pay', () => {
    for (const action of ['create', 'edit', 'send'] as const) expect(roles(action, 'paymentList')).toEqual(['Finance']);
    expect(roles('view', 'paymentList')).toEqual(['Admin', 'Executive', 'Finance']);
    expect(roles('pay', 'paymentList')).toEqual(['Admin', 'Finance']);
  });

  it('only the named Executive or Admin decides', () => {
    expect(roles('decide', 'paymentList', { record: { decider_id: 'me' } })).toEqual(['Admin', 'Executive']);
    expect(roles('decide', 'paymentList', { record: { decider_id: 'other' } })).toEqual([]);
  });
});
