import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import { can } from '@/src/auth/policy';
import { allowedActions, sodGateMessage } from './mainAction';
import type { ProcurementDetail } from '@/src/lib/db/procurementLifecycle';

const t = ((_key: string, fallback?: string) => fallback ?? _key) as unknown as TFunction;
// The Project Administrator: an Engineer-level person who orders by role and records an approved project purchase's steps.
const steps = (status: Parameters<typeof allowedActions>[0], isRequester = false, approved = status !== 'Draft' && status !== 'Requested', hasBill = true) => {
  const ctx = {
    realRole: 'Engineer' as const, builtInRoleKey: 'project_administrator', currentUserId: 'me',
    record: { project_id: 'p1', status, approved_by_id: approved ? 'mgr' : null, requested_by_id: isRequester ? 'me' : 'mgr', has_bill: hasBill },
  };
  return allowedActions(status, 'Engineer', isRequester, false, t, true, false, true, true, undefined,
    can('recordSteps', 'procurement', ctx), can('recordPayment', 'procurement', ctx)).map((a) => a.to);
};

describe('AC-PAR-012 the Project Administrator is offered the record steps of a project purchase, never a decision', () => {
  it('confirms receipt, records the supplier invoice and pays', () => {
    expect(steps('Ordered')).toContain('Received');
    expect(steps('Received')).toContain('Vendor Invoiced');
    expect(steps('Vendor Invoiced')).toContain('Paid');
  });
  it('orders an approved purchase and starts quoting it', () => {
    expect(steps('Approved')).toEqual(expect.arrayContaining(['Vendor Quoted', 'Ordered']));
  });
  it('is never offered Approve or Return, even on a request it did not raise', () => {
    expect(steps('Requested')).not.toContain('Approved');
    expect(steps('Requested')).not.toContain('Rejected');
  });
  it('is never offered a step on a purchase still in Draft (it has not been approved)', () => {
    expect(steps('Draft', true)).not.toContain('Paid');
    expect(steps('Draft', true)).not.toContain('Vendor Invoiced');
    expect(steps('Draft', true)).not.toContain('Ordered');
  });
  it('is not offered a record step on a purchase that has no recorded approval (a manager ordered it straight away)', () => {
    expect(steps('Ordered', false, false)).not.toContain('Received');
    expect(steps('Vendor Invoiced', false, false)).not.toContain('Paid');
  });
  it('is offered Pay only with a supplier bill recorded, and never on a purchase it raised itself', () => {
    expect(steps('Vendor Invoiced', false, true, false)).not.toContain('Paid');
    expect(steps('Vendor Invoiced', true)).not.toContain('Paid');
  });
  it('the receipt gate note is not shown to the person who may confirm receipt', () => {
    const p = { status: 'Ordered', requested_by: null } as unknown as ProcurementDetail;
    expect(sodGateMessage(p, 'Engineer', false, undefined, true)).toBeNull();
    expect(sodGateMessage(p, 'Engineer', false)).not.toBeNull();
  });
});
