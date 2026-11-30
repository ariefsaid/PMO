import { describe, expect, it } from 'vitest';
import { can } from './policy';
import { allowedActions } from '@/src/lib/procurement/mainAction';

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
    const paid = (mayPay: boolean) => allowedActions('Vendor Invoiced', 'Finance', false, false, t, true, false, true, false, undefined, mayPay)
      .some((action) => action.to === 'Paid');
    expect(paid(false)).toBe(false);
    expect(paid(true)).toBe(true);
  });
});
