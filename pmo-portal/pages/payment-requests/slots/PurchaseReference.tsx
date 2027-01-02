import type React from 'react';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import type { ProcurementDetail } from '@/src/lib/db/procurementLifecycle';
import type { PurchaseAccountingReference } from '@/src/lib/paymentRequests/contract';
import { usePaymentBill } from '../steps/stepEntry';
import { ReferenceField } from './ReferenceField';

interface PurchaseReferenceProps {
  /** The purchase as the page read it. Without its references it shows nothing. */
  purchase: Pick<ProcurementDetail, 'accounting_references'>;
  entity: PurchaseAccountingReference['entity_type'];
  entityId: string;
}

/** The accounting reference of an invoice or a payment of a purchase. It stays away where there is none and the reader may not add one. Host: the rows of `ProcurementLedger`. */
export const PurchaseReference: React.FC<PurchaseReferenceProps> = ({ purchase, entity, entityId }) => {
  const on = useOrgSwitch('paymentRequests').data === true;
  // The same people who record a payment set a reference (Finance and Admin). The database function refuses everyone else.
  const canEdit = usePermission()('pay', 'paymentList');
  const reference = purchase.accounting_references?.find((row) => row.entity_type === entity && row.entity_id === entityId)?.reference ?? null;
  if (!on || !purchase.accounting_references || (reference === null && !canEdit)) return null;
  return <ReferenceField entity={entity} entityId={entityId} reference={reference} canEdit={canEdit} />;
};

/** The reference of the invoice that is paid. Hosts: the payment form and the Paid confirmation of `pages/ProcurementDetails.tsx`. */
export const PaidBillReference: React.FC<{ purchase: Pick<ProcurementDetail, 'id' | 'accounting_references'>; invoiceId: string | null }> = ({ purchase, invoiceId }) => {
  const named = usePaymentBill(purchase.id) ?? invoiceId;
  return named ? <div className="pb-3 empty:hidden"><PurchaseReference key={named} purchase={purchase} entity="bill" entityId={named} /></div> : null;
};
