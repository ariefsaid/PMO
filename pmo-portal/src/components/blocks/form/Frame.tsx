import React, { useEffect, useRef } from 'react';
import { cn } from '@/src/lib/ui/cn';
import { Icon } from '@/src/components/blocks/Icon';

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
  action?: React.ReactNode;
  className?: string;
}

/** Shared submit-error banner that brings a failed form response into view and reading order. */
export const FormErrorStrip: React.FC<FormErrorStripProps> = ({ children, action, className }) => {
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
        'rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm text-destructive-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        className,
      )}
    >
      <div className="flex items-start gap-2">
        <Icon name="alert" aria-hidden className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0">{children}</div>
      </div>
      {action && <div className="mt-2 ps-6">{action}</div>}
    </div>
  );
};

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
    className={cn('grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-[repeat(auto-fit,minmax(210px,1fr))]', className)}
  >
    {children}
  </div>
);

const formFrameClass = 'rounded-md border border-border p-3';

/** A repeatable line in a form whose enclosing fieldset supplies its label. */
export const FormLine: React.FC<React.HTMLAttributes<HTMLDivElement> & { surface?: 'card' }> = ({ surface, className, ...props }) => (
  <div className={cn(formFrameClass, surface === 'card' && 'rounded-lg bg-card', className)} {...props} />
);

/** A framed editor, optionally providing its own submit form. */
type FormPanelProps = { surface?: boolean } & (
  | ({ as: 'form' } & React.FormHTMLAttributes<HTMLFormElement>)
  | ({ as?: 'div' } & React.HTMLAttributes<HTMLDivElement>)
);
export function FormPanel(props: FormPanelProps) {
  if (props.as === 'form') {
    const { as: _as, surface, className, ...rest } = props;
    return <form className={cn(formFrameClass, surface && 'bg-card', className)} {...rest} />;
  }
  const { as: _as, surface, className, ...rest } = props;
  return <div className={cn(formFrameClass, surface && 'bg-card', className)} {...rest} />;
}

/** The selected linked record inside a form, with optional room for a change action. */
export const FormReference: React.FC<React.HTMLAttributes<HTMLDivElement> & { compact?: boolean }> = ({ compact = false, className, ...props }) => (
  <div className={cn('min-w-0 border', compact ? 'rounded-md border-border/60 bg-muted/30 p-2' : 'flex items-center gap-2 rounded-lg border-border px-3 py-2 text-sm', className)} {...props} />
);

export interface FormSectionProps extends React.FieldsetHTMLAttributes<HTMLFieldSetElement> {
  legend?: React.ReactNode;
  children: React.ReactNode;
  /** Use the outlined frame for repeatable form groups. */
  framed?: boolean;
}

/** `fieldset`/`legend` group with a subheading title (`field-grouping`). Fields placed straight in it stand as far apart as in a `FormGrid`. */
export const FormSection: React.FC<FormSectionProps> = ({ legend, children, framed = false, className, ...props }) => (
  <fieldset className={cn('[&>[data-slot=field]+[data-slot=field]]:mt-3.5', framed ? formFrameClass : 'm-0 mb-4 border-0 p-0 last:mb-0', className)} {...props}>
    {legend && (
      <legend className="mb-2 p-0 text-group font-semibold text-foreground">
        {legend}
      </legend>
    )}
    {children}
  </fieldset>
);

