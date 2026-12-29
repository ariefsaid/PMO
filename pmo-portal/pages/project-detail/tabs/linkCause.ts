import type { WorkOrderRow, WorkOrderStatus } from '@/src/lib/db/workOrders';
import type { WorkOrderAcceptanceWithLines } from '@/src/lib/db/workOrderAcceptances';
import type { usePermission } from '@/src/auth/usePermission';

/** The actions a link can open on the Contract tab (`?action=`), and the invoice link (`?invoice=1`). 'po' always opens. */
export type LinkAction = 'edit' | 'value' | 'issue' | 'allocate' | 'delivery' | 'close' | 'cancel'
  | 'editAcceptance' | 'withdrawAcceptance' | 'confirmAcceptance' | 'claim' | 'invoice';

/** The reads an action needs before anybody can say whether it opens. */
export type LinkRead = 'lines' | 'boq' | 'projectBilling' | 'acceptances' | 'claims' | 'billing';

export type LinkReason = 'valueNotStamped' | 'valueSetBySelf' | 'peerReview' | 'eligibilityUnknown' | 'noAllocations'
  | 'closesByBast' | 'bastNotDraft' | 'noClient' | 'noAcceptance' | 'alreadyInvoiced';

/** Why a link did not open its action. 'unknown' keeps the general sentence. */
export type LinkCause =
  | { kind: 'right' }
  | { kind: 'state'; allowed: readonly WorkOrderStatus[] }
  | { kind: 'setting' }
  | { kind: 'because'; reason: LinkReason }
  | { kind: 'unknown' };

export interface LinkFacts {
  row: Pick<WorkOrderRow, 'status' | 'issue_eligibility'>;
  may: ReturnType<typeof usePermission>;
  currentUserId: string | undefined;
  projectManagerId: string | null;
  hasLines: boolean;
  /** The acceptance the link names; null when it is not there any more. */
  acceptance: Pick<WorkOrderAcceptanceWithLines, 'status' | 'prepared_by'> | null;
  hasConfirmedAcceptance: boolean;
  /** The organisation invoices in its ERP and that connection is not active. */
  erpOff: boolean;
  hasClient: boolean;
  /** The order's value is known and nothing of it is left to invoice. */
  nothingLeft: boolean;
}

const ACCEPTANCE_READS: readonly LinkRead[] = ['acceptances'];
const READS: Partial<Record<LinkAction, readonly LinkRead[]>> = {
  allocate: ['lines', 'boq', 'projectBilling'],
  delivery: ['lines'],
  close: ['lines'],
  editAcceptance: ACCEPTANCE_READS,
  withdrawAcceptance: ACCEPTANCE_READS,
  confirmAcceptance: ACCEPTANCE_READS,
  claim: ['lines', 'boq', 'projectBilling', 'claims', 'acceptances'],
  invoice: ['lines', 'projectBilling', 'billing'],
};
const ACTIONS: ReadonlySet<string> = new Set<LinkAction>(['edit', 'value', 'issue', 'allocate', 'delivery', 'close', 'cancel',
  'editAcceptance', 'withdrawAcceptance', 'confirmAcceptance', 'claim', 'invoice']);

export const asLinkAction = (value: string | null): LinkAction | null => (value !== null && ACTIONS.has(value) ? value as LinkAction : null);
/** An invoice for an order with contract lines is a claim, so it also needs the reads of the claim form. */
export const linkReads = (action: LinkAction, hasLines = false): readonly LinkRead[] =>
  action === 'invoice' && hasLines ? ['lines', 'projectBilling', 'billing', 'boq', 'claims'] : READS[action] ?? [];

/** Does the role hold the right at all, in the state where the action is offered? */
export function linkRightHeld(action: LinkAction, { may, currentUserId, projectManagerId, acceptance, hasLines }: Pick<LinkFacts, 'may' | 'currentUserId' | 'projectManagerId' | 'acceptance' | 'hasLines'>): boolean {
  const record = { status: 'Draft', prepared_by: acceptance?.prepared_by };
  switch (action) {
    case 'edit': return may('edit', 'workOrder', { record });
    case 'value': return may('setValue', 'workOrder', { record });
    case 'issue': case 'close': case 'cancel': return may('transition', 'workOrder');
    case 'allocate': return may('create', 'workOrderLine', { record });
    case 'delivery': case 'editAcceptance':
      return may('create', 'workOrderAcceptance', { currentUserId, record: { status: 'Issued', project_manager_id: projectManagerId } });
    case 'confirmAcceptance': return may('confirm', 'workOrderAcceptance', { currentUserId, record });
    case 'withdrawAcceptance': return may('withdraw', 'workOrderAcceptance', { currentUserId, record });
    case 'claim': return may('create', 'progressClaim');
    case 'invoice': return may('create', hasLines ? 'progressClaim' : 'salesInvoice');
  }
}

const STATES: Partial<Record<LinkAction, readonly WorkOrderStatus[]>> = {
  edit: ['Draft'], value: ['Draft'], issue: ['Draft'],
  allocate: ['Draft', 'Issued'], cancel: ['Draft', 'Issued'],
  delivery: ['Issued'], close: ['Issued'], editAcceptance: ['Issued'], confirmAcceptance: ['Issued'],
  invoice: ['Issued', 'Closed'],
};

const because = (reason: LinkReason): LinkCause => ({ kind: 'because', reason });

function lastCause(action: LinkAction, f: LinkFacts): LinkCause {
  switch (action) {
    case 'issue':
      return because(f.row.issue_eligibility === 'missing_witness' ? 'valueNotStamped'
        : f.row.issue_eligibility === 'self' ? 'valueSetBySelf'
          : f.row.issue_eligibility === 'reviewer_required' || f.row.issue_eligibility === 'inactive_reviewer' ? 'peerReview'
            : 'eligibilityUnknown');
    case 'delivery': return f.hasLines ? { kind: 'unknown' } : because('noAllocations');
    case 'close': return f.hasLines ? because('closesByBast') : { kind: 'unknown' };
    case 'editAcceptance': case 'confirmAcceptance': case 'withdrawAcceptance':
      return f.acceptance?.status === 'Draft' ? { kind: 'unknown' } : because('bastNotDraft');
    case 'claim':
      return f.erpOff ? { kind: 'setting' } : !f.hasClient ? because('noClient') : !f.hasConfirmedAcceptance ? because('noAcceptance') : { kind: 'unknown' };
    case 'invoice':
      return f.erpOff ? { kind: 'setting' } : !f.hasClient ? because('noClient') : f.nothingLeft ? because('alreadyInvoiced') : { kind: 'unknown' };
    default: return { kind: 'unknown' };
  }
}

/** The cause of a link that did not open, in the order right, state, setting. It never decides whether the action opens. */
export function linkCause(action: LinkAction, facts: LinkFacts): LinkCause {
  // Whose BAST it was is unknown once it is gone, so the missing draft is the cause, not the role.
  if (action === 'withdrawAcceptance' && facts.acceptance?.status !== 'Draft') return because('bastNotDraft');
  if (!linkRightHeld(action, facts)) return { kind: 'right' };
  const allowed = STATES[action];
  if (allowed && !allowed.includes(facts.row.status as WorkOrderStatus)) return { kind: 'state', allowed };
  return lastCause(action, facts);
}
