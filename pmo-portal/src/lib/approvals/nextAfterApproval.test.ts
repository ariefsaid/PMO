import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextAfterApproval, type NextApprovalItem, type NextApprovalNames } from './nextAfterApproval';

const t = (_key: string, fallback: string) => fallback;
const names: NextApprovalNames = {
  orderRoles: ['Buyer'],
  stepRole: (step) => step.jobRole ?? step.role,
};
const next = (item: NextApprovalItem, over: Partial<NextApprovalNames> = {}) => nextAfterApproval(item, { ...names, ...over }, t);
const step = (position: number, status: string, round = 2, jobRole: string | null = null) => ({ round, position, role: 'Finance' as const, jobRole, label: `Step ${position}`, status: status as never });
const material = (steps?: ReturnType<typeof step>[]): NextApprovalItem => ({ kind: 'material', header: { round: 2, steps } });

describe('#3568 who receives an item after its approval', () => {
  it('names the ordering roles for a purchase, joined with "or"', () => {
    expect(next({ kind: 'procurement' })).toEqual({ state: 'goesTo', name: 'Buyer' });
    expect(next({ kind: 'procurement' }, { orderRoles: ['Buyer', 'Procurement Manager'] })).toEqual({ state: 'goesTo', name: 'Buyer or Procurement Manager' });
  });

  it('names the levels that can always order when no ordering role applies', () => {
    expect(next({ kind: 'procurement' }, { orderRoles: [] })).toEqual({ state: 'goesTo', name: 'project manager or Finance' });
  });

  it('says nothing for a purchase while the ordering roles are not known', () => {
    expect(next({ kind: 'procurement' }, { orderRoles: undefined })).toBeNull();
  });

  it('names who pays an expense claim, and the custodian for a claim on a site float', () => {
    expect(next({ kind: 'expense', row: { claim: { imprest_float_id: null } } })).toEqual({ state: 'goesTo', name: 'Finance or Admin' });
    expect(next({ kind: 'expense', row: { claim: { imprest_float_id: 'f1' } } })).toEqual({ state: 'goesTo', name: 'the custodian of the site float' });
  });

  it('names the role of the next waiting step of the current round of a material request', () => {
    expect(next(material([step(3, 'waiting', 2, 'finance_manager'), step(1, 'open'), step(2, 'waiting', 2, 'project_control_manager'), step(2, 'waiting', 1, 'old_round')])))
      .toEqual({ state: 'goesTo', name: 'project_control_manager' });
    expect(next(material([step(1, 'open'), step(2, 'waiting')]))).toEqual({ state: 'goesTo', name: 'Finance' });
  });

  it('names the stock keeper after the last material step, and nothing while the steps are not known', () => {
    expect(next(material([step(1, 'approved'), step(2, 'open'), step(3, 'superseded', 1)]))).toEqual({ state: 'goesTo', name: 'the stock keeper' });
    expect(next(material([]))).toBeNull();
    expect(next(material(undefined))).toBeNull();
    expect(next({ kind: 'material' })).toBeNull();
  });

  it('names who pays a requested site cash top-up; an approved top-up and a plan have their last approval', () => {
    expect(next({ kind: 'imprest', subtype: 'replenishment', row: { status: 'Requested' } })).toEqual({ state: 'goesTo', name: 'Finance or Admin' });
    expect(next({ kind: 'imprest', subtype: 'replenishment', row: { status: 'Approved' } })).toEqual({ state: 'last' });
    expect(next({ kind: 'imprest', subtype: 'plan', row: { status: 'Submitted' } })).toEqual({ state: 'last' });
  });

  it.each(['timesheets', 'leave', 'invoice'] as const)('says %s has its last approval', (kind) => {
    expect(next({ kind })).toEqual({ state: 'last' });
  });

  it.each(['work_order_acceptance', 'daily_report', 'delivery_record', 'certificate'] as const)('says nothing for %s, whose queue row does not carry it', (kind) => {
    expect(next({ kind })).toBeNull();
  });

  it.each(['en', 'id'])('uses the same "Goes to" words as the purchase page (%s)', (lng) => {
    const read = (ns: string) => JSON.parse(readFileSync(`public/locales/${lng}/${ns}.json`, 'utf8'));
    expect(read('approvalInbox').row.goesTo).toBe(read('procurementRecord').approval.goesTo);
  });
});
