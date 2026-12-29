import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import { materialRequestChain, purchaseChain, purchaseTier } from './approvalChain';

/** The build-time English, with its values filled in: what a reader sees before the catalogue loads. */
const t = ((_key: string, options: string | Record<string, unknown>, values?: Record<string, unknown>) => {
  const all = typeof options === 'string' ? values ?? {} : options;
  const text = typeof options === 'string' ? options : String((options.count === 1 ? options.defaultValue_one : options.defaultValue_other) ?? options.defaultValue);
  return text.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => String(all[key]));
}) as unknown as TFunction;

const step = (position: number, status: string, extra: Record<string, unknown> = {}) => ({
  round: 1, position, label: `Check ${position}`, status, decidedBy: null, actedFor: null, decidedAt: null, reason: null, role: 'Finance', jobRole: null, ...extra,
}) as never;
const people: Record<string, string> = { rudi: 'Rudi Hartono', maya: 'Maya Lestari', dewi: 'Dewi Anggraini' };
const words = { name: (id: string) => people[id] ?? '—', roleOf: () => 'Finance', pinnedAt: () => null as string | null, t };
const request = (over: Record<string, unknown>) => ({ status: 'pending', round: 1, submittedAt: '2026-12-26T02:00:00Z', steps: [], ...over }) as never;

describe('materialRequestChain', () => {
  it('names who decided, dates the waiting step from the decision before it and leaves later steps grey', () => {
    const chain = materialRequestChain(request({ steps: [
      step(2, 'open'), step(3, 'waiting'),
      step(1, 'approved', { decidedBy: 'rudi', decidedAt: '2026-12-28T02:00:00Z', reason: 'Within the plan, go ahead.' }),
    ] }), { ...words, pinnedAt: (position: number) => (position === 2 ? 'maya' : null) });
    expect(chain?.finished).toBe(false);
    expect(chain?.waitingSince).toBe('2026-12-26T02:00:00Z');
    expect(chain?.steps).toEqual([
      expect.objectContaining({ title: 'Rudi Hartono', person: 'Rudi Hartono', sub: 'Check 1', state: 'approved', at: '2026-12-28T02:00:00Z', note: 'Within the plan, go ahead.' }),
      expect.objectContaining({ title: 'Maya Lestari', person: 'Maya Lestari', sub: 'Check 2', state: 'waiting', at: '2026-12-28T02:00:00Z' }),
      expect.objectContaining({ title: 'Finance', person: null, sub: 'Check 3', state: 'later', at: null }),
    ]);
  });

  it('dates the first waiting step from the day the request was sent', () => {
    expect(materialRequestChain(request({ steps: [step(1, 'open')] }), words)?.steps[0]).toMatchObject({ state: 'waiting', at: '2026-12-26T02:00:00Z' });
  });

  it('names a stand-in with the person they decided for', () => {
    const chain = materialRequestChain(request({ steps: [step(1, 'approved', { decidedBy: 'maya', actedFor: 'rudi', decidedAt: '2026-12-28T02:00:00Z' }), step(2, 'open')] }), words);
    expect(chain?.steps[0]).toMatchObject({ title: 'Maya Lestari for Rudi Hartono', person: 'Maya Lestari' });
  });

  it('puts the cross on the step that returned it and keeps the later steps, which the database marks as replaced', () => {
    const chain = materialRequestChain(request({ status: 'draft', steps: [
      step(1, 'approved', { decidedBy: 'rudi', decidedAt: '2026-12-28T02:00:00Z' }),
      step(2, 'returned', { decidedBy: 'maya', decidedAt: '2026-12-29T02:00:00Z', reason: 'Split the order.' }),
      step(3, 'superseded'),
    ] }), words);
    expect(chain?.steps.map((s) => s.state)).toEqual(['approved', 'returned', 'later']);
    expect(chain?.steps[1].note).toBe('Split the order.');
    expect(chain?.waitingSince).toBeNull();
  });

  it('reads only the current round', () => {
    const chain = materialRequestChain(request({ round: 2, steps: [step(1, 'returned', { decidedBy: 'maya' }), step(1, 'open', { round: 2 })] }), words);
    expect(chain?.steps.map((s) => s.state)).toEqual(['waiting']);
  });

  it('is finished when everyone approved', () => {
    const chain = materialRequestChain(request({ status: 'fulfilled', steps: [
      step(1, 'approved', { decidedBy: 'rudi', decidedAt: '2026-12-28T02:00:00Z' }), step(2, 'approved', { decidedBy: 'maya', decidedAt: '2026-12-29T02:00:00Z' }),
    ] }), words);
    expect(chain).toMatchObject({ finished: true, startedAt: '2026-12-26T02:00:00Z' });
  });

  it.each([['a request that was never sent', { status: 'draft', submittedAt: null }], ['a withdrawn request', { status: 'cancelled', steps: [step(1, 'superseded')] }]])('has no strip for %s', (_name, over) => {
    expect(materialRequestChain(request(over), words)).toBeNull();
  });
});

