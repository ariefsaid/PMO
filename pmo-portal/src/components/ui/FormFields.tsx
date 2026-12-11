import type { TextFieldProps } from "@/src/components/blocks/fields/TextField";
import { formControlShell } from '@/src/components/shadcn/input';
import React, { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from './cn';
import { Icon } from './icons';
import { Button } from './Button';
import { useMoneyInputMask } from './useMoneyInputMask';

// ---------------------------------------------------------------------------
// Shared form field primitives (crud-components §2.1 / §2.2). Strictly
// DESIGN.md-tokened: the `input` shell (background bg, 1px `input` border,
// `rounded-md`, 38px tall, 12px horizontal padding), the global `:focus-visible` ring,
// 14px/600 labels, the darkened-red AA error text, and
// the destructive-tinted error summary. None reinvents a native control.
//
// a11y (the single source of field accessibility): every field renders a
// visible <label htmlFor>, wires aria-required/aria-invalid/aria-describedby,
// and surfaces errors as role="alert" with a leading icon (state never by
// color alone). Read-only is rendered as a static value row by the caller, NOT
// as a greyed input — disabled here is a transient state only.
// ---------------------------------------------------------------------------

// ---- FieldError -----------------------------------------------------------

export interface FieldErrorProps {
  id?: string;
  children?: React.ReactNode;
  className?: string;
}

/**
 * Inline below-field error. `role="alert"` + a leading `alert` icon so the
 * state is conveyed by icon + text, never red alone. Renders nothing when
 * there is no message.
 */
export const FieldError: React.FC<FieldErrorProps> = ({ id, children, className }) => {
  if (!children) return null;
  return (
    <span
      id={id}
      role="alert"
      className={cn('flex items-center gap-1.5 text-control font-medium text-destructive-text', className)}
    >
      <Icon name="alert" className="size-[13px] shrink-0" />
      {children}
    </span>
  );
};

export interface FormErrorStripProps {
  children?: React.ReactNode;
  className?: string;
}

/** Shared submit-error banner that brings a failed form response into view and reading order. */
export const FormErrorStrip: React.FC<FormErrorStripProps> = ({ children, className }) => {
  const stripRef = useRef<HTMLDivElement>(null);
  const hasMessage = React.Children.count(children) > 0;

  useEffect(() => {
    const strip = stripRef.current;
    if (!hasMessage || !strip) return;
    strip.scrollIntoView({ block: 'center' });
    strip.focus({ preventScroll: true });
  }, [children, hasMessage]);

  if (!hasMessage) return null;
  return (
    <div
      ref={stripRef}
      role="alert"
      tabIndex={-1}
      className={cn(
        'rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        className,
      )}
    >
      {children}
    </div>
  );
};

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
    <div className={cn('flex flex-col gap-2', fullWidth && 'w-full col-span-full', className)}>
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
        <span id={helpId} className="text-control text-muted-foreground">
          {helper}
        </span>
      )}
      <FieldError id={errId}>{error}</FieldError>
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

export type FileInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>;

/** File chooser for form and upload surfaces; preserves the browser FileList API and the input's id, label and ref. The native
 *  control's own words ("Choose file", "No file chosen") follow the browser's language, not the app's, so the input is hidden
 *  (still the focusable, labelled control) and the app draws the button and the chosen name in the reader's language. */
export const FileInput = React.forwardRef<HTMLInputElement, FileInputProps>(
  ({ className, onChange, disabled, multiple, ...props }, forwardedRef) => {
    const { t } = useTranslation();
    const inner = useRef<HTMLInputElement | null>(null);
    const [chosen, setChosen] = React.useState('');
    const setRef = (node: HTMLInputElement | null) => {
      inner.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    };
    const describe = (input: HTMLInputElement) => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) return '';
      return files.length === 1 ? files[0].name : t('fileInput.many', '{{count}} files', { count: files.length });
    };
    return (
      <span className={cn('flex min-w-0 flex-wrap items-center gap-2', className)}>
        <input
          {...props}
          ref={setRef}
          type="file"
          multiple={multiple}
          disabled={disabled}
          className="peer sr-only"
          onChange={(e) => { setChosen(describe(e.currentTarget)); onChange?.(e); }}
        />
        <Button type="button" variant="outline" size="sm" tabIndex={-1} disabled={disabled}
          className="peer-focus-visible:ring-2 peer-focus-visible:ring-ring" onClick={() => inner.current?.click()}>
          {t('fileInput.choose', 'Choose file')}
        </Button>
        <span className="min-w-0 truncate text-control text-muted-foreground">{chosen || t('fileInput.none', 'No file chosen')}</span>
      </span>
    );
  },
);
FileInput.displayName = 'FileInput';

