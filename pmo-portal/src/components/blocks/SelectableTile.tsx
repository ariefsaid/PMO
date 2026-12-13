import React from 'react';
import { Button } from '@/src/components/blocks/ActionButton';
import { cn } from '@/src/components/shadcn/cn';

/** A keyboard-accessible queue choice with a persistent selected state. */
export function SelectableTile({ selected, fullWidth = false, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  selected: boolean;
  fullWidth?: boolean;
}) {
  return <Button
    {...props}
    variant="ghost"
    aria-pressed={selected}
    className={cn(
      'block h-auto min-w-0 flex-1 whitespace-normal rounded-lg border px-3 py-3 text-left font-normal text-foreground transition-colors',
      fullWidth && 'w-full',
      selected ? 'border-foreground/20 bg-secondary/70 hover:bg-secondary/70' : 'border-transparent hover:border-border hover:bg-secondary/40',
      className,
    )}
  />;
}
