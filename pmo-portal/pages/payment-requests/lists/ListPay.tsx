import type React from 'react';
import type { PaymentListDetail } from '@/src/lib/paymentRequests/contract';

export interface ListPayProps {
  detail: PaymentListDetail;
}

/** A decided list: the record of each payment. Host: `PaymentListPage`. */
export const ListPay: React.FC<ListPayProps> = () => null;
