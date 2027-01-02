import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

export interface FinanceApprovalProps {
  detail: PaymentRequestDetail;
}

/** The Finance approval: the order comparison and the similar bills. Host: `PaymentRequestPage`. */
export const FinanceApproval: React.FC<FinanceApprovalProps> = () => null;
