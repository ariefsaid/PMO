import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { Progress as ProgressPrimitive } from '@base-ui/react/progress';
import { AT_RISK_THRESHOLD } from '@/src/lib/dashboardConstants';
import { formatPercent } from '@/src/lib/format';
import type { ProgressTone } from './ProgressBar.types';

// Re-exported (not duplicated) from the pure sibling file (see ProgressBar.types.ts) — still the
// single source of truth `registry.ts`'s `satisfies` drift guard relies on.
export type { ProgressTone };

export interface ProgressBarProps {
  /** 0-100 (values >100 clamp the bar to 100% and force the over-budget tone). */
  value: number;
  /** Override the threshold-computed tone with a fixed series color. */
  tone?: ProgressTone;
  /** Render the trailing tabular percent. */
  showValue?: boolean;
  /**
   * Compact mode — reduces the wrapper min-width for tight table columns.
   * The track shrinks from min-w-[70px] to min-w-[48px]; outer wrapper from 120px to 80px.
   */
  compact?: boolean;
  /**
   * Widthless mode — omits the outer min-width entirely so the caller's flex/grid
   * layout controls the bar's width. Use when the host already provides a flex-1 or
   * min-w-0 context (e.g. the company finance table's % used rows on narrow/390px
   * screens) where the default
   * min-w-[120px] would compound overflow. The track still gets flex-1 from the host.
   */
  widthless?: boolean;
  className?: string;
  /** What the bar measures. Required: a progressbar with no name says nothing to a screen reader. */
  'aria-label': string;
}

const TONE_CLASS: Record<ProgressTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
  primary: 'bg-primary-text',
  info: 'bg-info',
  neutral: 'bg-mark-neutral/55',
};

/**
 * Utilization tone bands. The at-risk floor (>=90, AT_RISK_THRESHOLD×100) is
 * DESTRUCTIVE so the bar's red matches the at-risk StatusPill — never amber-on-amber
 * (Wave-6 H8). Amber is reserved for the 70-89 mid band; below 70 reads as healthy.
 */
const AT_RISK_PCT = AT_RISK_THRESHOLD * 100; // 90 — single source of truth with the at-risk pill.
function thresholdTone(pct: number): ProgressTone {
  if (pct >= AT_RISK_PCT) return 'destructive';
  if (pct >= 70) return 'warning';
  return 'success';
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  value,
  tone,
  showValue = false,
  compact = false,
  widthless = false,
  className,
  'aria-label': ariaLabel,
}) => {
  const over = value > 100;
  const clampedValue = Math.max(0, Math.min(100, value));
  const resolvedTone: ProgressTone = over ? 'destructive' : (tone ?? thresholdTone(value));

  const wrapperCls = widthless
    ? 'inline-flex items-center gap-2'
    : compact
      ? 'inline-flex min-w-[80px] items-center gap-1.5'
      : 'inline-flex min-w-[120px] items-center gap-2';

  return (
    <span className={cn(wrapperCls, className)}>
      {/* The library <Progress> adds its own second track after its children, so the primitive parts are used directly. */}
      <ProgressPrimitive.Root
        data-slot="progress"
        value={clampedValue}
        aria-label={ariaLabel}
        aria-valuetext={formatPercent(value / 100, 0)}
        className={cn('flex flex-1 flex-nowrap gap-0', !widthless && (compact ? 'min-w-[48px]' : 'min-w-[70px]'))}
      >
        <ProgressPrimitive.Track data-slot="progress-track" className="relative flex h-1.5 w-full items-center overflow-x-hidden rounded-full bg-muted">
          <ProgressPrimitive.Indicator
            data-slot="progress-indicator"
            data-testid="progress-fill"
            className={cn('h-full transition-all', TONE_CLASS[resolvedTone])}
          />
        </ProgressPrimitive.Track>
      </ProgressPrimitive.Root>
      {/* #2089: a fractional share renders as a locale percent, never a raw float (33.333…%); the box grows for 1,400% rather than spill. */}
      {showValue && (
        <span className="min-w-10 shrink-0 whitespace-nowrap text-right text-sm font-medium tabular-nums">{formatPercent(value / 100, 0)}</span>
      )}
    </span>
  );
};
