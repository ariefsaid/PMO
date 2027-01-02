import type React from 'react';

export interface FastTrackLabelProps {
  procurementId: string;
}

/** Marks a bill that came by the fast track, with its tax not confirmed yet. Host: a row of `pages/finance/PayablesPage.tsx`. Every row shares the one read of `useFastTrackBills`. */
export const FastTrackLabel: React.FC<FastTrackLabelProps> = () => null;
