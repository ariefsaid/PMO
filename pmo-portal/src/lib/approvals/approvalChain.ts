import type { TFunction } from 'i18next';
import { approverName, type ApprovalRoute } from '@/src/lib/procurement/approvalRoute';
import { waitingRoleLabel } from '@/src/lib/approvals/waitingFor';
import type { MaterialRequestDetail, MaterialRequestStep } from '@/src/lib/repositories/materialRequests';
import type { SpendApproverRow } from '@/src/lib/db/spendApprovers';

/**
 * #2058: the steps the approval chain strip draws. A material request stores its chain; a purchase has one approval, so its
 * two steps are derived from the record. Display only: the database decides who may approve.
 */
export type ChainStepState = 'requested' | 'approved' | 'waiting' | 'later' | 'returned' | 'rejected';

export interface ChainStep {
  key: string;
  /** Who decided or will decide; the role, or the amount tier, when nobody is chosen. */
  title: string;
  /** The person behind the title, for the avatar. */
  person: string | null;
  sub: string | null;
  state: ChainStepState;
  /** When it was decided; for the waiting step, when its wait began. */
  at: string | null;
  note: string | null;
}

export interface ApprovalChain {
  steps: ChainStep[];
  /** Everyone approved. */
  finished: boolean;
  startedAt: string | null;
  /** Since when the whole request waits; null when it does not wait. */
  waitingSince: string | null;
}

interface MaterialRequestChainWords {
  name: (userId: string) => string;
  /** The step's job role, or its access level. */
  roleOf: (step: Pick<MaterialRequestStep, 'role' | 'jobRole'>) => string;
  /** The person chosen for a position on this project. */
  pinnedAt: (position: number) => string | null | undefined;
  t: TFunction;
}

export function materialRequestChain(
  request: Pick<MaterialRequestDetail, 'status' | 'round' | 'submittedAt' | 'steps'>,
  { name, roleOf, pinnedAt, t }: MaterialRequestChainWords,
): ApprovalChain | null {
  if (request.status === 'cancelled') return null;
  const round = request.steps.filter((step) => step.round === request.round).sort((a, b) => a.position - b.position);
  // A return or a rejection marks the steps after it as superseded. They stay on the strip as not started.
  const stoppedAt = round.findIndex((step) => step.status === 'returned' || step.status === 'rejected');
  const shown = stoppedAt >= 0 ? round : round.filter((step) => step.status !== 'superseded');
  if (shown.length === 0 || (request.status === 'draft' && stoppedAt < 0)) return null;
  let before = request.submittedAt;
  const steps = shown.map((step): ChainStep => {
    const state: ChainStepState = step.status === 'open' ? 'waiting' : step.status === 'waiting' || step.status === 'superseded' ? 'later' : step.status;
    const decided = state === 'approved' || state === 'returned' || state === 'rejected';
    const personId = decided ? step.decidedBy : pinnedAt(step.position);
    const person = personId ? name(personId) : null;
    const at = decided ? step.decidedAt : state === 'waiting' ? before : null;
    if (decided) before = step.decidedAt ?? before;
    return {
      key: `${step.round}:${step.position}`,
      title: person && decided && step.actedFor
        ? t('approvalInbox:chain.standIn', '{{name}} for {{forName}}', { name: person, forName: name(step.actedFor) })
        : person ?? roleOf(step),
      person,
      sub: step.label,
      state,
      at,
      note: decided ? step.reason : null,
    };
  });
  return {
    steps,
    finished: steps.every((step) => step.state === 'approved'),
    startedAt: request.submittedAt,
    waitingSince: steps.some((step) => step.state === 'waiting') ? request.submittedAt : null,
  };
}

export interface PurchaseChainRecord {
  status: string;
  created_at: string;
  requested_by_id?: string | null;
  requested_by?: { full_name: string | null } | null;
  approved_by?: { full_name: string | null } | null;
  approval_notes?: string | null;
  rejection_notes?: string | null;
  approvalRoute?: Pick<ApprovalRoute, 'route' | 'approvers'> | null;
  statusEvents?: ReadonlyArray<{ to_status: string | null; created_at: string; actor?: { full_name: string | null } | null }>;
}

