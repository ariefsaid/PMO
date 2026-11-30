import type { TFunction } from 'i18next';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';

/**
 * #803 approval routing — the FE mirror of `public.spend_approval_route` (migrations 0243, 1016, ADR-0075).
 * UX ONLY (ADR-0016): `transition_procurement` is the authority. Pure — no I/O, no React.
 */
/** `admin`: a senior set is configured but nobody in it can act, so only an Admin decides (DD-APR-4). */
export type ApprovalRouteKind = 'project' | 'org' | 'admin' | 'flat';

export type ApprovalRouteReason =
  | 'within_budget'
  | 'no_project'
  | 'no_category'
  | 'no_active_budget'
  | 'currency_mismatch'
  | 'exceeds_line'
  | 'exceeds_project'
  | 'spending_unknown'
  | 'spending_not_visible'
  | 'budget_changed'
  | 'amount_invalid';

export interface ApprovalRouteApprover {
  id: string;
  fullName: string;
  /** Set when this approver is on the route as a stand-in: the person they stand in for (2910). */
  forName?: string | null;
}

/** "Ana", or for a stand-in "Budi for Ana", so the screen never names a stand-in as the approver in their own right. */
export function approverName(a: ApprovalRouteApprover, t: TFunction): string {
  return a.forName
    ? t('procurement:routeWhy.standInFor', { defaultValue: '{{name}} for {{forName}}', name: a.fullName, forName: a.forName })
    : a.fullName;
}

export interface ApprovalRoute {
  procurementId: string;
  route: ApprovalRouteKind;
  reason: ApprovalRouteReason;
  approvers: ApprovalRouteApprover[];
  requestAmount: number;
  lineBudget: number | null;
  lineUsed: number | null;
}

/**
 * May this viewer decide (approve/reject) as far as ROUTING is concerned? The OD-PROC-1 role matrix and
 * SoD-a are separate gates the caller still applies. No route (not Requested, or the read failed) adds
 * no restriction (FR-APR-035) — the server enforces either way.
 */
export function mayDecideRoutedApproval(
  route: Pick<ApprovalRoute, 'route' | 'approvers'> | null | undefined,
  userId: string | null | undefined,
  isAdmin: boolean,
): boolean {
  if (!route || route.route === 'flat') return true;
  if (isAdmin) return true;
  return Boolean(userId) && route.approvers.some((a) => a.id === userId);
}

/**
 * One line telling a viewer who is not routed this procurement who decides it, and why (FR-APR-031). */
export function approvalRouteNote(
  route: Pick<ApprovalRoute, 'route' | 'reason' | 'approvers'>,
  category: string | null,
  t: TFunction,
): string {
  if (route.route === 'admin') {
    return t(
      'procurementDetail.route.adminOnly',
      'Approval for this procurement needs an Admin: no one in the senior approver set can act on it.',
    );
  }
  const names = route.approvers
    .map((a) => approverName(a, t))
    .join(t('procurementDetail.route.nameJoiner', ' or '));
  const cat = category ? budgetCategoryLabel(category, t) : '';
  let why: string;
  if (route.route === 'org' && route.reason === 'within_budget') {
    why = t('procurementDetail.route.why.escalated', "the project's own approver cannot approve it.");
  } else if (route.reason === 'spending_not_visible') {
    // Below approval rank the server returns the people who could decide and no figure.
    why = t('procurement:routeWhy.spendingNotVisible', {
      defaultValue: "whether it fits the project's {{category}} budget is checked when it is decided.",
      category: cat,
    });
  } else if (route.reason === 'spending_unknown') {
    why = t('procurement:routeWhy.spendingUnknown', {
      defaultValue: "what is already spent on the project's {{category}} budget is not known yet.",
      category: cat,
    });
  } else if (route.reason === 'exceeds_project') {
    why = t(
      'procurement:routeWhy.exceedsProject',
      "it would take the project's budget over its limit, counting what is already spent.",
    );
  } else if (route.reason === 'within_budget') {
    why = t('procurementDetail.route.why.withinBudget', {
      defaultValue: "it is within the project's {{category}} budget.",
      category: cat,
    });
  } else if (route.reason === 'exceeds_line') {
    why = t('procurementDetail.route.why.exceedsLine', {
      defaultValue: "it would take the project's {{category}} budget over its limit, counting what is already spent.",
      category: cat,
    });
  } else if (route.reason === 'no_project') {
    why = t('procurementDetail.route.why.noProject', 'it is overhead spend, not charged to a project.');
  } else if (route.reason === 'no_category') {
    why = t(
      'procurementDetail.route.why.noCategory',
      'it has no budget category, so it cannot be checked against the project budget.',
    );
  } else if (route.reason === 'budget_changed') {
    why = t(
      'procurementDetail.route.why.budgetChanged',
      'the project budget it fits was activated after it was submitted, or by the person deciding it.',
    );
  } else if (route.reason === 'amount_invalid') {
    why = t(
      'procurementDetail.route.why.amountInvalid',
      'its amount includes a negative value, so it cannot be checked against the project budget.',
    );
  } else if (route.reason === 'no_active_budget') {
    why = t('procurementDetail.route.why.noActiveBudget', 'the project has no active budget.');
  } else {
    why = t(
      'procurementDetail.route.why.currencyMismatch',
      "its currency differs from the project budget's currency.",
    );
  }
  return t('procurementDetail.route.note', {
    defaultValue: 'Approval for this procurement is routed to {{names}}: {{why}}',
    names,
    why,
  });
}
