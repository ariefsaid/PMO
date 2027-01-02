import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/components/shadcn/cn';
import { Undo2Icon } from 'lucide-react';
import { Icon } from '@/src/components/blocks/Icon';

export type StepState = 'done' | 'current' | 'upcoming' | 'skipped' | 'paid' | 'waiting' | 'returned';

export interface LifecycleStep {
  label: string;
  state: StepState;
  /** Optional doc reference (e.g. a PO number) shown under a bar step as a record-id. */
  ref?: string;
  /** Bar only: replaces the plain label (the approval chain draws a mark, an avatar and the name). */
  heading?: React.ReactNode;
  /** Bar and cells: facts under the label. In the cells variant a text is part of the step's accessible name. */
  detail?: React.ReactNode;
  /** The state in the caller's own words, for the step's accessible name. */
  stateText?: string;
  /** Cells only: a cross in place of the state's mark, for a step that was refused. */
  crossed?: boolean;
}

export interface LifecycleStepperProps {
  steps: LifecycleStep[];
  /**
   * `inline` = 9px pips + links (the compact in-row form used in table cells);
   * `bar` = the canonical even-flex BAR stepper (DESIGN.md §5 — the ONE stepper).
   * `cells` = one cell for each step with a round mark, its name and who holds it (a request whose checks run at the same time:
   *   every waiting step is filled). It fills the width of its card and becomes a plain vertical list on a phone.
   * The numbered-circle `node` variant was retired in the Coherence Wave.
   */
  variant?: 'inline' | 'bar' | 'cells';
  className?: string;
  'aria-label'?: string;
}

/**
 * Inline pip fill per state (Freed-Blue Status Rule, DESIGN.md §2).
 * `done` → `success` green (status = completed, NOT an interactive affordance).
 * `current` → `primary` (the one blue: it IS the live/active step, treated as
 *   an interactive CTA analog in the stepper context — the design system allows
 *   this single blue use per step).
 * `paid` → `success` (terminal success, same as done).
 * `upcoming`/`skipped` → `secondary` (neutral/unvisited).
 */
const PIP_CLASS: Record<StepState, string> = {
  done: 'bg-success',
  current: 'bg-primary ring-3 ring-primary/20',
  upcoming: 'bg-secondary',
  skipped: 'bg-secondary',
  paid: 'bg-success',
  waiting: 'bg-warning',
  returned: 'bg-destructive',
};

/**
 * Even-flex BAR-stepper fill per state (DESIGN.md §5). `done`/`paid` → `success`;
 * `current` → `primary`; `upcoming`/`skipped` leave the `secondary` track bare.
 */
const BAR_FILL_CLASS: Record<StepState, string> = {
  done: 'bg-success',
  current: 'bg-primary',
  upcoming: 'bg-transparent',
  skipped: 'bg-transparent',
  paid: 'bg-success',
  waiting: 'bg-warning',
  returned: 'bg-destructive',
};

const MARK_CLASS: Record<StepState, string> = {
  done: 'border-success bg-success text-success-foreground',
  paid: 'border-success bg-success text-success-foreground',
  current: 'border-primary text-primary-text',
  waiting: 'border-warning-icon text-warning-icon',
  returned: 'border-destructive text-destructive-text',
  upcoming: 'border-input-subtle',
  skipped: 'border-success bg-success text-success-foreground',
};

/** The round mark of one step. The words beside it carry the meaning. */
export const StepMark: React.FC<{ state: StepState; /** The step ended without an approval. */ crossed?: boolean }> = ({ state, crossed = false }) => (
  <span aria-hidden className={cn('grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] [&_svg]:size-3 [&_svg]:stroke-[3]', MARK_CLASS[crossed ? 'returned' : state])}>
    {crossed ? <Icon name="x" /> : state === 'returned' ? <Undo2Icon /> : state === 'waiting' || state === 'current' ? <span className="size-1.5 rounded-full bg-current" />
      : state === 'upcoming' ? null : <Icon name="check" />}
  </span>
);

