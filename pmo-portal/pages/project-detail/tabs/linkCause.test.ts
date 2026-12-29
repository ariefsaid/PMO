import { describe, expect, it } from 'vitest';
import { can, type Action, type Entity } from '@/src/auth/policy';
import type { Role } from '@/src/auth/policy';
import { asLinkAction, linkCause, linkReads, type LinkAction, type LinkFacts } from './linkCause';

const facts = (role: Role, status: string, over: Partial<LinkFacts> = {}): LinkFacts => ({
  row: { status, issue_eligibility: 'allowed' } as LinkFacts['row'],
  may: (action: Action, entity: Entity, ctx) => can(action, entity, { realRole: role, builtInRoleKey: null, ...ctx }),
  currentUserId: 'me', projectManagerId: 'me', hasLines: false, acceptance: null,
  hasConfirmedAcceptance: false, erpOff: false, hasClient: true, nothingLeft: false, ...over,
});
const draftBast = { status: 'Draft', prepared_by: 'someone' } as LinkFacts['acceptance'];
const eligibility = (value: string) => ({ row: { status: 'Draft', issue_eligibility: value } as LinkFacts['row'] });

describe('linkCause (#3845): right, then state, then setting', () => {
  it.each(['value', 'issue', 'allocate', 'delivery', 'close', 'cancel', 'editAcceptance', 'confirmAcceptance', 'claim', 'invoice'] as LinkAction[])(
    'an Engineer has no right to %s, whatever the state', (action) => {
      expect(linkCause(action, facts('Engineer', 'Cancelled', { acceptance: draftBast, erpOff: true }))).toEqual({ kind: 'right' });
    });

  it.each([
    ['edit', 'Issued', ['Draft']], ['value', 'Closed', ['Draft']], ['issue', 'Issued', ['Draft']],
    ['allocate', 'Closed', ['Draft', 'Issued']], ['cancel', 'Closed', ['Draft', 'Issued']],
    ['delivery', 'Draft', ['Issued']], ['close', 'Draft', ['Issued']], ['editAcceptance', 'Closed', ['Issued']],
    ['confirmAcceptance', 'Closed', ['Issued']], ['invoice', 'Draft', ['Issued', 'Closed']],
  ] as [LinkAction, string, string[]][])('%s on a %s order names the states it is for', (action, status, allowed) => {
    expect(linkCause(action, facts('Admin', status, { acceptance: draftBast, erpOff: true }))).toEqual({ kind: 'state', allowed });
  });

  it.each([
    ['issue', 'Draft', eligibility('missing_witness'), 'valueNotStamped'],
    ['issue', 'Draft', eligibility('self'), 'valueSetBySelf'],
    ['issue', 'Draft', eligibility('reviewer_required'), 'peerReview'],
    ['issue', 'Draft', eligibility('inactive_reviewer'), 'peerReview'],
    ['issue', 'Draft', eligibility('unavailable'), 'eligibilityUnknown'],
    ['delivery', 'Issued', {}, 'noAllocations'],
    ['close', 'Issued', { hasLines: true }, 'closesByBast'],
    ['editAcceptance', 'Issued', {}, 'bastNotDraft'],
    ['withdrawAcceptance', 'Issued', { acceptance: { status: 'Confirmed', prepared_by: 'me' } }, 'bastNotDraft'],
    ['claim', 'Issued', { hasClient: false }, 'noClient'],
    ['claim', 'Issued', {}, 'noAcceptance'],
    ['invoice', 'Issued', { hasClient: false }, 'noClient'],
    ['invoice', 'Issued', { nothingLeft: true }, 'alreadyInvoiced'],
  ] as [LinkAction, string, Partial<LinkFacts>, string][])('%s on a %s order gives its own reason (%o)', (action, status, over, reason) => {
    expect(linkCause(action, facts('Admin', status, over))).toEqual({ kind: 'because', reason });
  });

  it.each(['claim', 'invoice'] as LinkAction[])('%s names the switched-off ERP connection', (action) => {
    expect(linkCause(action, facts('Finance', 'Issued', { erpOff: true, hasClient: false }))).toEqual({ kind: 'setting' });
  });

  it("another person's draft BAST is not the reader's to withdraw", () => {
    expect(linkCause('withdrawAcceptance', facts('Project Manager', 'Issued', { acceptance: draftBast }))).toEqual({ kind: 'right' });
  });

  it('keeps the general sentence when no known cause applies', () => {
    expect(linkCause('invoice', facts('Finance', 'Issued'))).toEqual({ kind: 'unknown' });
  });

  it('knows its own actions and the reads each one waits for', () => {
    expect(asLinkAction('edit')).toBe('edit');
    expect(asLinkAction('po')).toBeNull();
    expect(asLinkAction(null)).toBeNull();
    expect(linkReads('edit')).toEqual([]);
    expect(linkReads('invoice')).not.toContain('claims');
    expect(linkReads('invoice', true)).toContain('claims');
  });
});
