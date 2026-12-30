import React from 'react';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { formatDay, formatInstantTime } from '@/src/lib/format';

/** Says that an unsaved form came back, and lets the person start over. Sits under the page title, above the form (#3581). */
export const DraftRestoredNotice: React.FC<{
  restoredAt: number | null;
  /** The sentence, given the day and time the copy was kept. */
  text: (time: string) => string;
  startOverLabel: string;
  onStartOver: () => void;
  testId?: string;
}> = ({ restoredAt, text, startOverLabel, onStartOver, testId = 'draft-restored' }) => restoredAt === null ? null : (
  <StatusNotice tone="neutral" foreground layout="row" role="status" className="mb-4 items-center justify-between" data-testid={testId}>
    <span>{text(`${formatDay(new Date(restoredAt))}, ${formatInstantTime(new Date(restoredAt).toISOString())}`)}</span>
    <Button type="button" variant="ghost" size="sm" onClick={onStartOver}>{startOverLabel}</Button>
  </StatusNotice>
);
