import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

export interface StepActionsProps {
  detail: PaymentRequestDetail;
}

/** Approve and return for the open step this person holds (`decide`). Host: `PaymentRequestPage`. */
export const StepActions: React.FC<StepActionsProps> = () => null;
