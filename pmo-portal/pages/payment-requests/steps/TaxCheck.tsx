import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

export interface TaxCheckProps {
  detail: PaymentRequestDetail;
}

/** The tax check: the withheld tax type and amount. Host: `PaymentRequestPage`. */
export const TaxCheck: React.FC<TaxCheckProps> = () => null;
