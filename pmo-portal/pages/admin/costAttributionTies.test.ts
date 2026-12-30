import { describe, expect, it } from 'vitest';
import type { CostAttributionRule, RuleAccount } from '@/src/lib/repositories/costAttribution';
import { findRuleTies, mayTie } from './costAttributionTies';

const rule = (key: string, patch: Partial<CostAttributionRule> = {}): CostAttributionRule => ({
  id: key, rule_key: key, version: 1, is_current: true, name: `Rule ${key}`,
  match_account: null, match_account_group: `Group ${key}`, match_cost_center: null, match_party_type: null, match_party: null,
  effective_from: '2025-01-01', effective_to: null, specificity: 1, targets: [], created_by: null, created_at: '2025-01-01T00:00:00Z',
  ...patch,
});
const account = (erp_name: string, lft: number, rgt: number, is_group = false, company = 'C1'): RuleAccount => ({ id: `${company}-${erp_name}`, company, erp_name, is_group, lft, rgt });

const apart = [account('Group a', 1, 4, true), account('Salary', 2, 3), account('Group b', 5, 8, true), account('Fuel', 6, 7)];
const nested = [account('Group a', 1, 8, true), account('Salary', 2, 3), account('Group b', 4, 7, true), account('Fuel', 5, 6)];

describe('#1362 rules that match one account with an equal score', () => {
  it('finds two group rules once their groups nest, and names the account both match', () => {
    const rules = [rule('a'), rule('b')];
    expect(findRuleTies(rules, apart)).toEqual([]);
    expect(findRuleTies(rules, nested)).toEqual([{ rules, account: 'Fuel' }]);
  });

  it.each<[string, Partial<CostAttributionRule>, Partial<CostAttributionRule>]>([
    ['the scores differ', { specificity: 11, match_cost_center: 'CC1' }, {}],
    ['the cost centres differ', { match_cost_center: 'CC1' }, { match_cost_center: 'CC2' }],
    ['the parties differ', { match_party: 'P1' }, { match_party: 'P2' }],
    ['the party types differ', { match_party: 'P1', match_party_type: 'Supplier' }, { match_party: 'P1', match_party_type: 'Employee' }],
    ['the dates do not meet', { effective_to: '2025-06-30' }, { effective_from: '2025-07-01' }],
    ['one rule was voided', { effective_to: '2024-12-31' }, {}],
  ])('finds none when %s', (_why, a, b) => {
    expect(findRuleTies([rule('a', a), rule('b', b)], nested)).toEqual([]);
  });

  it('still finds a tie on a shared last day, and when only one rule states a party type', () => {
    expect(findRuleTies([rule('a', { effective_to: '2025-07-01' }), rule('b', { effective_from: '2025-07-01' })], nested)).toHaveLength(1);
    expect(findRuleTies([rule('a', { match_party: 'P1', match_party_type: 'Supplier' }), rule('b', { match_party: 'P1' })], nested)).toHaveLength(1);
  });

  it('finds none when the inner group holds no posting account, or sits in another company', () => {
    expect(findRuleTies([rule('a'), rule('b')], nested.filter((a) => a.erp_name !== 'Fuel'))).toEqual([]);
    expect(findRuleTies([rule('a'), rule('b')], [
      account('Group a', 1, 8, true, 'C1'), account('Salary', 2, 3, false, 'C1'), account('Group b', 4, 7, true, 'C2'), account('Fuel', 5, 6, false, 'C2'),
    ])).toEqual([]);
  });

  it('asks for the account tree only when two group rules could tie', () => {
    expect(mayTie([rule('a'), rule('b')])).toBe(true);
    expect(mayTie([rule('a')])).toBe(false);
    expect(mayTie([rule('a'), rule('b', { match_account: 'Fuel', match_account_group: null, specificity: 2 })])).toBe(false);
  });
});
