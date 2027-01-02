import type React from 'react';
import type { AccountingReferenceEntity } from '@/src/lib/paymentRequests/contract';

export interface ReferenceFieldProps {
  entity: AccountingReferenceEntity;
  entityId: string;
  reference: string | null;
  canEdit: boolean;
}

/** The accounting reference of one request, bill or payment (`useAccountingReferenceMutations`). Host: `PaymentRequestPage`. */
export const ReferenceField: React.FC<ReferenceFieldProps> = () => null;
