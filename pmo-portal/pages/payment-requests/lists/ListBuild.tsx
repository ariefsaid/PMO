import type React from 'react';
import type { PaymentListDetail } from '@/src/lib/paymentRequests/contract';

export interface ListBuildProps {
  detail: PaymentListDetail;
}

/** A draft list: its lines, their order and dates, and the send to a decider. Host: `PaymentListPage`. */
export const ListBuild: React.FC<ListBuildProps> = () => null;
