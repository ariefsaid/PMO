// THEME-BACK-40 (#1643): the expense posting pass's live wiring, imported from its own module.
import { classifyExpenseFailure, expenseOutboxHoldReason, reconcileOrgExpensePostingsLive } from './expensePostingBackstopLive.ts';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

Deno.test('ADR-0081 an ineligible outbox row is held with the reason that says what a person must check', () => {
  assert(expenseOutboxHoldReason('confirmed') === 'expense-posting-mirror-diverged', 'confirmed');
  assert(expenseOutboxHoldReason('held') === 'command-held', 'held');
  assert(expenseOutboxHoldReason('failed') === 'expense-posting-attempts-exhausted', 'failed');
});

Deno.test('a posting refused for the org\'s missing ERP company is held at once (no retry fixes a setting); an ordinary failure is failed', () => {
  assert(JSON.stringify(classifyExpenseFailure(Object.assign(new Error('x'), { code: 'erp-company-unset' }))) === JSON.stringify({ state: 'held', reason: 'erp-company-unset' }), 'company unset');
  assert(classifyExpenseFailure(Object.assign(new Error('x'), { code: 'command-held' })).state === 'held', 'held');
  assert(classifyExpenseFailure(Object.assign(new Error('x'), { code: 'commit-rejected' })).state === 'failed', 'rejected');
  assert(classifyExpenseFailure(new Error('boom')).reason === 'boom', 'a code-less error keeps its message');
});

Deno.test('BLOCK 9 an org that never employed expenses has nothing to post and reads nothing', async () => {
  const client = { from: () => { throw new Error('no read expected'); }, rpc: () => { throw new Error('no read expected'); } } as never;
  const org = { orgId: 'o', siteUrl: 'https://erp.example.com', secretRef: 's', company: 'C', config: {}, ownedDomains: ['budget'], versionMajor: 15 };
  const result = await reconcileOrgExpensePostingsLive(client, org);
  assert(result.driven === 0 && result.error === undefined, JSON.stringify(result));
});
