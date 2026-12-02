import { cn } from './cn';

// -----------------------------------------------------------------------
// Button class composition — lives in its own module so <Button> (a React
// component file) stays a clean fast-refresh boundary (component-only exports).
// Factoring the class string out also lets a non-<button> element — e.g. a
// react-router <Link> — render IDENTICAL button styling WITHOUT nesting a
// <button> inside an <a> (invalid HTML; interactive-in-interactive; two tab
// stops with the same accessible name). Output is byte-identical to <Button>.
// -----------------------------------------------------------------------

export type ButtonVariant = 'primary' | 'outline' | 'ghost' | 'destructive' | 'success';
export type ButtonSize = 'default' | 'sm' | 'icon';

const base =
  'inline-flex items-center justify-center gap-[var(--button-gap)] rounded-md border ' +
  'text-control font-normal break-words select-none ' +
  'transition-[background-color,border-color,color,box-shadow,transform] duration-[var(--motion-press)] ' +
  'active:scale-[0.97] motion-reduce:active:scale-100 ' +
  'disabled:cursor-not-allowed disabled:pointer-events-none ' +
  '[&_svg]:size-4 [&_svg]:shrink-0';

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'border-transparent bg-primary font-medium text-primary-foreground shadow-none hover:bg-primary-hover active:bg-primary-pressed disabled:border-border disabled:bg-secondary disabled:text-secondary-foreground disabled:shadow-none disabled:opacity-100',
  outline:
    'border-border hover:border-input bg-card font-medium text-foreground shadow-[0_1px_2px_hsl(var(--surface-shadow))] hover:bg-surface-hover active:bg-surface-pressed disabled:border-border disabled:bg-secondary disabled:text-secondary-foreground disabled:opacity-100',
  ghost:
    'border-transparent bg-transparent text-secondary-foreground hover:bg-surface-hover active:bg-surface-pressed disabled:text-muted-foreground disabled:opacity-100',
  // AC-RAM-004 (#688) regression fix: `bg-destructive-solid`, NOT `bg-destructive` — the raw
  // `--destructive` hue is shared with `text-destructive` (error text) and the status dot/bar,
  // both of which need the brighter raw hue for their own contrast. Only the solid button fill
  // uses the darker `-solid` L (index.css).
  destructive:
    'border-transparent bg-destructive-solid font-medium text-destructive-foreground hover:bg-destructive-solid/90 active:bg-destructive-solid/80 disabled:border-border disabled:bg-secondary disabled:text-secondary-foreground disabled:shadow-none disabled:opacity-100',
  success:
    'border-transparent bg-success font-medium text-success-foreground hover:bg-success/90 active:bg-success/80 disabled:border-border disabled:bg-secondary disabled:text-secondary-foreground disabled:shadow-none disabled:opacity-100',
};

const sizeClasses: Record<ButtonSize, string> = {
  default: 'touch-target min-h-[var(--control-height)] px-[var(--button-inset)] py-1',
  // C6 touch-target sweep (OD-W4-4 / WCAG 2.5.5): compact controls are 28px tall.
  // The `.touch-target` utility extends their hit area to 44px on coarse pointers.
  sm: 'touch-target rounded-[var(--control-radius-sm)] min-h-[var(--control-height-sm)] px-[var(--button-inset)] py-0.5 text-control',
  icon: 'touch-target rounded-[var(--control-radius-sm)] size-[var(--control-height-sm)] p-0',
};

export const buttonClasses = (
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'default',
  className?: string
): string => cn(base, variantClasses[variant], sizeClasses[size], className);
