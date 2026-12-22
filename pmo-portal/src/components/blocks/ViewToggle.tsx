import React, { useId } from 'react';
import { type IconName } from '@/src/components/blocks/Icon';
import { Tabs } from '@/src/components/blocks/Tabs';
import { cn } from '@/src/components/shadcn/cn';

export interface ViewOption<V extends string = string> {
  value: V;
  label: string;
  /** Optional accessible name when the visible label is shortened to fit the screen. */
  ariaLabel?: string;
  icon?: IconName;
  /** Optional trailing count badge (e.g. an Approvals queue size). */
  count?: number;
  /** Optional test id on the option's button (for AC-tagged assertions). */
  testId?: string;
  /**
   * Optional Tailwind classes applied to a `<span>` wrapper rendered around the option
   * button. Because the wrapper carries no competing display utility, a class like
   * `"hidden md:block"` reliably hides the option below the breakpoint.
   */
  wrapperClassName?: string;
}

export interface ViewToggleProps<V extends string = string> {
  options: ViewOption<V>[];
  value: V;
  onChange: (value: V) => void;
  ariaLabel: string;
  className?: string;
  /** Option labels remain accessible while allowing icon-only compact layouts. */
  labelClassName?: string;
  showZeroCounts?: boolean;
  /**
   * ARIA semantics variant.
   * - `'tabs'` (default): `role="tablist"` container + `role="tab"` + `aria-selected`.
   * - `'toggle'`: `role="group"` container + `aria-pressed` toggle buttons.
   */
  semantics?: 'tabs' | 'toggle';
  /** Wrap choices when every option should remain visible on narrow screens. */
  wrap?: boolean;
  /** Choose the segmented switch or the underline used for section tabs. */
  /** `framed` is the segmented switch in a bordered white frame that grows with its buttons on a phone (the cost breakdown's switch). */
  variant?: 'segmented' | 'framed' | 'line';
}

/**
 * Shared list/panel view switcher: delegates every caller to `Tabs kind="view"` so
 * every view row uses the shared underline look.
 */
export function ViewToggle<V extends string = string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
  labelClassName,
  showZeroCounts = false,
  semantics = 'tabs',
  variant = 'line',
  wrap = false,
}: ViewToggleProps<V>) {
  const idBase = useId();
  return (
    <Tabs<V>
      kind="view"
      variant={variant === 'segmented' || variant === 'framed' ? 'pill' : 'line'}
      semantics={semantics}
      items={options}
      value={value}
      onChange={onChange}
      ariaLabel={ariaLabel}
      idBase={`view-${idBase}`}
      className={cn(wrap && 'h-auto flex-wrap [&>button]:min-h-11', variant === 'framed' && 'border border-border bg-card max-sm:h-auto', className)}
      wrapperClassName="mb-0"
      labelClassName={labelClassName}
      showZeroCounts={showZeroCounts}
      showScrollCue={false}
    />
  );
}
