import React, { useId } from 'react';
import { cn } from '@/src/lib/ui/cn';
import { FieldError } from './Frame';

// ---- FieldShell (label + control + helper/error a11y wrapper) -------------

export interface FieldShellProps {
  /** Stable id; auto-generated if omitted. */
  id?: string;
  label: React.ReactNode;
  required?: boolean;
  helper?: React.ReactNode;
  error?: React.ReactNode;
  /** Span the full grid width inside a FormGrid. */
  fullWidth?: boolean;
  /**
   * Visually hide the label (kept as the accessible name via sr-only) for an
   * in-row / inline control where a visible caption would be noise — e.g. the
   * Tasks status `SelectField` inside a table cell. a11y is preserved.
   */
  hideLabel?: boolean;
  /** Hide the helper line from view while it stays the field's accessible description (the unit already shows inside the field). */
  hideHelper?: boolean;
  /** The message is drawn elsewhere under the id `{id}-err` (a line sheet shows its row's messages together). The field keeps `aria-invalid` and `aria-describedby`. */
  errorElsewhere?: boolean;
  className?: string;
  /** Render-prop receives the wired control props. */
  children: (ctl: {
    id: string;
    'aria-required'?: true;
    'aria-invalid'?: true;
    'aria-describedby'?: string;
  }) => React.ReactNode;
}

/**
 * The label + control + helper/error wrapper — the single source of field
 * a11y (`input-labels`, `required-indicators`, `error-placement`).
 */
export const FieldShell: React.FC<FieldShellProps> = ({
  id,
  label,
  required,
  helper,
  error,
  fullWidth,
  hideLabel,
  hideHelper,
  errorElsewhere,
  className,
  children,
}) => {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const errId = `${fieldId}-err`;
  const helpId = `${fieldId}-help`;
  const describedby =
    [error ? errId : null, helper ? helpId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div data-slot="field" className={cn('flex flex-col gap-2', fullWidth && 'w-full col-span-full', className)}>
      <label
        htmlFor={fieldId}
        className={cn(
          'text-control font-semibold text-foreground',
          hideLabel && 'sr-only',
        )}
      >
        {label}
        {required && (
          <span aria-hidden className="ml-0.5 text-destructive">
            *
          </span>
        )}
      </label>
      {children({
        id: fieldId,
        'aria-required': required || undefined,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedby,
      })}
      {helper && !error && (
        <span id={helpId} className={cn('text-control text-muted-foreground', hideHelper && 'sr-only')}>
          {helper}
        </span>
      )}
      {!errorElsewhere && <FieldError id={errId}>{error}</FieldError>}
    </div>
  );
};

/** The shared input visual shell (token-pure). */

export const formControlInvalid = 'border-destructive hover:enabled:border-destructive';
export const compactControlShell =
  'h-[var(--control-height-sm)] rounded-md border border-border hover:enabled:border-input bg-card px-3 text-control text-foreground ' +
  '[@media(pointer:coarse)]:h-11 ' +
  'placeholder:text-muted-foreground disabled:bg-secondary disabled:text-muted-foreground ' +
  'disabled:cursor-not-allowed';
