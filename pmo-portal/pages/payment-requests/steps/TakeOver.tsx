import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

export interface TakeOverProps {
  detail: PaymentRequestDetail;
}

/** Finance takes over a returned request of a member who is no longer active (`takeOver`). Host: `PaymentRequestPage`. */
export const TakeOver: React.FC<TakeOverProps> = () => null;
