import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

export interface StepStripProps {
  detail: PaymentRequestDetail;
}

/** The steps of a request with their people and their states. Host: `PaymentRequestPage`. */
export const StepStrip: React.FC<StepStripProps> = () => null;
