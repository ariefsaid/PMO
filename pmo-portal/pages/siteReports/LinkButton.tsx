import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

/** A quiet text action in the normal link colour, for "Edit" and "Restore" beside a line. It is a button: it acts, it does not navigate. */
export const LinkButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ className, type = 'button', ...props }) => (
  <button type={type} className={cn('touch-target inline-flex min-h-11 items-center px-2 text-control font-medium text-primary-text hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50', className)} {...props} />
);
