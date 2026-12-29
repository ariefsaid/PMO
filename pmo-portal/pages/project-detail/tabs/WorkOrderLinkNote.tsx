import React, { useContext } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ListState } from '@/src/components/blocks/ListState';
import { ReasonLine } from '@/src/components/blocks/ReasonLine';
import type { WorkOrderRow } from '@/src/lib/db/workOrders';
import { formatList } from '@/src/lib/format';
import { statusLabel } from '@/src/lib/status/statusMap';
import { ContractNoteHostContext } from '../contractNoteHost';
import type { LinkAction, LinkCause, LinkReason } from './linkCause';

export type LinkNote =
  | { kind: 'notFound' }
  | { kind: 'cause'; action: LinkAction | null; cause: LinkCause; row: Pick<WorkOrderRow, 'wo_number' | 'title' | 'status'> };

function useLinkNoteText() {
  const { t } = useTranslation(['project', 'workOrders', 'status']);
  const actionLabel = (action: LinkAction): string => ({
    edit: () => t('workOrders:projectBoard.actions.edit', 'Edit work order'),
    value: () => t('workOrders:projectBoard.actions.setValue', 'Set value'),
    issue: () => t('workOrders:projectBoard.actions.issueOrder', 'Issue work order'),
    allocate: () => t('workOrders:projectBoard.actions.allocateLines', 'Allocate contract lines'),
    delivery: () => t('workOrders:projectBoard.actions.recordDelivery', 'Record delivery'),
    close: () => t('workOrders:projectBoard.actions.closeOrder', 'Close order'),
    cancel: () => t('workOrders:projectBoard.actions.cancelOrder', 'Cancel order'),
    editAcceptance: () => t('workOrders:projectBoard.actions.editBast', 'Edit draft BAST'),
    withdrawAcceptance: () => t('workOrders:projectBoard.actions.withdrawBast', 'Withdraw draft BAST'),
    confirmAcceptance: () => t('workOrders:projectBoard.actions.confirmBast', 'Confirm draft BAST'),
    claim: () => t('workOrders:projectBoard.actions.startClaim', 'Start a claim from this BAST'),
    invoice: () => t('workOrders:projectBoard.actions.raiseInvoice', 'Raise invoice'),
  })[action]();
  const reasonText = (reason: LinkReason): string => ({
    valueNotStamped: () => t('projectDetail.workOrders.issueGate.unstampedBody', 'The value must be set by an authorized reviewer before this order can be issued.'),
    valueSetBySelf: () => t('projectDetail.workOrders.issueGate.body', 'You set its value. Ask another authorized reviewer to review and issue it.'),
    peerReview: () => t('projectDetail.workOrders.issueGate.peerBody', 'The value must be set by your supervisor or a more senior active reviewer before it can be issued.'),
    eligibilityUnknown: () => t('project:workOrderEligibility.unavailable', 'Issue eligibility could not be checked. Refresh this page and try again.'),
    noAllocations: () => t('projectDetail.cascade.reasonNoAllocations', 'No contract lines are allocated.'),
    closesByBast: () => t('projectDetail.workOrders.link.closesByBast', 'Confirming the final BAST closes this work order.'),
    bastNotDraft: () => t('projectDetail.workOrders.link.bastNotDraft', 'This BAST is no longer a draft.'),
    noClient: () => t('projectDetail.billing.claims.errors.noClient', 'This project has no client to invoice. Set the client on the project first.'),
    noAcceptance: () => t('projectDetail.cascade.reasonNoAcceptance', 'No accepted quantities.'),
    alreadyInvoiced: () => t('projectDetail.cascade.reasonMoneyOrdersClaimed', 'Customer order value is already invoiced.'),
  })[reason]();
  return (note: LinkNote): string => {
    if (note.kind === 'notFound') return t('projectDetail.workOrders.link.notFound', 'This work order is not in this project, or your role does not see it.');
    const { cause, row } = note;
    if (note.action === null) return t('projectDetail.workOrders.actionUnavailable', 'This work order action is unavailable here.');
    const action = actionLabel(note.action);
    switch (cause.kind) {
      case 'right': return t('projectDetail.workOrders.link.right', '“{{action}}” did not open. Your role may not do it. Ask the project manager or an Admin.', { action });
      case 'state': return t('projectDetail.workOrders.link.state', '“{{action}}” did not open. Work order {{number}} is {{status}}. “{{action}}” is for {{allowed}}.', {
        action, number: row.wo_number ?? row.title, status: statusLabel('workOrder', row.status, t),
        allowed: formatList(cause.allowed.map((status) => statusLabel('workOrder', status, t))),
      });
      case 'setting': return t('projectDetail.workOrders.link.setting', '“{{action}}” did not open. {{setting}} is not switched on. An Admin sets it.', {
        action, setting: t('projectDetail.workOrders.link.erpConnection', 'The ERP connection'),
      });
      case 'because': return t('projectDetail.workOrders.link.because', '“{{action}}” did not open. {{reason}}', { action, reason: reasonText(cause.reason) });
      default: return note.action === 'invoice'
        ? t('projectDetail.workOrders.cannotInvoiceHere', "This work order can't be invoiced from here right now.")
        : t('projectDetail.workOrders.actionUnavailable', 'This work order action is unavailable here.');
    }
  };
}

/** The first line of the Contract tab after a link that did not open: its cause, or the error card with Retry when a read it needs failed. */
export const WorkOrderLinkNote: React.FC<{ note: LinkNote | null; onClose: () => void; onRetry: (() => void) | null }> = ({ note, onClose, onRetry }) => {
  const { t } = useTranslation('project');
  const host = useContext(ContractNoteHostContext);
  const text = useLinkNoteText();
  if (!note && !onRetry) return null;
  const line = onRetry
    ? <ListState variant="error" title={t('projectDetail.cascade.error', 'The contract could not be loaded.')} onRetry={onRetry} />
    : note && <ReasonLine onClose={onClose}>{text(note)}</ReasonLine>;
  return host ? createPortal(line, host) : <>{line}</>;
};
