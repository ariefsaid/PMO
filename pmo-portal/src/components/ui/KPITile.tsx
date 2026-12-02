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
/** A stat tile's solid icon tile (the vendored library's stat card): a filled square, the icon in white. */
const SOLID_TONE_CLASS: Record<KPITone, string> = {
  blue: 'bg-[hsl(var(--chart-1))] text-white',
  violet: 'bg-[hsl(var(--chart-4))] text-white',
  amber: 'bg-warning text-card',
  red: 'bg-destructive text-card',
  green: 'bg-success text-card',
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

/** Inside a KPIRow the tiles become cells of one joined strip: no own frame, no decorative icon tile. */
/** The tile's one caption: a single truncated line, or (wrap) shown whole. */
const UNBREAKABLE = /(≈ IDR [\d.,]+ \([^)]*\)|≈ IDR [\d.,]+|\([^)]*\))/;
const Caption: React.FC<{ children: string; wrap?: boolean; chip?: boolean; note?: string; action?: { to: string; label: string } }> = ({ children, wrap, chip, note, action }) => {
  const tail = (
    <>
      {note && <span className="sr-only">{` (${note})`}</span>}
      {action && <>{' · '}<Link to={action.to} className="pointer-events-auto font-medium text-primary-text underline-offset-4 hover:underline">{action.label}</Link></>}
    </>
  );
  // In a stat tile the context figure is a quiet chip under the value, as in the vendored library's stat cards.
  if (chip) return (
    <div className="mt-auto min-w-0">
      <span className="inline-flex max-w-full items-center rounded-md border border-border bg-muted px-2 py-1 text-control leading-5 text-muted-foreground">
        <span className={wrap ? "break-words" : "truncate"} title={wrap ? undefined : children}>{children}</span>{tail}
      </span>
    </div>
  );
  return wrap ? (
    // A phone has no hover: a caption that carries a fact is shown whole, never cut to a title.
    // An equivalent (amount and rate phrase together) is one unbreakable unit: a line may break before or after it, never inside it.
    <div className="mt-auto break-words text-control text-muted-foreground">
      {children.split(UNBREAKABLE).map((part, i) => UNBREAKABLE.test(part) ? <span key={i} className="whitespace-nowrap">{part}</span> : part)}
      {tail}
    </div>
  ) : (
    <div className="mt-auto truncate text-control text-muted-foreground" title={children}>{children}{tail}</div>
  );
};

/**
 * Inside a row: 'tile' (its own 16px inset), 'panel' (the panels' inset, figures on shared rows) or 'well' (each tile
 * its own framed card inside the row's tinted well, with its icon tile; figures still on shared rows).
 */
const KPIRowContext = React.createContext<false | 'tile' | 'panel' | 'well'>(false);
/** A tile in a panel-inset row lays label, figure and caption on the row's shared lines from 900px up. */
export const PANEL_TILE_LINES = 'min-[900px]:row-span-3 min-[900px]:grid min-[900px]:grid-rows-subgrid min-[900px]:gap-y-2.5';

export interface KPIRowProps {
  children: React.ReactNode;
  /** Column classes for the strip, e.g. `grid-cols-2 lg:grid-cols-4`. */
  className?: string;
  'aria-label'?: string;
  /**
   * Tiles take the panels' inset, so a strip above panels shares their left edge; from 900px each tile's label,
   * figure and caption sit on lines shared across the row (a label that wraps never drops its figure).
   */
  panelInset?: boolean;
  /**
   * The strip's columns, chosen by tile count so a page never sets them:
   *   'band'  — two per row on a phone; one row from 900px; five tiles sit three over two until 1280px.
   *   'pairs' — two per row at every width.
   */
  layout?: 'band' | 'pairs';
  /**
   * 'joined' (default): one frame split by hairlines. 'well': a tinted well holding each tile as its own small card
   * (icon tile, quiet label, figure, context line), so the figures read as one group. Implies the panel inset.
   */
  variant?: 'joined' | 'well';
}

const FIVE_UP = 'min-[900px]:max-[1279px]:grid-cols-6 min-[900px]:max-[1279px]:[&>*]:col-span-2 min-[900px]:max-[1279px]:[&>*:nth-child(n+4)]:col-span-3 min-[1280px]:grid-flow-col min-[1280px]:auto-cols-fr';
function layoutClass(layout: KPIRowProps['layout'], count: number) {
  if (layout === 'pairs') return 'grid-cols-2 [&>*:last-child:nth-child(odd)]:col-span-2';
  if (layout === 'band') return cn('grid-cols-2 max-[899px]:[&>*:last-child:nth-child(odd)]:col-span-2', count >= 5 ? FIVE_UP : 'min-[900px]:grid-flow-col min-[900px]:auto-cols-fr');
  return undefined;
}

/**
 * One figure row: tiles share a single bordered frame split by hairlines (the procurement summary strip),
 * so a row of figures reads as one group rather than a grid of identical cards. A last odd cell spans the
 * row on the two-column phone layout instead of leaving a grey hole.
 */
