import React from 'react';
import { cn } from './cn';

export type FigureTier = 'tile' | 'header' | 'table';

// The caller may position or colour a figure, but its type belongs to the tier.
const withoutTypeOverrides = (classes = '') => classes.split(/\s+/).filter((token) => {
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
    className={cn('tabular-nums', tier === 'tile' ? 'text-page font-semibold' : tier === 'header' ? 'text-group font-semibold' : 'text-control font-normal', withoutTypeOverrides(className))}
  >{children}</span>
);