/**
 * Lifecycle / stage stepper (DESIGN.md §5 signature pattern) — the ONE stepper.
 *
 * `bar` is the canonical even-flex BAR stepper: equal-flex steps, each a 6px rounded
 * `jbar` over a `secondary` track + a label (+ optional record-id doc ref). It drives the
 * project stage journey, the budget-version lifecycle, AND the procurement
 * PR→VQ→PO→GR→VI→Paid lifecycle. `inline` is its compact in-row pip form (table cells).
 *
 * The bar variant wraps its scrollable region in a `relative` container and adds the
 * mobile scroll-fade affordance (AC-IXD-MOBILE-W4-PR3-C4):
 *   - `data-testid="stepper-scroll-container"` on the scrollable div
 *   - a decorative right-edge fade (`data-testid="stepper-fade"`, aria-hidden +
 *     pointer-events-none) signalling "scroll for more steps".
 */
export const LifecycleStepper: React.FC<LifecycleStepperProps> = ({
  steps,
  variant = 'inline',
  className,
  'aria-label': ariaLabelProp,
}) => {
  const { t } = useTranslation('common');
  const ariaLabel = ariaLabelProp ?? t('ui.lifecycle', 'Lifecycle');
  const stateLabel: Record<StepState, string> = {
    done: t('ui.stepState.done', 'done'),
    current: t('ui.stepState.current', 'current'),
    upcoming: t('ui.stepState.upcoming', 'upcoming'),
    skipped: t('ui.stepState.skipped', 'skipped'),
    paid: t('ui.stepState.paid', 'paid'),
    // The two approval states always come with `stateText`; the step still reads as the current one without it.
    waiting: t('ui.stepState.current', 'current'),
    returned: t('ui.stepState.current', 'current'),
  };
  if (variant === 'inline') {
    return (
      <span className={cn('inline-flex items-center', className)} role="list" aria-label={ariaLabel}>
        {steps.map((s, i) => (
          <React.Fragment key={i}>
            {i > 0 && (
              <span
                aria-hidden
                className={cn(
                  'inline-block h-0.5 w-2.5 align-middle',
                  steps[i - 1].state === 'done' || steps[i - 1].state === 'paid'
                    ? 'bg-success/50'
                    : 'bg-border'
                )}
              />
            )}
            <span
              role="listitem"
              aria-label={`${s.label}: ${s.stateText ?? stateLabel[s.state]}`}
              className={cn('size-[9px] shrink-0 rounded-full', PIP_CLASS[s.state])}
            />
          </React.Fragment>
        ))}
      </span>
    );
  }

  if (variant === 'cells') {
    return (
      <div role="list" aria-label={ariaLabel} style={{ ['--step-cells' as string]: `repeat(${steps.length}, minmax(0, 1fr))` }}
        className={cn('grid gap-3 sm:gap-0 sm:[grid-template-columns:var(--step-cells)]', className)}>
        {steps.map((s, i) => {
          const open = s.state === 'waiting' || s.state === 'current';
          const words = typeof s.detail === 'string' ? `. ${s.detail}` : '';
          return (
            <div key={i} role="listitem" aria-label={`${s.label}: ${s.stateText ?? stateLabel[s.state]}${words}`} aria-current={open ? 'step' : undefined}
              className={cn('grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-2 text-control sm:px-4 sm:py-3', i > 0 && 'sm:border-l sm:border-border', open && 'bg-waiting-surface max-sm:bg-transparent')}>
              <StepMark state={s.state} crossed={s.crossed} />
              <span className="min-w-0 break-words">
                <span className={cn('block text-foreground', open ? 'font-semibold' : 'font-medium')}>{s.heading ?? s.label}</span>
                {s.detail != null && <span className="block text-muted-foreground">{s.detail}</span>}
              </span>
            </div>
          );
        })}
      </div>
    );
  }

  // bar variant — even-flex journey bars + the scroll-fade affordance.
  return (
    // min-w-0 + overflow-hidden prevent the scroll content from inflating the
    // page scrollWidth (R3 fix: items-tab @390 caused 11px horizontal page scroll).
    <div data-testid="stepper-clip-wrapper" className={cn('relative min-w-0 overflow-hidden', className)}>
      {/* Scrollable step track. AC-RAM-004 (#688): the steps are read-only (no focusable child),
          so a keyboard user had no way to reach this region's overflow when it's narrower than its
          content (axe `scrollable-region-focusable`) — the same gap Funnel.tsx / BudgetProjection.tsx
          already fixed for their own scroll viewports. `role="group"` + `tabIndex={0}` make the
          viewport itself the focus target. No `aria-label` here (unlike Funnel's own scroll
          wrapper): the inner `role="list"` one level in already carries `ariaLabel` as its accessible
          name, and duplicating it on this wrapper would give `getByLabel(ariaLabel)` two matches
          (existing `AC-RAM-001`/`AC-RAM-004` callers use it, unqualified by role). */}
      <div
        data-testid="stepper-scroll-container"
        role="group"
        tabIndex={0}
        // AC-RAM-004 (#688) Discover-pass follow-up (2026-09-29): the global `*:focus-visible` ring
        // draws OUTWARD (2px width, 2px offset) from this element's own border box, but the parent
        // `overflow-hidden` wrapper clips at that exact box's edge — the ring's top/bottom/side
        // slice was invisible (WCAG 2.4.7). Same fix Funnel.tsx already applies to its own
        // scroll-viewport stages: a negative outline-offset pulls the ring back INSIDE the element's
        // own border box (same width/color token) so it never crosses into the clip region.
        className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
      >
        <div
          className="flex items-start gap-2 px-2 pb-1.5 pt-1"
          role="list"
          aria-label={ariaLabel}
        >
          {steps.map((s, i) => (
            <div
              key={i}
              role="listitem"
              aria-label={`${s.label}: ${s.stateText ?? stateLabel[s.state]}`}
              aria-current={s.state === 'current' || s.state === 'waiting' ? 'step' : undefined}
              className={cn(
                'jstep flex flex-1 flex-col gap-1.5',
                s.detail ? 'min-w-40' : 'min-w-[88px]',
                s.state,
              )}
            >
              {/* 6px rounded jbar over the secondary track (DESIGN.md §5). */}
              <span aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <span className={cn('block h-full w-full rounded-full', BAR_FILL_CLASS[s.state])} />
              </span>
              <span
                className={cn(
                  'text-control font-semibold leading-tight',
                  s.state === 'upcoming' || s.state === 'skipped'
                    ? 'text-muted-foreground'
                    : 'text-foreground',
                )}
              >
                {s.heading ?? s.label}
              </span>
              {s.detail}
              {s.ref && (
                <span className="record-id">{s.ref}</span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Right-edge scroll-fade affordance (AC-IXD-MOBILE-W4-PR3-C4).
          Decorative: aria-hidden + pointer-events-none. Same gradient pattern as
          StatTiles and the Tabs strip — compositor-only, no repaint. */}
      <div
        data-testid="stepper-fade"
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-0 h-full w-8 bg-gradient-to-l from-card to-transparent"
      />
    </div>
  );
};

/** A detailed step card, with the current step identified to assistive technology. */
export const LifecycleStepCard: React.FC<React.HTMLAttributes<HTMLElement> & { current?: boolean }> = ({ current = false, className, ...props }) => (
  <section aria-current={current ? 'step' : undefined} className={cn('relative min-w-0 rounded-md border bg-background/60 p-3', current ? 'border-primary/30 ring-1 ring-primary/15' : 'border-border', className)} {...props} />
);
