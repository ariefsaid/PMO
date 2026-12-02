import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from './cn';
import { FigureContent, FIGURE_LINE_CLASS } from './FigureContent';
import { Icon, type IconName } from './icons';
import { ListState } from './ListState';
import { Tooltip } from './Tooltip';
import { useFigureReport, type HiddenFigure } from './useFigureScope';
import type { KPITone } from './KPITile.types';

// Re-exported (not duplicated) from the pure sibling file (see KPITile.types.ts doc comment) —
// still the single source of truth `registry.ts`'s `satisfies` drift guard relies on.
export type { KPITone };

/** Tinted icon-tile tones — all on-palette DESIGN.md hues (Wave-6 H1: off-palette cyan removed). */
const TONE_CLASS: Record<KPITone, string> = {
  blue: 'bg-primary/[0.12] text-primary',
  violet: 'bg-violet/[0.12] text-violet',
  amber: 'bg-warning/[0.18] text-warning-foreground',
  red: 'bg-destructive/[0.12] text-destructive',
  green: 'bg-success/[0.13] text-success',
};

/** @deprecated A second line on a tile. A tile has ONE caption: pass `caption`. */
export interface KPIDelta {
  dir: 'up' | 'down' | 'neutral';
  text: string;
}

export interface KPITileProps {
  icon: IconName;
  tone: KPITone;
  label: string;
  value: React.ReactNode;
  /** Full whole-unit amount metadata for compact money figures. */
  exactValue?: string;
  /**
   * Why the metric is unknown. The tile is then NOT drawn: inside a `FigureScope` it reports itself to the
   * page's one "N figures hidden: <reason>" line (`FigureHiddenLine`); outside one it shows the reason in place.
   * A tile with no `value` (null/undefined) is unknown too.
   */
  unavailableReason?: string;
  /**
   * Keep an unknown figure on its own card: it reads `—` with the caption, and is never reported to the page's
   * hidden-figures line. Longer detail belongs in `help`.
   */
  keepWhenUnknown?: boolean;
  /** Where the unknown figure is fixed ("Set up"); shown as the link in the hidden-figures line. */
  hiddenLink?: { to: string; label: string };
  /** Negative values turn destructive (DESIGN.md). */
  negative?: boolean;
  /**
   * Definition of the figure. Inside a `FigureScope` it is not drawn on the tile: it is collected into the page's one
   * help control. Outside one it is still the old per-tile "?" (until the page adopts the scope).
   */
  help?: string;
  /** Names this figure in that help list; defaults to `label`. */
  helpLabel?: string;
  /** The tile's ONE caption (short; may wrap to two lines and is never cut — a caption that explains a figure must be readable in full). */
  caption?: string;
  /** Keep the label on one line (a money card's label never wraps). */
  nowrapLabel?: boolean;
  /** Screen-reader text read beside the caption (e.g. the rate's source date); not shown. */
  captionNote?: string;
  /** Show the caption in full, wrapped, instead of one truncated line (a caption that states a fact). */
  captionWrap?: boolean;
  /** @deprecated Use `caption`. */
  vs?: string;
  /** @deprecated A tile has one caption; the text is used as `caption` when none is given. */
  delta?: KPIDelta;
  /** Skeleton while the metric query loads. */
  loading?: boolean;
  /** When true, omits the value (fetch error state); the surrounding block carries the error. */
  error?: boolean;
  /**
   * When set, the tile has a full-surface router `<Link>` doorway (Wave-5 N15).
   * Help remains an independent button above the link, never nested in the anchor.
   */
  to?: string;
  /** Accessible name for the link variant (e.g. "Awaiting your approval: 3 items"). */
  linkLabel?: string;
  /** Test id on the tile root (for AC-tagged smoke assertions). */
  testId?: string;
  /** @deprecated Not drawn: a figure tile is label, value and one caption. */
  ctaLabel?: string;
  className?: string;
}

