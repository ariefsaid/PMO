import type { CostAttributionRule, RuleAccount } from '@/src/lib/repositories/costAttribution';

/** Two rules that both match `account` with an equal score: only one of them can take a line on it. */
export interface RuleTie {
  rules: [CostAttributionRule, CostAttributionRule];
  account: string;
}

type Rule = CostAttributionRule;
const voided = (r: Rule) => !!r.effective_to && r.effective_to < r.effective_from;
const startsBeforeEnd = (a: Rule, b: Rule) => !b.effective_to || a.effective_from <= b.effective_to;
/** A narrowing field that one rule leaves open overlaps whatever the other rule states. */
const overlaps = (a: string | null, b: string | null) => a === null || b === null || a === b;

/** Everything the save-time check compares except the accounts (`cost_attribution_assert_no_conflict`, migration 0471). */
const couldTie = (a: Rule, b: Rule) =>
  a.specificity === b.specificity && !voided(a) && !voided(b) && startsBeforeEnd(a, b) && startsBeforeEnd(b, a)
  && overlaps(a.match_cost_center, b.match_cost_center) && overlaps(a.match_party, b.match_party)
  && (a.match_party === null || b.match_party === null || overlaps(a.match_party_type, b.match_party_type));

const pairs = (rules: Rule[]) => rules.flatMap((a, i) => rules.slice(i + 1).filter((b) => couldTie(a, b)).map((b): RuleTie['rules'] => [a, b]));

/** The account tree is needed only when two group rules pass every other test. */
export const mayTie = (rules: Rule[]) => pairs(rules).some(([a, b]) => !!a.match_account_group && !!b.match_account_group);

/** The posting accounts a rule matches in the tree as it is now, the way `cost_attribution_engine` expands a group. */
function accountsOf(rule: Rule, tree: RuleAccount[]): Set<string> {
  if (rule.match_account) return new Set([rule.match_account]);
  const groups = tree.filter((g) => g.is_group && g.erp_name === rule.match_account_group);
  return new Set(tree
    .filter((a) => !a.is_group && groups.some((g) => a.company === g.company && a.lft > g.lft && a.rgt < g.rgt))
    .map((a) => a.erp_name));
}

export function findRuleTies(rules: Rule[], tree: RuleAccount[]): RuleTie[] {
  return pairs(rules).flatMap(([a, b]) => {
    const other = accountsOf(b, tree);
    const account = [...accountsOf(a, tree)].filter((name) => other.has(name)).sort()[0];
    return account ? [{ rules: [a, b], account }] : [];
  });
}

/** The rules that could tie, for saying so when the tree could not be read. */
export const possibleTieKeys = (rules: Rule[]) => new Set(pairs(rules).flat().map((r) => r.rule_key));
