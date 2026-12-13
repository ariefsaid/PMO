import React from 'react';
import { cn } from './cn';

export type FigureTier = 'tile' | 'header' | 'table';
// eslint-disable-next-line react-refresh/only-export-components -- a class-name constant shared with sibling parts
export const FIGURE_TIER_CLASS: Record<FigureTier, string> = {
  tile: 'text-page font-semibold',
  header: 'text-group font-semibold',
  table: 'text-control font-normal',
};

// The caller may position or colour a figure, but its type belongs to the tier.
const withoutTypeOverrides = (classes = '') => classes.split(/\s+/).filter((token) => {
  if (/(?:^|:)!?text-\[/.test(token)) return false;
  const utility = token.split(':').pop() ?? '';
  return !/^(?:!?font-|!?text-(?:xs|sm|base|lg|xl|[2-9]xl|metric|page|group|control|label|\[))/.test(utility);
}).join(' ');

/** Money uses the same three type roles everywhere, including when it appears again in a panel. */
export const Figure: React.FC<React.HTMLAttributes<HTMLSpanElement> & { tier?: FigureTier }> = ({
  tier = 'table', className, children, ...props
}) => (
  <span
    {...props}
    data-figure-tier={tier}
    className={cn('tabular-nums', FIGURE_TIER_CLASS[tier], withoutTypeOverrides(className))}
  >{children}</span>
);
