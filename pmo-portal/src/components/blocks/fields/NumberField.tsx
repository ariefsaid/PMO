import type { TextFieldProps } from './TextField';
import { FieldShell, formControlInvalid } from '@/src/components/blocks/form/FieldShell';
import { formControlShell } from '@/src/components/shadcn/input';
import { cn } from '@/src/lib/ui/cn';
import React from 'react';
import { useMoneyInputMask } from './useMoneyInputMask';

export interface NumberFieldProps extends Omit<TextFieldProps, 'code' | 'type'> {
  /** Leading adornment (e.g. "$"). */
  prefix?: string;
  /** Keep the helper as the accessible description but hide it from view. */
  hideHelper?: boolean;
  /** The error message is drawn elsewhere under `{id}-err` (see FieldShell). */
  errorElsewhere?: boolean;
  /** Read-only trailing unit. */
  suffix?: string;
  /** Group valid money drafts using the active number locale while preserving partial decimals. */
  localeAware?: boolean;
}

/**
 * Numeric field — right-aligned, tabular figures, `inputMode="decimal"`. Kept
 * as text (not `type=number`) so formatted thousands separators survive and
 * the spinner chrome stays off (ui-ux-pro-max `number-tabular`).
 */
export const NumberField: React.FC<NumberFieldProps> = ({
  label,
  value,
  onChange,
  required,
  helper,
  hideHelper,
  errorElsewhere,
  error,
  fullWidth,
  hideLabel,
  prefix,
  suffix,
  localeAware,
  className,
  ...rest
}) => {
  const mask = useMoneyInputMask(value, onChange, !!localeAware);

  return (
    <FieldShell
      id={rest.id}
      label={label}
      required={required}
      helper={helper}
      hideHelper={hideHelper}
      errorElsewhere={errorElsewhere}
      error={error}
      fullWidth={fullWidth}
      hideLabel={hideLabel}
    >
      {(ctl) => (
        <div className={cn('relative', suffix && [
          'flex min-w-0 items-center gap-2 rounded-md border bg-card pr-3 focus-within:ring-2 focus-within:ring-ring',
          error ? 'border-destructive' : 'border-border hover:border-input',
          rest.disabled && 'bg-secondary',
        ])}>
          {prefix && (
            <span
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-control text-muted-foreground"
            >
              {prefix}
            </span>
          )}
          <input
            {...rest}
            {...ctl}
            aria-describedby={[ctl['aria-describedby'], suffix && `${ctl.id}-suffix`].filter(Boolean).join(' ') || undefined}
            ref={mask.ref}
            name={rest.name ?? ctl.id}
            type="text"
            inputMode="decimal"
            autoComplete={rest.autoComplete ?? 'off'}
            spellCheck={rest.spellCheck ?? false}
            value={value}
            onChange={mask.onChange}
            className={cn(
              formControlShell,
              'tabular text-right',
              prefix && 'pl-6',
              suffix && 'min-w-0 flex-1 border-0 bg-transparent pr-0 focus-visible:outline-none',
              error && formControlInvalid,
              className,
            )}
            // A currency CODE adornment ("IDR") is wider than a single glyph ("$"): reserve room
            // per character so a long value never runs under it (#694).
            style={{ ...(prefix && prefix.length > 1 ? { paddingLeft: `${14 + prefix.length * 8}px` } : {}), ...rest.style }}
          />
          {suffix && <span id={`${ctl.id}-suffix`} className="pointer-events-none max-w-[45%] break-all py-1 text-control text-muted-foreground">{suffix}</span>}
        </div>
      )}
    </FieldShell>
  );
};
