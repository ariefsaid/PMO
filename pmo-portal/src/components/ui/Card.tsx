import React from 'react';
import { cn } from './cn';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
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
}) => (
  <div
    data-card-surface={variant}
    className={cn(
      variant === 'framed' && 'panel-card',
      variant === 'bare' && 'space-y-[var(--space-group)] [&>:is(h2,h3,h4,h5,h6)+*]:mt-0',
      clip && 'overflow-hidden',
      seam && 'panel-card-seam',
      interactive &&
        'transition-colors hover:bg-surface-hover',
      className
    )}
    {...rest}
  >
    {children}
  </div>
);

/**
 * A well: a tinted band with its own frame holding related panels (each a `Card`), 4px apart, so a group of cards
 * reads as one group. `growLast`: the last card takes the well's remaining height (a column that ends level).
 * Below 900px the frame dissolves and its cards join the one column, so every card keeps the page's phone edge.
 */
export const Well: React.FC<React.HTMLAttributes<HTMLDivElement> & { growLast?: boolean }> = ({ growLast = false, className, ...rest }) => (
  <div data-card-surface="well" className={cn('panel-well max-[899px]:contents', growLast && '[&>:last-child]:flex-1', className)} {...rest} />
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
};

export const CardHead = React.forwardRef<HTMLHeadingElement, CardHeadProps>(({
  level = 2,
  subline,
  className,
  children,
  actions,
  ...rest
}, ref) => {
  const Heading = `h${level}` as const;
  return (
    <div
      // The heading sits 16px above its content: this row's own bottom padding is the whole gap, so the
      // next sibling (usually CardPad) drops its top inset instead of stacking 16 + inset (a 40px band).
      // flex-wrap: on a phone the actions take their own row instead of squeezing the title onto two lines.
      className={cn('flex items-start flex-wrap gap-2 px-[var(--panel-inset)] py-4 [&+*]:pt-0', className)}
    >
      <div className="min-w-0 flex-1 basis-40">
        <Heading
          ref={ref}
          className="flex min-w-0 items-center gap-2 text-group font-semibold text-foreground"
          {...rest}
        >
          {children}
        </Heading>
        {subline != null && <p className="mt-1 text-control font-normal text-muted-foreground">{subline}</p>}
      </div>
      {actions != null && actions !== false && (
        <div className="ml-auto flex shrink-0 items-center gap-1.5">{actions}</div>
      )}
    </div>
  );
});
CardHead.displayName = 'CardHead';

type CardPadProps = React.HTMLAttributes<HTMLDivElement> & {
  flush?: boolean;
  /** The body's blocks stacked with a gap (group 16px, tight 12px). */
  stack?: 'group' | 'tight';
};

export const CardPad: React.FC<CardPadProps> = ({
  flush = false,
  stack,
  className,
  children,
  ...rest
}) => (
  <div className={cn(flush ? 'p-0' : 'p-[var(--panel-inset)]', stack && 'grid min-w-0', stack === 'group' && 'gap-[var(--space-group)]', stack === 'tight' && 'gap-3', className)} {...rest}>
    {children}
  </div>
);
