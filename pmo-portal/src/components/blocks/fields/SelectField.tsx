import React from "react";
import { cn } from "@/src/lib/ui/cn";
import { Icon } from "@/src/components/blocks/Icon";
import { FieldShell, compactControlShell, formControlInvalid } from "@/src/components/blocks/form/FieldShell";
import { formControlShell } from "@/src/components/shadcn/input";

// ---- SelectField (native) -------------------------------------------------

export interface SelectOption {
  value: string;
  label: string;
  /** Offered but not choosable (e.g. an option an org rule holds back); the label should say why. */
  disabled?: boolean;
}

export interface SelectFieldProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'> {
  label: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  required?: boolean;
  helper?: React.ReactNode;
  error?: React.ReactNode;
  fullWidth?: boolean;
  /** Use the dense 30px control shell, with a 44px target on coarse pointers. */
  compact?: boolean;
  /** Let an inline compact control size to its selected option. */
  inline?: boolean;
  /** Visually hide the label (kept as the accessible name) for an in-row control. */
  hideLabel?: boolean;
  /** Optional leading placeholder option. */
  placeholder?: string;
  /** Optional class name applied to the outer FieldShell wrapper. */
  wrapperClassName?: string;
}

/** Native `<select>` for short fixed enum lists (status, role, GR status). */
export const SelectField: React.FC<SelectFieldProps> = ({
  label,
  value,
  onChange,
  options,
  required,
  helper,
  error,
  fullWidth,
  compact,
  inline,
  hideLabel,
  placeholder,
  className,
  wrapperClassName,
  ...rest
}) => (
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
      <div className="relative">
        <select
          {...rest}
          {...ctl}
          name={rest.name ?? ctl.id}
          autoComplete={rest.autoComplete ?? 'off'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            compact ? compactControlShell : formControlShell,
            compact && (inline ? 'w-auto' : 'w-full'),
            'appearance-none truncate pr-11',
            error && formControlInvalid,
            className,
          )}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon
          name="chev"
          className="pointer-events-none absolute right-3.5 top-1/2 size-[15px] -translate-y-1/2 rotate-90 text-muted-foreground"
        />
      </div>
    )}
  </FieldShell>
);

