import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/src/components/shadcn/popover';
import { getDateLocale } from '@/src/lib/locale/activeLocale';
import { cn } from '@/src/lib/ui/cn';
import { FieldShell, compactControlShell, formControlInvalid } from '@/src/components/blocks/form/FieldShell';
import { formControlShell } from '@/src/components/shadcn/input';
import { Icon } from '@/src/components/blocks/Icon';

// The shared body of DateField, TimeField and MonthField. A screen uses one of those three, never this file.
// Desktop: a typed field in the app's own format with a picker popover. Phone (coarse pointer): the operating
// system's own picker, because that is the control people already know on a phone.

const COARSE_POINTER = '(pointer: coarse)';
const subscribeCoarse = (onChange: () => void) => {
  const mql = window.matchMedia?.(COARSE_POINTER);
  mql?.addEventListener('change', onChange);
  return () => mql?.removeEventListener('change', onChange);
};
const isCoarsePointer = () => window.matchMedia?.(COARSE_POINTER).matches ?? false;

export interface PickerFieldBaseProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'type' | 'min' | 'max'> {
  label: React.ReactNode;
  /** The field's own neutral value, or '' for none. */
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  helper?: React.ReactNode;
  error?: React.ReactNode;
  fullWidth?: boolean;
  /** Visually hide the label (kept as the accessible name) for an in-row or in-filter control. */
  hideLabel?: boolean;
  /** The dense control height used by table rows and filter bars. */
  compact?: boolean;
  /** Sizes the control box (e.g. `w-48`): on the input wrapper, so the picker button sits at its edge. */
  className?: string;
  wrapperClassName?: string;
}

interface PickerFieldProps extends PickerFieldBaseProps {
  nativeType: 'date' | 'time' | 'month';
  min?: string;
  max?: string;
  /** The complete neutral value. A paste or a script that fills it commits at once. */
  canonical: RegExp;
  /** Typed text to the neutral value, or null when it cannot be read. */
  parse: (text: string) => string | null;
  format: (value: string) => string;
  invalidMessage: string;
  /** Said when the value is outside min and max and the caller has no message of its own. */
  rangeMessage?: string;
  icon: 'cal' | 'clock';
  openLabel: string;
  panelLabel: string;
  /** Selector of the panel's tab stop, focused when the popover opens. */
  panelFocus: string;
  panel: (pick: (value: string, keepOpen?: boolean) => void) => React.ReactNode;
}

export const PickerField: React.FC<PickerFieldProps> = ({
  nativeType,
  canonical,
  parse,
  format,
  invalidMessage: unreadableText,
  rangeMessage,
  icon,
  openLabel,
  panelLabel,
  panelFocus,
  panel,
  label,
  value,
  onChange,
  min,
  max,
  required,
  helper,
  error,
  fullWidth,
  hideLabel,
  compact,
  wrapperClassName,
  className,
  onBlur,
  onFocus,
  onKeyDown,
  ...rest
}) => {
  const coarse = useSyncExternalStore(subscribeCoarse, isCoarsePointer, () => false);
  const [draft, setDraft] = useState<string | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [open, setOpen] = useState(false);
  const focused = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const shell = compact ? compactControlShell : formControlShell;

  // A value changed from outside (form reset, picker choice) replaces whatever was being typed.
  useEffect(() => {
    if (!focused.current) {
      setDraft(null);
      setUnreadable(false);
    }
  }, [value]);

  // A value that is not real (a stale draft) stays visible as it is, never as a dash.
  const shown = parse(value ?? '') === value ? format(value) : (value ?? '');
  const invalidMessage = unreadable ? unreadableText : undefined;

  const commit = (text: string): boolean => {
    const trimmed = text.trim();
    const next = trimmed ? parse(trimmed) : '';
    if (next === null) {
      setUnreadable(true);
      return false;
    }
    setUnreadable(false);
    setDraft(null);
    if (next !== value) onChange(next);
    return true;
  };

  if (coarse) {
    return (
      <FieldShell id={rest.id} label={label} required={required} helper={helper} error={error ?? rangeMessage} fullWidth={fullWidth} hideLabel={hideLabel} className={wrapperClassName}>
        {(ctl) => (
          <input
            {...rest}
            {...ctl}
            aria-required={ctl['aria-required'] ?? rest['aria-required']}
            aria-invalid={ctl['aria-invalid'] ?? rest['aria-invalid']}
            name={rest.name ?? ctl.id}
            // The browser names the segments in the language of the control: say the app's, not the device's.
            lang={rest.lang ?? getDateLocale()}
            type={nativeType}
            min={min}
            max={max}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onBlur}
            onFocus={onFocus}
            onKeyDown={onKeyDown}
            className={cn(shell, (error || rangeMessage) && formControlInvalid, className)}
          />
        )}
      </FieldShell>
    );
  }

  const pick = (next: string, keepOpen = false) => {
    if (next !== value) onChange(next);
    setDraft(null);
    setUnreadable(false);
    if (!keepOpen) setOpen(false);
  };

  return (
    <FieldShell id={rest.id} label={label} required={required} helper={helper} error={error ?? invalidMessage ?? rangeMessage} fullWidth={fullWidth} hideLabel={hideLabel} className={wrapperClassName}>
      {(ctl) => (
        <div ref={wrapRef} className={cn('relative', fullWidth && 'w-full', className)}>
          <input
            {...rest}
            {...ctl}
            ref={inputRef}
            aria-required={ctl['aria-required'] ?? rest['aria-required']}
            aria-invalid={ctl['aria-invalid'] ?? (unreadable || rangeMessage ? true : rest['aria-invalid'])}
            name={rest.name ?? ctl.id}
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={draft ?? shown}
            onChange={(e) => {
              const text = e.target.value;
              setDraft(text);
              setUnreadable(false);
              // A complete neutral value (a paste, or a script filling the field) is unambiguous, so it commits at once;
              // anything else waits for blur or Enter so a half-typed value never lands in the form.
              if (!text.trim() || canonical.test(text.trim())) {
                const next = text.trim() ? parse(text) : '';
                if (next !== null && next !== value) onChange(next);
              }
            }}
            onFocus={(e) => {
              focused.current = true;
              onFocus?.(e);
            }}
            onBlur={(e) => {
              focused.current = false;
              if (draft !== null) commit(draft);
              onBlur?.(e);
            }}
            onKeyDown={(e) => {
              onKeyDown?.(e);
              if (e.key === 'Enter' && draft !== null && !commit(draft)) e.preventDefault();
            }}
            className={cn(shell, 'w-full pr-9', (error || unreadable || rangeMessage) && formControlInvalid)}
          />
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
              disabled={rest.disabled}
              aria-label={openLabel}
              className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Icon name={icon} className="size-[15px]" />
            </PopoverTrigger>
            <PopoverContent
              anchor={wrapRef}
              align="start"
              positionerClassName="z-[820]"
              className="w-auto p-0!"
              aria-label={panelLabel}
              initialFocus={() => panelRef.current?.querySelector<HTMLElement>(panelFocus) ?? true}
              finalFocus={inputRef}
            >
              <div ref={panelRef}>{panel(pick)}</div>
            </PopoverContent>
          </Popover>
        </div>
      )}
    </FieldShell>
  );
};