const purchase = (over: Record<string, unknown> = {}) => ({
  status: 'Requested', created_at: '2026-12-20T02:00:00Z', requested_by_id: 'agus', requested_by: { full_name: 'Agus Pratama' },
  approved_by: null, approval_notes: null, rejection_notes: null, currency: 'IDR',
  approvalRoute: { route: 'org', approvers: [{ id: 'rudi', fullName: 'Rudi Hartono' }, { id: 'maya', fullName: 'Maya Lestari' }, { id: 'dewi', fullName: 'Dewi Anggraini' }] },
  statusEvents: [{ to_status: 'Requested', created_at: '2026-12-24T02:00:00Z', actor: { full_name: 'Agus Pratama' } }], ...over,
}) as never;

describe('purchaseChain', () => {
  it('names the tier and how many people can decide, never the people', () => {
    const chain = purchaseChain(purchase(), { t, tierLabel: 'Approval, up to IDR 100M' });
    expect(chain?.steps).toEqual([
      expect.objectContaining({ title: 'Agus Pratama', person: 'Agus Pratama', state: 'requested', at: '2026-12-24T02:00:00Z' }),
      expect.objectContaining({ title: 'Approval, up to IDR 100M', person: null, sub: '3 people can decide', state: 'waiting', at: '2026-12-24T02:00:00Z' }),
    ]);
    expect(JSON.stringify(chain)).not.toContain('Maya');
  });

  it('names the one approver when no tiers are used', () => {
    const chain = purchaseChain(purchase({ approvalRoute: { route: 'project', approvers: [{ id: 'maya', fullName: 'Maya Lestari' }] } }), { t });
    expect(chain?.steps[1]).toMatchObject({ title: 'Maya Lestari', person: 'Maya Lestari', sub: 'Approval' });
  });

  it('names the role when nobody is on the route', () => {
    expect(purchaseChain(purchase({ approvalRoute: { route: 'admin', approvers: [] } }), { t })?.steps[1]).toMatchObject({ title: 'Admin', person: null, sub: 'Approval' });
    expect(purchaseChain(purchase({ approvalRoute: undefined }), { t })?.steps[1]).toMatchObject({ title: 'project manager or Finance', person: null });
  });

  it('reads You for the reader’s own request', () => {
    expect(purchaseChain(purchase(), { t, viewerId: 'agus' })?.steps[0].title).toBe('You');
  });

  it('shows the reason and the person who returned it', () => {
    const chain = purchaseChain(purchase({ status: 'Rejected', approvalRoute: undefined, rejection_notes: 'One is out of budget.', statusEvents: [
      { to_status: 'Rejected', created_at: '2026-12-26T02:00:00Z', actor: { full_name: 'Maya Lestari' } }, { to_status: 'Requested', created_at: '2026-12-24T02:00:00Z', actor: null },
    ] }), { t });
    expect(chain?.steps[1]).toMatchObject({ title: 'Maya Lestari', state: 'returned', at: '2026-12-26T02:00:00Z', note: 'One is out of budget.' });
  });

  it('is finished from Approved on, with the approval note, and counts only the approver', () => {
    const chain = purchaseChain(purchase({ status: 'Ordered', approval_notes: 'Go ahead.', approved_by: { full_name: 'Maya Lestari' }, statusEvents: [
      { to_status: 'Requested', created_at: '2026-12-24T02:00:00Z', actor: null }, { to_status: 'Approved', created_at: '2026-12-27T02:00:00Z', actor: { full_name: 'Maya Lestari' } },
    ] }), { t });
    expect(chain).toMatchObject({ finished: true, startedAt: '2026-12-24T02:00:00Z' });
    expect(chain?.steps[1]).toMatchObject({ title: 'Maya Lestari', state: 'approved', at: '2026-12-27T02:00:00Z', note: 'Go ahead.' });
  });

  it.each(['Draft', 'Cancelled'])('has no strip for %s', (status) => { expect(purchaseChain(purchase({ status }), { t })).toBeNull(); });
});

describe('purchaseTier', () => {
  const approvers = [
    { projectId: null, profileId: 'rudi', minAmount: 0 }, { projectId: null, profileId: 'maya' }, { projectId: null, profileId: 'dewi', minAmount: 100_000_000 }, { projectId: 'p1', profileId: 'rudi', minAmount: 5 },
  ] as never;
  it('ends the tier at the next one in the same list', () => {
    expect(purchaseTier({ route: 'org', approvers: [{ id: 'rudi', fullName: '' }] }, null, approvers)).toEqual({ from: 0, to: 100_000_000 });
    expect(purchaseTier({ route: 'org', approvers: [{ id: 'dewi', fullName: '' }] }, null, approvers)).toEqual({ from: 100_000_000, to: null });
    expect(purchaseTier({ route: 'project', approvers: [{ id: 'rudi', fullName: '' }] }, 'p1', approvers)).toEqual({ from: 5, to: null });
  });
  it('finds no tier for a stand-in or an unknown route', () => {
    expect(purchaseTier({ route: 'org', approvers: [{ id: 'budi', fullName: '', forName: 'Rudi' }] }, null, approvers)).toBeNull();
    expect(purchaseTier(undefined, null, approvers)).toBeNull();
  });
});
