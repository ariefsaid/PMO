import React from "react";
import { cn } from "@/src/lib/ui/cn";
import { FieldShell, formControlInvalid } from "@/src/components/blocks/form/FieldShell";

// ---- TextArea -------------------------------------------------------------

export interface TextAreaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'> {
  label: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  helper?: React.ReactNode;
  error?: React.ReactNode;
  fullWidth?: boolean;
  hideLabel?: boolean;
  wrapperClassName?: string;
  /** Keep a control's own shell for compact editors that live outside standard form rows. */
  unstyled?: boolean;
}

export const TextArea = React.forwardRef<HTMLTextAreaElement, TextAreaProps>(
  (
    {
      label,
      value,
      onChange,
      required,
      helper,
      error,
      fullWidth,
      hideLabel,
      wrapperClassName,
      unstyled,
      className,
      rows = 3,
      ...rest
    },
    ref,
  ) => (
    <FieldShell
      id={rest.id}
      label={label}
      required={required}
      helper={helper}
      error={error}
      fullWidth={fullWidth}
      hideLabel={hideLabel}
      className={wrapperClassName}
    >
      {(ctl) => (
        <textarea
          {...rest}
          {...ctl}
          ref={ref}
          name={rest.name ?? ctl.id}
          autoComplete={rest.autoComplete ?? 'off'}
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            unstyled
              ? 'w-full'
              : 'min-h-16 w-full resize-y rounded-md border border-border hover:enabled:border-input bg-card px-3 py-2 text-base sm:text-control text-foreground placeholder:text-muted-foreground disabled:bg-secondary disabled:text-muted-foreground disabled:cursor-not-allowed',
            error && formControlInvalid,
            className,
          )}
        />
      )}
    </FieldShell>
  ),
);
TextArea.displayName = 'TextArea';

