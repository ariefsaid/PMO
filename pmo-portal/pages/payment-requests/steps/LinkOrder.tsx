import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

export interface LinkOrderProps {
  detail: PaymentRequestDetail;
}

/** Finance moves a request to its real order (`linkOrder`). Host: `PaymentRequestPage`. */
export const LinkOrder: React.FC<LinkOrderProps> = () => null;
