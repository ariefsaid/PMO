import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

/** A chart figure that stays visible at the edge of its scrollable bar. */
export const ChartFigureLabel: React.FC<React.HTMLAttributes<HTMLSpanElement>> = ({ className, ...props }) => (
  <span className={cn('sticky start-3 whitespace-nowrap text-xs font-medium tabular text-foreground @min-[6rem]:rounded-sm @min-[6rem]:border @min-[6rem]:border-border @min-[6rem]:bg-card @min-[6rem]:px-1 @min-[6rem]:leading-4', className)} {...props} />
);
