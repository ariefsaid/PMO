import type React from 'react';
import type { WaitingDecisionRow } from '@/src/lib/db/waitingDecisions';

export interface PaymentRequestRowProps {
  row: WaitingDecisionRow;
}

/** What a waiting payment request shows under its title. Host: `WaitingDecisionSection.tsx`. */
export const PaymentRequestRow: React.FC<PaymentRequestRowProps> = () => null;