export const KPIRow: React.FC<KPIRowProps> = ({ children, className, 'aria-label': ariaLabel, panelInset = false, layout, variant = 'joined' }) => {
  const well = variant === 'well';
  return (
    <section
      aria-label={ariaLabel}
      className={cn(
        'grid min-w-0 max-sm:[&>*:last-child:nth-child(odd)]:col-span-full',
        well ? 'gap-[var(--space-panel-gap)]' : 'gap-px overflow-hidden rounded-lg border border-border bg-border [&>*]:bg-card',
        (panelInset || well) && 'min-[900px]:grid-rows-[auto_auto_auto]',
        layoutClass(layout, React.Children.toArray(children).length),
        className,
      )}
    >
      <KPIRowContext.Provider value={well ? 'well' : panelInset ? 'panel' : 'tile'}>{children}</KPIRowContext.Provider>
    </section>
  );
};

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
  const row = React.useContext(KPIRowContext);
  const inRow = row !== false;
  const well = row === 'well';
  // Label, figure and caption on the row's shared lines (a wrapped label never drops its figure).
  const lines = row === 'panel' || well;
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
    'relative flex min-w-0 flex-col gap-2.5 bg-card pb-3.5 pt-4',
    row === 'well' && 'gap-2 pb-4',
    lines ? cn('px-[var(--panel-inset)]', PANEL_TILE_LINES) : 'px-4',
    !inRow && 'rounded-lg border border-border',
    well && 'rounded-[var(--panel-radius)] border border-[hsl(var(--panel-border))]',
    // Hover-lift is an interaction affordance — only a drillable (link) tile gets it,
    // so a plain tile reads as a static surface and never promises a click it can't honor
    // (design-review I1: shared hover lift was a false affordance on plain tiles).
    isLink && (inRow ? cn('transition-colors', well ? 'hover:bg-surface-hover' : 'hover:bg-accent/60') : 'transition-shadow hover:shadow-[0_2px_10px_hsl(240_6%_10%/0.06)]'),
    className
  );

  const head = (
    // In a panel-inset row a one-line label starts level with a wrapped neighbour's first line.
    <div className={cn('flex items-center gap-2', inRow && !well && 'min-h-10 items-start', well && 'gap-3', lines && 'min-[900px]:self-start')}>
      {(!inRow || well) && <span
        className={cn(
          'grid shrink-0 place-items-center [&_svg]:size-4',
          // In a well on a phone the label takes the tile's whole width (a long label beside the icon ran to three lines).
          well ? 'size-9 rounded-lg max-sm:hidden [&_svg]:size-[18px]' : 'size-[30px] rounded-lg',
          well ? SOLID_TONE_CLASS[tone] : TONE_CLASS[tone]
        )}
      >
        <Icon name={icon} />
      </span>}
      {/* In a well on a phone the shared row lines are off, so the label holds two lines: figures of a pair stay level. */}
      <span className={cn('text-control', well ? 'text-muted-foreground max-[899px]:min-h-[2lh]' : 'font-medium text-foreground', nowrapLabel ? 'whitespace-nowrap' : 'break-words')}>{label}</span>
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
          className={cn('absolute inset-0 z-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring', inRow ? 'focus-visible:-outline-offset-2' : 'rounded-lg focus-visible:outline-offset-2', well && 'rounded-[var(--panel-radius)]')}
        />
        <div className={cn('relative z-10 flex min-w-0 flex-1 flex-col gap-2.5 pointer-events-none', lines && PANEL_TILE_LINES)}>
          {head}
          {loading && !error ? (
            <div data-testid="kpi-skeleton" className="skel h-9 w-2/3" />
          ) : error ? null : (
            <div
              className={cn(
                FIGURE_LINE_CLASS,
                well ? 'text-page font-semibold tracking-[-0.02em]' : 'text-metric font-semibold tracking-[-0.02em]',
                negative ? 'text-destructive' : 'text-foreground'
              )}
            >
              <FigureContent value={shownValue} exactValue={exactValue} unavailableReason={shownReason} />
            </div>
          )}
          {caption && !error && <Caption chip={well} wrap={captionWrap} note={captionNote} action={kept ? hiddenLink : undefined}>{caption}</Caption>}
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
                well ? 'text-page font-semibold tracking-[-0.02em]' : 'text-metric font-semibold tracking-[-0.02em]',
            negative ? 'text-destructive' : 'text-foreground'
          )}
        >
          <FigureContent value={shownValue} exactValue={exactValue} unavailableReason={shownReason} />
        </div>
      )}

      {caption && !error && <Caption chip={well} wrap={captionWrap} note={captionNote} action={kept ? hiddenLink : undefined}>{caption}</Caption>}
    </div>
  );
}

/**
 * A tile whose figure failed to load: its label, one line (warning icon, message, Retry) in the figure's place and
 * the caption line held, so the strip keeps its shape. The same message pattern as a failed panel.
 */
export function KPITileError({ label, caption, onRetry, testId }: { label: string; caption?: string; onRetry: () => void; testId?: string }) {
  const { t } = useTranslation('dashboard');
  const row = React.useContext(KPIRowContext);
  // The same quiet error line as every other failed panel on the screen (icon, message, Retry inline after it).
  return (
    <div data-testid={testId} className={cn('flex min-w-0 flex-col gap-2.5 bg-card pb-3.5 pt-4', row === 'panel' || row === 'well' ? cn('px-[var(--panel-inset)]', PANEL_TILE_LINES) : 'px-4', row === 'well' && 'rounded-[var(--panel-radius)] border border-[hsl(var(--panel-border))]')}>
      <span className="break-words text-control font-medium text-foreground min-[900px]:self-start">{label}</span>
      <ListState variant="error" quiet title={t('home.figureError', "Couldn't load")} onRetry={onRetry} />
      {caption !== undefined && <span aria-hidden className="mt-auto text-control text-muted-foreground">{caption || '\u00a0'}</span>}
    </div>
  );
}
