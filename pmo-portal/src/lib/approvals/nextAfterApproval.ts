import type { MaterialRequestStep } from '@/src/lib/db/materialRequests';
import type { WaitingKind } from './waitingKinds';

/** What follows the approval: the item goes to a named role, or nobody has to act on it. Null = the queue does not know. */
export type NextAfterApproval = { state: 'goesTo'; name: string } | { state: 'last' } | null;

/** The role names the rule needs, already in the reader's words. */
export interface NextApprovalNames {
  /** The roles that may order a purchase. Empty = no ordering role applies. Undefined = loading or failed. */
  orderRoles: readonly string[] | undefined;
  stepRole: (step: Pick<MaterialRequestStep, 'role' | 'jobRole'>) => string;
}

type RoleStep = Pick<MaterialRequestStep, 'round' | 'position' | 'role' | 'jobRole' | 'status'>;

/** The part of a queue row that names its next recipient. */
export type NextApprovalItem =
  | { kind: 'expense'; row: { claim?: { imprest_float_id?: string | null } } }
  | { kind: 'material'; header?: { round: number; steps?: readonly RoleStep[] } }
  | { kind: 'imprest'; subtype: 'plan' | 'replenishment'; row: { status: string } }
  | { kind: Exclude<WaitingKind, 'expense' | 'material' | 'imprest'> };

type Translate = (key: string, fallback: string) => string;

const goesTo = (name: string): NextAfterApproval => ({ state: 'goesTo', name });

/** Who receives a waiting item once it is approved (#3568). It words what the queue already holds; the database moves the item. */
export function nextAfterApproval(item: NextApprovalItem, names: NextApprovalNames, t: Translate): NextAfterApproval {
  switch (item.kind) {
    case 'procurement':
      if (!names.orderRoles) return null;
      return goesTo(names.orderRoles.length > 0
        ? names.orderRoles.join(t('waitingList:waitingFor.or', ' or '))
        : t('waitingList:waitingFor.roleFlat', 'project manager or Finance'));
    case 'expense':
      // The same rule as the claim's own page after approval.
      return goesTo(item.row.claim?.imprest_float_id
        ? t('expenseClaims:holder.floatCustodian', 'the custodian of the site float')
        : t('waitingList:waitingFor.roleFinanceAdmin', 'Finance or Admin'));
    case 'material': {
      const steps = item.header?.steps?.filter((step) => step.round === item.header?.round) ?? [];
      if (steps.length === 0) return null;
      const [next] = steps.filter((step) => step.status === 'waiting').sort((a, b) => a.position - b.position);
      return goesTo(next ? names.stepRole(next) : t('materialRequests:holder.stockKeeper', 'the stock keeper'));
    }
    case 'imprest':
      return item.subtype === 'replenishment' && item.row.status === 'Requested'
        ? goesTo(t('waitingList:waitingFor.roleFinanceAdmin', 'Finance or Admin'))
        : { state: 'last' };
    case 'timesheets':
    case 'leave':
    case 'invoice':
      return { state: 'last' };
    default:
      return null;
  }
}
