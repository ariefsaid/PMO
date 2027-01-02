import React, { useId } from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { ToggleGroup, ToggleGroupItem } from '@/src/components/shadcn/toggle-group';
import { FieldError } from '@/src/components/blocks/form';

/** A short label over its value. */
export const Fact: React.FC<{ label: React.ReactNode; children: React.ReactNode }> = ({ label, children }) => (
  <div className="min-w-0">
    <dt className="text-control text-muted-foreground">{label}</dt>
    <dd className="break-words text-control font-medium text-foreground">{children}</dd>
  </div>
);

/** Amounts under each other, the last one under a line when it is the sum. `lead`: the amount that comes first and large. */
export const Figures: React.FC<{ rows: readonly { key: string; label: React.ReactNode; value: React.ReactNode; total?: boolean; lead?: boolean }[]; className?: string }> = ({ rows, className }) => (
  <dl className={cn('grid content-start gap-2.5 text-control', className)}>
    {rows.map((row) => (
      <div key={row.key} className={cn('flex items-baseline justify-between gap-4', row.total && 'border-t border-border pt-2.5')}>
        <dt className="text-muted-foreground">{row.label}</dt>
        <dd className={cn('text-right tabular-nums text-foreground', row.lead ? 'text-xl font-semibold' : row.total ? 'text-section font-semibold' : 'font-medium')}>{row.value}</dd>
      </div>
    ))}
  </dl>
);

/** One choice out of a few under its label, with its helper and its error. Nothing is chosen until the person chooses. On a phone the buttons share the width and are 44 pixels high. */
export function ChoiceGroup<T extends string>({ label, required, value, onChange, options, disabled, helper, error }: {
  label: React.ReactNode; required?: boolean; value: T | null; onChange: (next: T) => void; options: readonly { value: T; label: string }[]; disabled?: boolean; helper?: React.ReactNode; error?: React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-2 max-sm:w-full">
      <span className="text-control font-semibold text-foreground"><span id={`${id}-label`}>{label}</span>{required && <span aria-hidden className="ml-0.5 text-destructive">*</span>}</span>
      <ToggleGroup value={value} onValueChange={onChange} disabled={disabled} aria-labelledby={`${id}-label`} aria-required={required} className="max-sm:w-full"
        aria-describedby={[helper != null && `${id}-help`, error != null && `${id}-err`].filter(Boolean).join(' ') || undefined}>
        {options.map((option) => <ToggleGroupItem key={option.value} value={option.value} className="max-sm:h-11 max-sm:flex-1">{option.label}</ToggleGroupItem>)}
      </ToggleGroup>
      {helper != null && <p id={`${id}-help`} className="text-control text-muted-foreground">{helper}</p>}
      <FieldError id={`${id}-err`}>{error}</FieldError>
    </div>
  );
}
