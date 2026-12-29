import { describe, expect, it } from 'vitest';
import type { ApprovalsInboxRaw } from '@/src/lib/db/approvalsInbox';
import {
  acceptancesOf, decisionStandingOf, draftInvoicesOf, expenseClaimsAwaitingOf, imprestAwaitingOf, medicalCanEnterOf,
  reopenableOf, requestedProcurementsOf, timesheetsAwaitingOf, waitingDecisionsOf, waitingStepsOf,
} from './inboxMappers';

const inbox = (parts: Partial<ApprovalsInboxRaw>): ApprovalsInboxRaw => ({ failed: [], ...parts });

describe('approvals inbox mappers: each kind comes out as its own list read returned it', () => {
  it('AC-N7-001 purchases keep the inbox order and carry their route; an unrouted one stays unrouted', () => {
    const rows = requestedProcurementsOf(inbox({
      procurements: [{ id: 'p1', status: 'Requested' }, { id: 'p2', status: 'Requested' }],
      procurementRoutes: [{ procurement_id: 'p1', route: 'project', reason: 'over_budget', approvers: [{ id: 'u1', full_name: 'Ayu' }], request_amount: '500', line_budget: '1000', line_used: null }],
    }));
    expect(rows.map((r) => r.id)).toEqual(['p1', 'p2']);
    expect(rows[0].approvalRoute).toEqual({
      procurementId: 'p1', route: 'project', reason: 'over_budget', approvers: [{ id: 'u1', fullName: 'Ayu', forName: null }], requestAmount: 500, lineBudget: 1000, lineUsed: null,
    });
    expect(rows[1].approvalRoute).toBeUndefined();
  });

  it('AC-N7-002 expense claims come with their route (or none) and the decision fields filled in', () => {
    const [entry, bare] = expenseClaimsAwaitingOf(inbox({
      expenses: [{ id: 'c1', title: 'Fuel' }, { id: 'c2', title: 'Tools', rejection_notes: 'no receipt' }],
      expenseRoutes: [{ claim_id: 'c1', route: 'flat', reason: 'no_project', approvers: null, request_amount: 40, line_budget: null, line_used: null, is_exception: null }],
    }));
    expect(entry.route).toMatchObject({ claimId: 'c1', route: 'flat', approvers: [], requestAmount: 40, isException: false });
    expect(entry.claim).toMatchObject({ id: 'c1', rejection_notes: null, rejected_by: null, rejected_at: null });
    expect(bare.route).toBeNull();
    expect(bare.claim.rejection_notes).toBe('no receipt');
  });

  it('REQ-21 a full inbox list of 200 claims is not trusted as the whole list: the mapper refuses it so the list reads for itself', () => {
    const claims = (n: number) => Array.from({ length: n }, (_, k) => ({ id: `c${k}`, title: `Claim ${k}` }));
    expect(expenseClaimsAwaitingOf(inbox({ expenses: claims(199) }))).toHaveLength(199);
    expect(() => expenseClaimsAwaitingOf(inbox({ expenses: claims(200) }))).toThrow(/cut at 200/);
  });

  it('AC-N7-003 the manager queue lists newest week first and only sheets the viewer may decide, hours as numbers', () => {
    const sheet = (id: string, week: string, manager: string | null, user = 'owner') => ({
      id, week_start_date: week, user_id: user, owner: { full_name: 'X', manager_id: manager }, entries: [{ id: `${id}e`, hours: '7.5' }],
    });
    const raw = inbox({ timesheets: [sheet('a', '2026-11-09', 'me'), sheet('b', '2026-11-23', 'me'), sheet('c', '2026-11-16', 'someone-else'), sheet('d', '2026-11-30', 'me', 'me')] });
    const list = timesheetsAwaitingOf(raw, 'me', 'Project Manager');
    expect(list.map((s) => s.id)).toEqual(['b', 'a']);
    expect(list[0].entries[0].hours).toBe(7.5);
    expect(timesheetsAwaitingOf(raw, 'me', 'Admin').map((s) => s.id)).toEqual(['b', 'c', 'a']);
  });

  it('AC-N7-004 the correction surface carries the in-flight push state under its own name', () => {
    const [sheet] = reopenableOf(inbox({
      reopenable: [{ id: 'r1', week_start_date: '2026-11-16', user_id: 'owner', owner: { full_name: 'X', manager_id: 'me' }, entries: [{ id: 'e', hours: '8' }], mirror: null, push_command_state: 'pending' },
        { id: 'r2', week_start_date: '2026-11-09', user_id: 'owner', owner: { full_name: 'Y', manager_id: 'other' }, entries: [], mirror: null, push_command_state: null }],
    }), 'me', 'Project Manager');
    expect(sheet).toMatchObject({ id: 'r1', pushCommandState: 'pending', entries: [{ hours: 8 }] });
    expect('push_command_state' in sheet).toBe(false);
  });

  it('AC-N7-005 the database-listed kinds, steps, acceptances and flags map as their own reads did', () => {
    expect(waitingDecisionsOf(inbox({ decisions: [{ kind: 'daily_report', record_id: 'd1', project_id: null, title: 'T', created_at: '2026-11-01T00:00:00Z' }] })))
      .toEqual([{ kind: 'daily_report', recordId: 'd1', projectId: null, title: 'T', createdAt: '2026-11-01T00:00:00Z' }]);
    expect(waitingStepsOf(inbox({ material: [
      { request_id: 'm2', step_position: 1, role: 'Finance', label: 'B', acting_for: null, submitted_at: '2026-11-02T00:00:00Z' },
      { request_id: 'm1', step_position: 2, role: 'Engineer', job_role: 'buyer', label: 'A', acting_for: null, submitted_at: '2026-11-01T00:00:00Z' },
    ] })).map((s) => s.requestId)).toEqual(['m1', 'm2']);
    expect(acceptancesOf(inbox({ acceptances: [{ id: 'b', prepared_at: '2026-11-02' }, { id: 'a', prepared_at: '2026-11-01' }] })).map((r) => r.id)).toEqual(['a', 'b']);
    expect(decisionStandingOf(inbox({ standing: true }))).toBe(true);
    expect(decisionStandingOf(inbox({}))).toBe(false);
    expect(medicalCanEnterOf(inbox({ medicalCanEnter: true }))).toBe(true);
  });

  it('a site-cash list of 200 rows may be cut, so it is refused and the page reads it in full; 199 rows are used', () => {
    const rows = (n: number) => Array.from({ length: n }, (_, k) => ({ id: `r${k}` }));
    expect(() => imprestAwaitingOf(inbox({ imprestPlans: rows(200), imprestReplenishments: [] }))).toThrow(/cut at 200/);
    expect(() => imprestAwaitingOf(inbox({ imprestPlans: [], imprestReplenishments: rows(200) }))).toThrow(/cut at 200/);
    expect(imprestAwaitingOf(inbox({ imprestPlans: rows(199), imprestReplenishments: [] })).plans).toHaveLength(199);
  });
  it('AC-N7-006 site cash arrives as plans and replenishments; invoices narrow to PMO-native drafts in native mode', () => {
    expect(imprestAwaitingOf(inbox({ imprestPlans: [{ id: 'p' }], imprestReplenishments: [{ id: 'r' }] }))).toEqual({ plans: [{ id: 'p' }], replenishments: [{ id: 'r' }] });
    const raw = inbox({ invoices: [{ id: 'n', pmo_native: true, sales_invoice_authors: [{ user_id: 'u' }] }, { id: 'e', pmo_native: false }] });
    expect(draftInvoicesOf(raw, true).map((r) => r.id)).toEqual(['n']);
    expect(draftInvoicesOf(raw, false).map((r) => r.id)).toEqual(['n', 'e']);
    expect(draftInvoicesOf(raw, true)[0].author_user_ids).toEqual(['u']);
  });

  it('AC-N7-007 a kind that failed fails alone; a kind the role never read is empty', () => {
    const raw = inbox({ failed: ['expenses'], timesheets: [] });
    expect(() => expenseClaimsAwaitingOf(raw)).toThrow(/expenses unavailable/);
    expect(timesheetsAwaitingOf(raw, 'me', 'Admin')).toEqual([]);
    expect(requestedProcurementsOf(raw)).toEqual([]);
    expect(() => requestedProcurementsOf(inbox({ failed: ['procurements'] }))).toThrow(/procurements unavailable/);
  });
});
