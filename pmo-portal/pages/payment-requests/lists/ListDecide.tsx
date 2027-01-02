import type React from 'react';
import type { PaymentListDetail } from '@/src/lib/paymentRequests/contract';

export interface ListDecideProps {
  detail: PaymentListDetail;
}

/** A sent list: Pay or Not now for each line. Host: `PaymentListPage`. */
export const ListDecide: React.FC<ListDecideProps> = () => null;
