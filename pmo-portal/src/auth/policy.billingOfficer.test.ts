import { describe, expect, it } from 'vitest';
import { can } from './policy';
import { allowedActions } from '@/src/lib/procurement/mainAction';
import { availableExpenseActions } from '@/src/lib/expenses/expenseRules';
import { availableFloatChangeActions, availablePlanActions, availableReplenishmentActions } from '@/src/lib/imprest/imprestRules';

const t = ((_: string, fallback: string) => fallback) as never;

describe('2895 the Billing Officer runs billing steps; Finance raises, approves and pays', () => {
  const billing = { realRole: 'Finance' as const, builtInRoleKey: 'billing_officer', currentUserId: 'bo' };
  const officer = { realRole: 'Finance' as const, builtInRoleKey: 'finance_officer', currentUserId: 'fo' };
  const noKey = { realRole: 'Finance' as const, builtInRoleKey: null, currentUserId: 'fin' };
  const draftInvoice = { record: { author_id: 'someone', author_ids: ['someone'] } };
  const draftBudget = { record: { status: 'Draft', created_by: 'pm', editor_ids: [] } };

  it.each([
    ['view', 'finance', {}],
    ['view', 'financialStatements', {}],
    ['view', 'journal', {}],
    ['approve', 'salesInvoice', {}],
    ['submit_sales_invoice', 'salesInvoice', draftInvoice],
    ['approve', 'billMatch', {}],
    ['transition', 'budgetVersion', draftBudget],
    ['pay', 'procurement', {}],
    ['approve', 'procurement', {}],
    ['create', 'incomingPayment', {}],
    ['transition', 'incomingPayment', {}],
    ['void', 'procurementInvoice', {}],
    ['archive', 'vendorWithholdingSlip', {}],
    ['approve', 'subcontractCertificate', {}],
    ['return', 'subcontractCertificate', {}],
    ['decide', 'poVariation', {}],
    ['create', 'journal', {}],
  ] as const)('AC-BO-010 %s %s: refused for the Billing Officer, kept for the Finance Officer and a Finance person with no key', (action, entity, extra) => {
    expect(can(action, entity, { ...billing, ...extra })).toBe(false);
    expect(can(action, entity, { ...officer, ...extra })).toBe(true);
    expect(can(action, entity, { ...noKey, ...extra })).toBe(true);
  });

  it('AC-BO-010 the billing board and plan stay open, billing steps still run, and raising at the step stays (#3022)', () => {
    expect(can('create', 'salesInvoice', billing)).toBe(true);
    expect(can('view', 'billingWork', billing)).toBe(true);
    expect(can('view', 'billingWork', { realRole: 'Engineer', builtInRoleKey: null })).toBe(false);
    expect(can('transition', 'billingStage', { ...billing, record: { owner_role: 'Finance', claim_created_by: 'other' } })).toBe(true);
  });

  it('AC-BO-010 no Mark as Paid action for the Billing Officer', () => {
    const paid = (mayPay: boolean) => allowedActions('Vendor Invoiced', 'Finance', false, false, t, true, false, true, false, undefined, false, false, mayPay)
      .some((action) => action.to === 'Paid');
    expect(paid(false)).toBe(false);
    expect(paid(true)).toBe(true);
  });

  it('AC-BO-010 approve a journal: refused for the Billing Officer, kept for a Finance person with no key', () => {
    const record = { maker_id: 'other', author_ids: [] as string[] };
    expect(can('approve', 'journal', { ...billing, record })).toBe(false);
    expect(can('approve', 'journal', { ...noKey, record })).toBe(true);
  });

  it('AC-BO-010 expense claims and site cash: no approve, return or pay for the Billing Officer', () => {
    const claim = (key: string | null, status: 'Submitted' | 'Approved') => availableExpenseActions({
      claim: { kind: 'reimbursement', status, claimant_id: 'eng', approved_by_id: 'pm' } as never, userId: 'me', realRole: 'Finance', builtInRoleKey: key,
    });
    expect(claim('billing_officer', 'Submitted')).not.toContain('approve');
    expect(claim('billing_officer', 'Approved')).not.toContain('pay');
    expect(claim(null, 'Submitted')).toContain('approve');
    expect(claim(null, 'Approved')).toContain('pay');
    const rep = (key: string | null) => availableReplenishmentActions({ userId: 'me', realRole: 'Finance', custodianId: 'c', builtInRoleKey: key,
      rep: { status: 'Requested', requested_by: 'c', approved_by: null } });
    expect(rep('billing_officer')).not.toContain('approveReplenishment');
    expect(rep(null)).toContain('approveReplenishment');
    const plan = (key: string | null) => availablePlanActions({ userId: 'me', realRole: 'Finance', custodianId: 'c', builtInRoleKey: key, plan: { status: 'Submitted', author_id: 'c' } });
    expect(plan('billing_officer')).not.toContain('approvePlan');
    expect(plan(null)).toContain('approvePlan');
    const change = (key: string | null) => availableFloatChangeActions({ userId: 'me', realRole: 'Finance', custodianId: 'c', builtInRoleKey: key, change: { status: 'Proposed', proposed_by: 'c' } });
    expect(change('billing_officer')).toEqual([]);
    expect(change(null)).toContain('approveFloatChange');
  });
});
