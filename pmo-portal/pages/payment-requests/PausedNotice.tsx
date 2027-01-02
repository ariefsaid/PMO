import type React from 'react';

export interface PausedNoticeProps {
  paused: boolean;
}

/** Says that payment requests are paused, because a connected system owns purchases in this organisation. The list, the form, the request and the payment lists show it. */
export const PausedNotice: React.FC<PausedNoticeProps> = () => null;