/** Inside a KPIRow the tiles become the library's stat cards: each its own bordered surface, equal height, caption pinned to a shared foot line. */
/** The tile's one caption: a single truncated line, or (wrap) shown whole. */
/** An equivalent (amount and rate phrase together) never breaks inside. */
const UNBREAKABLE = /(≈ IDR [\d.,]+ \([^)]*\)|≈ IDR [\d.,]+|\([^)]*\))/;
const Caption: React.FC<{ children: string; wrap?: boolean; note?: string; action?: { to: string; label: string } }> = ({ children, wrap, note, action }) => {
  const tail = (
    <>
      {note && <span className="sr-only">{` (${note})`}</span>}
      {action && <>{' · '}<Link to={action.to} className="pointer-events-auto font-medium text-primary-text underline-offset-4 hover:underline">{action.label}</Link></>}
    </>
  );
  return wrap ? (
    // A phone has no hover: a caption that carries a fact is shown whole, never cut to a title.
    // An equivalent (amount and rate phrase together) is one unbreakable unit: a line may break before or after it, never inside it.
    <div className="break-words text-control text-muted-foreground">
      {children.split(UNBREAKABLE).map((part, i) => UNBREAKABLE.test(part) ? <span key={i} className="whitespace-nowrap">{part}</span> : part)}
      {tail}
    </div>
  ) : (
    <div className="truncate text-control text-muted-foreground" title={children}>{children}{tail}</div>
  );
};

/** The tile's caption line under its full-width hairline, pinned to the tile's foot so a band's captions end together. */
const CaptionFoot: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="-mx-4 mt-auto border-t border-border px-4 pt-2.5">{children}</div>
);

/** Inside a row the tile is a framed stat card like its siblings; standalone it keeps the same frame. */
const KPIRowContext = React.createContext<boolean>(false);

export interface KPIRowProps {
  children: React.ReactNode;
  /** Column classes for the band, e.g. `grid-cols-2 min-[900px]:grid-flow-col min-[900px]:auto-cols-fr`. */
  className?: string;
  'aria-label'?: string;
  /** @deprecated Tiles are the library's own framed stat cards now; kept so callers pass it unnoticed. */
  panelInset?: boolean;
}

/**
 * One figure row: the library's stat band — separate bordered tiles, one gutter, equal heights, captions
 * pinned to a shared foot line. A last odd cell spans the row on the two-column phone layout instead of
 * leaving a hole.
 */
export const KPIRow: React.FC<KPIRowProps> = ({ children, className, 'aria-label': ariaLabel }) => (
  <section
    aria-label={ariaLabel}
    className={cn(
      'grid min-w-0 gap-x-[var(--space-panel-gap)] gap-y-4 max-sm:[&>*:last-child:nth-child(odd)]:col-span-full',
      className,
    )}
  >
    <KPIRowContext.Provider value>{children}</KPIRowContext.Provider>
  </section>
);

