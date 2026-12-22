import React from 'react';
import { cn } from '@/src/lib/ui/cn';
import { Card } from '@/src/components/shadcn/card';

/** A library card prepared to hold a toolbar and its list. */
export function ToolbarPanel({ children }: { children: React.ReactNode }) {
  return <Card className="gap-0 overflow-hidden bg-card py-0">{children}</Card>;
}

/** The dividing row above a framed list or figure band. */
export function ToolbarRow({ variant, children, className }: { variant: 'filters' | 'tabs'; children: React.ReactNode; className?: string }) {
  return <div className={cn(
    variant === 'filters' && 'flex flex-wrap items-end gap-3 border-b border-border p-3 print:hidden',
    variant === 'tabs' && 'flex flex-col items-stretch border-b border-border px-4 py-2 sm:flex-row sm:items-center',
    className,
  )}>{children}</div>;
}
