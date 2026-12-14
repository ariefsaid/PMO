import React from 'react';

export interface DecisionNoticeProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  tone: 'returned' | 'withdrawn';
  title: React.ReactNode;
  reason: React.ReactNode;
}

/** A record decision and its reason, announced together when shown. */
export const DecisionNotice: React.FC<DecisionNoticeProps> = ({ tone, title, reason, ...props }) => (
  <div role="status" className={tone === 'returned'
    ? 'rounded-lg border border-warning/30 bg-waiting-surface px-3.5 py-3'
    : 'rounded-lg border border-border bg-surface px-3.5 py-3'} {...props}>
    <div className={tone === 'returned' ? 'font-semibold text-warning-foreground' : 'font-semibold text-foreground'}>{title}</div>
    <div className="text-foreground">{reason}</div>
  </div>
);
