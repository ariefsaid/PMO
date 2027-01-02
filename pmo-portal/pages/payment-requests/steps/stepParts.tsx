import React, { useId } from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { FieldError } from '@/src/components/blocks/form';

const NOTICE_TONE = { plain: '', warning: 'border-hl-badge-warning-line bg-waiting-surface', error: 'border-hl-badge-danger-line bg-status-danger-surface' } as const;

/** One notice of the request page: an icon, a bold line and its sentence, with an optional time at the end. */
export const StepNotice: React.FC<{ tone?: keyof typeof NOTICE_TONE; icon?: IconName | React.ReactElement; title: React.ReactNode; end?: React.ReactNode; children?: React.ReactNode; className?: string; 'data-testid'?: string }> = ({ tone = 'plain', icon = tone === 'plain' ? 'info' : 'alert', title, end, children, className, 'data-testid': testId }) => (
  <StatusNotice tone="plain" density="roomy" layout="row" role={tone === 'error' ? 'alert' : 'status'} data-testid={testId} className={cn('w-full', end != null && 'max-sm:flex-wrap', NOTICE_TONE[tone], className)}>
    <span className={cn('flex h-lh shrink-0 items-center [&_svg]:size-4', tone === 'error' ? 'text-destructive-text' : 'text-muted-foreground')}>{typeof icon === 'string' ? <Icon name={icon as IconName} aria-hidden /> : icon}</span>
    <div className="min-w-0 flex-1 break-words">
      <p className="font-semibold text-foreground">{title}</p>
      {children != null && <div>{children}</div>}
    </div>
    {end != null && <span className="shrink-0 text-muted-foreground max-sm:basis-full max-sm:pl-6">{end}</span>}
  </StatusNotice>
);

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

/** One choice out of a few, as joined buttons. Each hidden input stays inside its own button (`relative`), so focus never scrolls the page away. Arrow keys move the choice, as in any radio group. Nothing is chosen until the person chooses. */
export function ChoiceGroup<T extends string>({ label, required, value, onChange, options, disabled, helper, error }: {
  label: React.ReactNode; required?: boolean; value: T | null; onChange: (next: T) => void; options: readonly { value: T; label: string }[]; disabled?: boolean; helper?: React.ReactNode; error?: React.ReactNode;
}) {
  const id = useId();
  return (
    <fieldset className="flex min-w-0 flex-col gap-2 max-sm:w-full" aria-describedby={[helper != null && `${id}-help`, error != null && `${id}-err`].filter(Boolean).join(' ') || undefined}>
      <legend className="float-left text-control font-semibold text-foreground">{label}{required && <span aria-hidden className="ml-0.5 text-destructive">*</span>}</legend>
      <div className="flex w-fit max-sm:w-full">
        {options.map((option) => (
          <label key={option.value} className={cn('relative -ml-px flex h-[var(--control-height)] cursor-pointer items-center justify-center whitespace-nowrap border border-input-subtle px-3 text-control font-medium first:ml-0 first:rounded-l-md last:rounded-r-md max-sm:h-11 max-sm:flex-1',
            'has-[:focus-visible]:z-10 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60')}>
            <input type="radio" name={id} value={option.value} checked={value === option.value} disabled={disabled} required={required} onChange={() => onChange(option.value)} className="sr-only" />
            {option.label}
          </label>
        ))}
      </div>
      {helper != null && <p id={`${id}-help`} className="text-control text-muted-foreground">{helper}</p>}
      <FieldError id={`${id}-err`}>{error}</FieldError>
    </fieldset>
  );
}