export function KPITile({
  icon,
  tone,
  label,
  value,
  exactValue,
  unavailableReason,
  negative = false,
  hiddenLink,
  keepWhenUnknown = false,
  help,
  helpLabel,
  caption: captionProp,
  nowrapLabel = false,
  captionNote,
  captionWrap,
  vs,
  delta,
  loading = false,
  error = false,
  to,
  linkLabel,
  testId,
  className,
}: KPITileProps) {
  const { t } = useTranslation();
  const inRow = React.useContext(KPIRowContext);
  const caption = captionProp ?? vs ?? delta?.text;
  const unknownRaw = !loading && !error && (unavailableReason != null || value == null);
  const kept = unknownRaw && keepWhenUnknown;
  const unknown = unknownRaw && !kept;
  const shownValue = kept ? '—' : value;
  const shownReason = kept ? undefined : unavailableReason;
  const hiddenEntry: HiddenFigure[] = unknown
    ? [{ label, reason: unavailableReason ?? '', ...(hiddenLink ? { link: hiddenLink } : {}) }]
    : [];
  const inScope = useFigureReport(hiddenEntry, help && !unknown ? [{ label: helpLabel ?? label, text: help }] : []);
  if (unknown && inScope) return null;
  const isLink = to != null;
  const rootClass = cn(
    'relative flex min-w-0 flex-col gap-2.5 rounded-lg border border-border bg-card px-4 pb-3 pt-4',
    // Hover-lift is an interaction affordance — only a drillable (link) tile gets it,
    // so a plain tile reads as a static surface and never promises a click it can't honor
    // (design-review I1: shared hover lift was a false affordance on plain tiles).
    isLink && 'transition-shadow hover:shadow-[0_2px_10px_hsl(240_6%_10%/0.06)]',
    className
  );

  const head = (
    <div className="flex items-center gap-2">
      {!inRow && <span
        className={cn(
          'grid size-[30px] shrink-0 place-items-center rounded-lg [&_svg]:size-4',
          TONE_CLASS[tone]
        )}
      >
        <Icon name={icon} />
      </span>}
      <span className={cn('text-control font-medium text-foreground', nowrapLabel ? 'whitespace-nowrap' : 'break-words')}>{label}</span>
      {/* Legacy: outside a FigureScope the help stays a per-tile "?" until the page adopts the scope. */}
      {help && !inScope && (
        <Tooltip content={help} title={helpLabel}>
          <button
            type="button"
            aria-label={helpLabel ? `${helpLabel}: ${label}` : t('dashboard.kpi.helpLabel', 'Help: {{label}}', { label })}
            className="touch-target pointer-events-auto relative z-10 ml-auto grid size-[15px] cursor-help place-items-center text-muted-foreground [&_svg]:size-3.5"
          >
            <Icon name="help" />
          </button>
        </Tooltip>
      )}
    </div>
  );

  // Linked tiles retain one full-surface navigation target. Presentation sits
  // outside the link so the help button is an independent, accessible control.
  if (isLink) {
    return (
      <div data-testid={testId} className={rootClass}>
        <Link
          to={to}
          aria-label={linkLabel ?? label}
          className={cn('absolute inset-0 z-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring', inRow ? 'focus-visible:-outline-offset-2' : 'rounded-lg focus-visible:outline-offset-2')}
        />
        <div className="relative z-10 flex min-w-0 flex-1 flex-col pointer-events-none">
          {head}
          {loading && !error ? (
            <div data-testid="kpi-skeleton" className="skel h-9 w-2/3" />
          ) : error ? null : (
            <div
              className={cn(
                FIGURE_LINE_CLASS,
                'text-metric font-semibold tracking-[-0.02em]',
                negative ? 'text-destructive' : 'text-foreground'
              )}
            >
              <FigureContent value={shownValue} exactValue={exactValue} unavailableReason={shownReason} />
            </div>
          )}
          {caption && !error && <CaptionFoot><Caption wrap={captionWrap} note={captionNote} action={kept ? hiddenLink : undefined}>{caption}</Caption></CaptionFoot>}
        </div>
      </div>
    );
  }

  return (
    <div data-testid={testId} className={rootClass}>
      {head}

      {loading && !error ? (
        <div data-testid="kpi-skeleton" className="skel h-9 w-2/3" />
      ) : error ? null : (
        <div
          className={cn(
            FIGURE_LINE_CLASS,
                'text-metric font-semibold tracking-[-0.02em]',
            negative ? 'text-destructive' : 'text-foreground'
          )}
        >
          <FigureContent value={shownValue} exactValue={exactValue} unavailableReason={shownReason} />
        </div>
      )}

      {caption && !error && <CaptionFoot><Caption wrap={captionWrap} note={captionNote} action={kept ? hiddenLink : undefined}>{caption}</Caption></CaptionFoot>}
    </div>
  );
}

/**
 * A tile whose figure failed to load: its label, one line (warning icon, message, Retry) in the figure's place and
 * the caption line held, so the strip keeps its shape. The same message pattern as a failed panel.
 */
export function KPITileError({ label, caption, onRetry, testId }: { label: string; caption?: string; onRetry: () => void; testId?: string }) {
  const { t } = useTranslation('dashboard');
  // The same quiet error line as every other failed panel on the screen (icon, message, Retry inline after it).
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col rounded-lg border border-border bg-card px-4 pb-3 pt-4">
      <span className="break-words text-control font-medium text-foreground">{label}</span>
      <ListState variant="error" quiet title={t('home.figureError', "Couldn't load")} onRetry={onRetry} />
      {caption !== undefined && (
        <CaptionFoot><span aria-hidden className="text-control text-muted-foreground">{caption || '\u00a0'}</span></CaptionFoot>
      )}
    </div>
  );
}
