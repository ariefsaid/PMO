import type React from 'react';

export interface RequestPaymentActionProps {
  procurementId: string;
  projectId: string | null;
  status: string;
  placement: 'record' | 'quick-view';
}

/** The "Request payment" action of one purchase. Hosts: `pages/ProcurementDetails.tsx` and the quick view of `pages/Procurement.tsx`. It renders nothing while the switch is off. */
export const RequestPaymentAction: React.FC<RequestPaymentActionProps> = () => null;
