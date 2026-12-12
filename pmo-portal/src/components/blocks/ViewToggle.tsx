import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { Badge as CountBadge } from '@/src/components/reui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/src/components/shadcn/tabs';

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
   * This is the correct way to hide individual options on mobile given the clsx-only cn
   * design: the wrapper has no `inline-flex` to conflict with `hidden`.
   * When omitted, the button is rendered directly without a wrapping element.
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
   * - `'tabs'` (default): `role="tablist"` container + `role="tab"` + `aria-selected`. Use when
   *   there is a corresponding tabpanel for each option (e.g. project-detail tabs, Tasks view).
   * - `'toggle'`: `role="group"` container + `aria-pressed` toggle buttons (no `role="tab"`).
   *   Use for filter/scope/basis selectors that have NO associated tabpanel — e.g. WinRateCard
   *   basis/period, status filters, scope switchers. Arrow-key roving is disabled in this mode
   *   (all buttons are directly focusable at tabIndex 0).
   */
  semantics?: 'tabs' | 'toggle';
  /**
   * `'segmented'` (default) is the pill track. `'line'` is the underlined tab strip with count badges that
   * frames a list's saved views (library Tabs; tabs semantics only, a `'toggle'` always stays segmented).
   */
  variant?: 'segmented' | 'line';
}

/**
 * Inline segmented control (DESIGN.md `seg`): 32px secondary track, 28px
 * buttons, "on" = white pill + pressed lift. ARIA tablist with roving arrow-key
 * selection. Used for view switchers and stage/queue filters.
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
  variant = 'segmented',
}: ViewToggleProps<V>) {
  const isToggle = semantics === 'toggle';
  const rootRef = React.useRef<HTMLDivElement>(null);
  if (variant === 'line' && !isToggle) {
    return (
      <Tabs value={value} onValueChange={(v) => onChange(v as V)}>
        <TabsList variant="line" aria-label={ariaLabel} className={cn('group-data-[orientation=horizontal]/tabs:h-8 gap-4 p-0 [&>*]:shrink-0', className)}>
          {options.map((opt) => {
            const trigger = (
              <TabsTrigger
                key={opt.value}
                value={opt.value}
                data-value={opt.value}
                aria-label={opt.ariaLabel}
                data-testid={opt.testId}
                className="flex-none px-1 font-normal data-active:font-medium group-data-horizontal/tabs:after:bottom-[-1px]"
              >
                {opt.icon && <Icon name={opt.icon} />}
                <span className={labelClassName}>{opt.label}</span>
                {opt.count !== undefined && (opt.count > 0 || showZeroCounts) && (
                  <CountBadge variant="secondary" radius="full" className="font-normal tabular-nums">{opt.count}</CountBadge>
                )}
              </TabsTrigger>
            );
            return opt.wrapperClassName ? <span key={opt.value} className={opt.wrapperClassName}>{trigger}</span> : trigger;
          })}
        </TabsList>
      </Tabs>
    );
  }

  const focusOption = (v: V) => {
    const root = rootRef.current;
    if (!root) return;
    const btn = root.querySelector<HTMLButtonElement>(`button[data-value="${CSS.escape(String(v))}"]`);
    btn?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Arrow-key roving only applies to the tablist semantics variant.
    if (isToggle) return;
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const isNext = e.key === 'ArrowRight';
    const isPrev = e.key === 'ArrowLeft';
    const isHome = e.key === 'Home';
    const isEnd = e.key === 'End';
    if (!isNext && !isPrev && !isHome && !isEnd) return;
    e.preventDefault();
    const idx = options.findIndex((o) => o.value === value);
    const next = isNext
      ? options[(idx + 1) % options.length]
      : isPrev
        ? options[(idx - 1 + options.length) % options.length]
        : isHome
          ? options[0]
          : options[options.length - 1];
    focusOption(next.value);
    onChange(next.value);
  };

  return (
    <div
      ref={rootRef}
      role={isToggle ? 'group' : 'tablist'}
      data-tab-kind={isToggle ? undefined : 'view'}
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn('inline-flex min-h-8 items-center gap-0.5 rounded-lg bg-secondary p-0.5', className)}
    >
      {options.map((opt, i) => {
        const on = opt.value === value;
        // A value with no tab (a URL-only drill filter, #1461) leaves the first tab tabbable so the strip stays keyboard-reachable.
        const tabbable = on || (i === 0 && !options.some((o) => o.value === value));
        const btn = (
          <button
            key={opt.value}
            type="button"
            data-value={opt.value}
            aria-label={opt.ariaLabel}
            // tabs: role="tab" + aria-selected + roving tabIndex
            // toggle: no role override + aria-pressed + always focusable
            {...(!isToggle && { role: 'tab', 'aria-selected': on, tabIndex: tabbable ? 0 : -1 })}
            {...(isToggle && { 'aria-pressed': on, tabIndex: 0 })}
            data-testid={opt.testId}
            onClick={() => onChange(opt.value)}
            className={cn(
              // touch-target: ≥44px hit area on coarse pointers, 28px visual (WCAG 2.5.5).
              'touch-target inline-flex h-auto min-h-7 break-words items-center gap-1.5 rounded-sm px-3 py-1 text-control font-medium',
              '[&_svg]:size-[14px]',
              on
                ? 'bg-background font-semibold text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {opt.icon && <Icon name={opt.icon} />}
            <span className={labelClassName}>{opt.label}</span>
            {opt.count !== undefined && (opt.count > 0 || showZeroCounts) && (
              <CountBadge variant="secondary" radius="full" className="min-w-0 px-1.5 font-normal tabular-nums">
                {opt.count}
              </CountBadge>
            )}
          </button>
        );
        // wrapperClassName wraps the button in a <span> so display utilities like `hidden`
        // are not in conflict with the button's own base `inline-flex` class (clsx-only cn
        // cannot resolve utility conflicts — the wrapper has no competing display value).
        // When a wrapper is used, the span carries the React list key; the button key is
        // redundant but harmless (React ignores keys on non-list children).
        if (opt.wrapperClassName) {
          return (
            <span key={opt.value} className={opt.wrapperClassName}>
              {btn}
            </span>
          );
        }
        return btn;
      })}
    </div>
  );
}
