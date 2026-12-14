import React from 'react';

/** Responsive definition-list layouts for the details below record figures. */
export function FigureDetailsGrid({ variant, children, 'aria-label': label }: { variant: 'receipt' | 'cascade'; children: React.ReactNode; 'aria-label'?: string }) {
  return <dl aria-label={label} className={variant === 'receipt'
    ? 'mb-6 grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4'
    : 'mt-4 grid min-w-0 grid-cols-2 gap-x-4 gap-y-5 @lg:grid-cols-4 @lg:gap-x-6'}>{children}</dl>;
}
