import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { Card as ShadcnCard } from '@/src/components/shadcn/card';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  ref?: React.Ref<HTMLDivElement>;
  /** Interactive cards get a hover state-lift; static cards stay flat. */
  interactive?: boolean;
  /** Clip overflow (for seamed table assemblies, rounded media). */
  clip?: boolean;
  /** Sits directly above a toolbar+table — square the bottom corners. */
  seam?: boolean;
  /**
   * Visual treatment (monochrome-calm reskin, content-over-containers):
   *   • `framed` (default) — the panel surface with its explicit boundary.
   *   • `bare`             — no frame: the section sits directly on the canvas
   *                          inside an existing panel.
   */
  variant?: 'framed' | 'bare';
}

/**
 * The Panel Rule: a card is defined by its 1px border + surface tone,
 * never a rest shadow. The state-lift shadow appears only on interactive hover.
 *
 * `variant="bare"` drops the frame and separates sibling content groups on the canvas.
 */
export const Card: React.FC<CardProps> = ({
  interactive = false,
  clip = false,
  seam = false,
  variant = 'framed',
  className,
  children,
  ...rest
}) => variant === 'bare' ? (
  <div
    data-card-surface="bare"
    className={cn(
      'space-y-[var(--space-group)] [&>:is(h2,h3,h4,h5,h6)+*]:mt-0',
      // A bare block on a record canvas needs the record's one section frame. Inside an
      // existing card it stays bare, so the parent keeps the only border and inset.
      '[[data-testid=record-shell]_&]:space-y-0 [[data-testid=record-shell]_&]:overflow-hidden [[data-testid=record-shell]_&]:rounded-xl [[data-testid=record-shell]_&]:bg-card [[data-testid=record-shell]_&]:ring-1 [[data-testid=record-shell]_&]:ring-foreground/10',
      '[[data-testid=record-shell]_[data-slot=card]_&]:rounded-none [[data-testid=record-shell]_[data-slot=card]_&]:bg-transparent [[data-testid=record-shell]_[data-slot=card]_&]:ring-0',
      clip && 'overflow-hidden', className)}
    {...rest}
  >
    {children}
  </div>
) : (
  <ShadcnCard
    data-card-surface="framed"
    // The library frame, with its own padding and gap switched off: CardHead and CardPad set the insets.
    className={cn(
      'gap-0 py-0 text-[length:inherit]',
      seam && 'rounded-b-none',
      interactive && 'transition-colors hover:bg-surface-hover',
      className
    )}
    {...rest}
  >
    {children}
  </ShadcnCard>
);

export type CardHeadingLevel = 2 | 3 | 4 | 5 | 6;
type CardHeadProps = Omit<React.HTMLAttributes<HTMLHeadingElement>, 'aria-level'> & {
  level?: CardHeadingLevel;
  /** Optional secondary line under the heading, outside its accessible name. */
  subline?: React.ReactNode;
  /**
   * Controls that live beside the title (buttons, links, menus, file inputs). They render OUTSIDE the
   * heading so its accessible name stays the title alone. `children` must be title text only.
   * `className` styles the header row (wrapper); `ref`/`id`/`tabIndex`/aria props go to the heading.
   */
  actions?: React.ReactNode;
  /** A short title: it takes only its own width, so short actions stay on its line on a phone. */
  shortTitle?: boolean;
};

export const CardHead = React.forwardRef<HTMLHeadingElement, CardHeadProps>(({
  level = 2,
  subline,
  className,
  children,
  actions,
  shortTitle,
  ...rest
}, ref) => {
  const Heading = `h${level}` as const;
  return (
    <div
      // The heading sits 16px above its content: this row's own bottom padding is the whole gap, so the
      // next sibling (usually CardPad) drops its top inset instead of stacking 16 + inset (a 40px band).
      // flex-wrap: on a phone the actions take their own row instead of squeezing the title onto two lines.
      className={cn('flex items-start flex-wrap gap-2 px-4 py-4 [&+*]:pt-0', className)}
    >
      <div className={cn('min-w-0 flex-1', shortTitle ? 'basis-auto' : 'basis-40')}>
        <Heading
          ref={ref}
          className="flex min-w-0 items-center gap-2 text-section font-semibold text-foreground"
          {...rest}
        >
          {children}
        </Heading>
        {subline != null && <p className="mt-0.5 text-xs font-normal text-muted-foreground">{subline}</p>}
      </div>
      {actions != null && actions !== false && (
        <div className="ml-auto flex min-w-0 max-w-full shrink-0 items-center gap-1.5">{actions}</div>
      )}
    </div>
  );
});
CardHead.displayName = 'CardHead';

type CardPadProps = React.HTMLAttributes<HTMLDivElement> & { flush?: boolean };

export const CardPad: React.FC<CardPadProps> = ({
  flush = false,
  className,
  children,
  ...rest
}) => (
  <div className={cn(flush ? 'p-0' : 'p-4', className)} {...rest}>
    {children}
  </div>
);
