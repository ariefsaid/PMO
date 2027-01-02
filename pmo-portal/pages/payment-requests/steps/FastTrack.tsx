import type React from 'react';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

export interface FastTrackProps {
  detail: PaymentRequestDetail;
}

/** The fast track check, and the move to another handling (`moveRoute`). Host: `PaymentRequestPage`. */
export const FastTrack: React.FC<FastTrackProps> = () => null;