/** The role that decides when the route names nobody. */
function routeRole(route: PurchaseChainRecord['approvalRoute'], t: TFunction): string {
  if (!route || route.route === 'flat') return waitingRoleLabel('roleFlat', t);
  if (route.route === 'admin') return waitingRoleLabel('roleAdmin', t);
  return waitingRoleLabel(route.route === 'project' ? 'roleProject' : 'roleOrg', t);
}

export function purchaseChain(
  purchase: PurchaseChainRecord,
  { t, tierLabel, viewerId }: { t: TFunction; /** The amount tier in words; absent when tiers are off. */ tierLabel?: string | null; viewerId?: string | null },
): ApprovalChain | null {
  if (purchase.status === 'Draft' || purchase.status === 'Cancelled') return null;
  const last = (to: string) => (purchase.statusEvents ?? []).reduce<NonNullable<PurchaseChainRecord['statusEvents']>[number] | undefined>(
    (found, event) => (event.to_status === to && (!found || event.created_at > found.created_at) ? event : found), undefined);
  const requestedAt = last('Requested')?.created_at ?? purchase.created_at;
  const requester = purchase.requested_by?.full_name ?? null;
  const first: ChainStep = {
    key: 'request',
    title: viewerId && purchase.requested_by_id === viewerId ? t('approvalInbox:row.you', 'You') : requester ?? t('approvalInbox:row.unknownRequester', 'Unknown requester'),
    person: requester, sub: null, state: 'requested', at: requestedAt, note: null,
  };
  const approval = t('approvalInbox:chain.approval', 'Approval');
  const decided = (state: ChainStepState, to: string, person: string | null, note: string | null): ChainStep => ({
    key: 'approval', title: person ?? approval, person, sub: person ? approval : null, state, at: last(to)?.created_at ?? null, note,
  });
  if (purchase.status === 'Rejected') {
    return { steps: [first, decided('returned', 'Rejected', last('Rejected')?.actor?.full_name ?? null, purchase.rejection_notes ?? null)], finished: false, startedAt: requestedAt, waitingSince: null };
  }
  if (purchase.status !== 'Requested') {
    const person = purchase.approved_by?.full_name ?? last('Approved')?.actor?.full_name ?? null;
    // A purchase brought in from before this log has no approval to show.
    if (!person && !last('Approved')) return null;
    return { steps: [first, decided('approved', 'Approved', person, purchase.approval_notes ?? null)], finished: true, startedAt: requestedAt, waitingSince: null };
  }
  const approvers = purchase.approvalRoute?.approvers ?? [];
  const canDecide = t('approvalInbox:chain.canDecide', { count: approvers.length, defaultValue_one: '{{count}} person can decide', defaultValue_other: '{{count}} people can decide' });
  const sole = !tierLabel && approvers.length === 1 ? approvers[0] : null;
  const waiting = tierLabel
    ? { title: tierLabel, person: null, sub: approvers.length > 0 ? canDecide : null }
    : sole
      ? { title: approverName(sole, t), person: sole.fullName, sub: approval }
      : approvers.length > 1
        ? { title: approval, person: null, sub: canDecide }
        : { title: routeRole(purchase.approvalRoute, t), person: null, sub: approval };
  return {
    steps: [first, { key: 'approval', ...waiting, state: 'waiting', at: requestedAt, note: null }],
    finished: false, startedAt: requestedAt, waitingSince: requestedAt,
  };
}

/** The amount tier that decides: from which amount, and the next tier's start. The database picked the approvers; this reads which tier they sit in. */
export function purchaseTier(
  route: Pick<ApprovalRoute, 'route' | 'approvers'> | null | undefined,
  projectId: string | null | undefined,
  approvers: readonly Pick<SpendApproverRow, 'projectId' | 'profileId' | 'minAmount'>[],
): { from: number; to: number | null } | null {
  if (route?.route !== 'org' && route?.route !== 'project') return null;
  const list = approvers.filter((row) => row.projectId === (route.route === 'project' ? projectId : null));
  const deciding = new Set(route.approvers.filter((approver) => !approver.forName).map((approver) => approver.id));
  const own = list.find((row) => deciding.has(row.profileId));
  if (!own) return null;
  const from = own.minAmount ?? 0;
  const above = list.map((row) => row.minAmount ?? 0).filter((amount) => amount > from);
  return { from, to: above.length > 0 ? Math.min(...above) : null };
}
