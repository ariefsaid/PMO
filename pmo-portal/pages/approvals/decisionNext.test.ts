import { expect, it } from 'vitest';
import { nextDecisionItem } from './decisionNext';
import { pendingProcurementApprovals } from '@/src/lib/selectors/approvals';
import { claimsAwaitingViewer } from '@/src/lib/expenses/expenseRules';

it('selects the next item across page boundaries and wraps at the end', () => {
  const keys = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  expect(nextDecisionItem(keys, 'e', 5)).toEqual({ key: 'f', page: 1 });
  expect(nextDecisionItem(keys, 'f', 5)).toEqual({ key: 'g', page: 2 });
  expect(nextDecisionItem(keys, 'g', 5)).toEqual({ key: 'a', page: 1 });
  expect(nextDecisionItem(['a'], 'a', 5)).toBeNull();
});

it('keeps own purchases and expenses out of the eligible queues', () => {
  expect(pendingProcurementApprovals([{ id: 'p', status: 'Requested', requested_by_id: 'me' } as never], 'me')).toEqual([]);
  expect(claimsAwaitingViewer([{ claim: { status: 'Submitted', claimant_id: 'me' }, route: null } as never], 'me', 'Project Manager')).toEqual([]);
});