// ---- NumberField ----------------------------------------------------------

export interface NumberFieldProps extends Omit<TextFieldProps, 'code' | 'type'> {
  /** Leading adornment (e.g. "$"). */
  prefix?: string;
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
  error,
  fullWidth,
  hideLabel,
  prefix,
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
      error={error}
      fullWidth={fullWidth}
      hideLabel={hideLabel}
    >
      {(ctl) => (
        <div className="relative">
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
              error && formControlInvalid,
              className,
            )}
            // A currency CODE adornment ("IDR") is wider than a single glyph ("$"): reserve room
            // per character so a long value never runs under it (#694).
            style={prefix && prefix.length > 1 ? { paddingLeft: `${14 + prefix.length * 8}px`, ...rest.style } : rest.style}
          />
        </div>
      )}
    </FieldShell>
  );
};

// ---- FormRow / FormGrid / FormSection -------------------------------------

export interface FormGridProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Responsive field grid: 1-col on phone, auto-fit 2-col (`minmax(210px,1fr)`)
 * from ~480px up (structural, not fluid). Children may opt into full width with
 * the field's `fullWidth` prop (`col-span-full`).
 */
export const FormGrid: React.FC<FormGridProps> = ({ children, className }) => (
  <div
    className={cn('grid grid-cols-1 gap-x-4 gap-y-3.5 sm:[grid-template-columns:repeat(auto-fit,minmax(210px,1fr))]', className)}
  >
    {children}
  </div>
);

export interface FormSectionProps {
  legend?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/** `fieldset`/`legend` group with a subheading title (`field-grouping`). */
export const FormSection: React.FC<FormSectionProps> = ({ legend, children, className }) => (
  <fieldset className={cn('m-0 mb-4 border-0 p-0 last:mb-0', className)}>
    {legend && (
      <legend className="mb-2 p-0 text-group font-semibold text-foreground">
        {legend}
      </legend>
    )}
    {children}
  </fieldset>
);

// ---- FormActions ----------------------------------------------------------

export interface FormActionsProps {
  submitLabel: string;
  cancelLabel?: string;
  /** Read-only dialogs: the submit is the one dismiss control, so no Cancel beside it. */
  hideCancel?: boolean;
  onCancel: () => void;
  /** When omitted, the submit button is type=submit (form submit path). */
  onSubmit?: () => void;
  disabled?: boolean;
  loading?: boolean;
  /** When the submit is disabled, the id of an element (visible or sr-only) explaining why (G6). */
  submitDescribedBy?: string;
  /** Omit the primary submit (a dialog whose job is done and only offers Cancel/Done). */
  hideSubmit?: boolean;
  /** Rendered between Cancel and the submit: a second action of the same form ("Save draft"). */
  extraActions?: React.ReactNode;
  className?: string;
}

/**
 * Footer button cluster — trailing-right, Cancel (`outline`) then the single
 * primary submit last (LTR convention). The submit is `type="submit"` so a
 * wrapping <form> drives it (Enter-to-submit); pass `onSubmit` for a
 * non-form caller.
 */
export const FormActions: React.FC<FormActionsProps> = ({
  submitLabel,
  cancelLabel: cancelLabelProp,
  hideCancel,
  onCancel,
  onSubmit,
  disabled,
  loading,
  submitDescribedBy,
  hideSubmit,
  extraActions,
  className,
}) => {
  const { t } = useTranslation();
  const cancelLabel = cancelLabelProp ?? t('entityForm.cancel', 'Cancel');
  return (
  <div
    className={cn(
      'flex items-center justify-end gap-2',
      '[@media(pointer:coarse)]:[&_button]:px-4 [@media(pointer:coarse)]:[&_button]:py-2.5',
      className,
    )}
  >
    {!hideCancel && (
      <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>
        {cancelLabel}
      </Button>
    )}
    {extraActions}
    {!hideSubmit && (
      <Button
        type={onSubmit ? 'button' : 'submit'}
        variant="primary"
        disabled={disabled}
        loading={loading}
        onClick={onSubmit}
        aria-describedby={disabled ? submitDescribedBy : undefined}
      >
        {submitLabel}
      </Button>
    )}
  </div>
  );
};

export { TextField, type TextFieldProps } from '@/src/components/blocks/fields/TextField';
export { TextArea, type TextAreaProps } from '@/src/components/blocks/fields/TextArea';
export { SelectField, type SelectFieldProps, type SelectOption } from '@/src/components/blocks/fields/SelectField';
