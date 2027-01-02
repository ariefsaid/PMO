import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

export interface RequestHistoryProps {
  detail: PaymentRequestDetail;
}

/** The events of one request, newest first. The words are `paymentRequests:event.<kind>`. */
export const RequestHistory: React.FC<RequestHistoryProps> = () => null;
