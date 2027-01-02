import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

export interface ReturnedFormProps {
  detail: PaymentRequestDetail;
}

/** What the requester corrects on a returned request. Host: `PaymentRequestPage`. */
export const ReturnedForm: React.FC<ReturnedFormProps> = () => null;
