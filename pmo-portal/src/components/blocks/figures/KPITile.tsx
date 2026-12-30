import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from './cn';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { FigureContent, FIGURE_LINE_CLASS } from './FigureContent';
import { Figure } from './Figure';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { Button } from '@/src/components/blocks/ActionButton';
import { READ_TIMEOUT_MS } from '@/src/lib/supabase/readTimeoutFetch';
import { fillCopy, loadingCopy } from '@/src/lib/i18n/loading';
import { useSlowAfter } from '@/src/lib/ui/useSlowAfter';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { HelpPopover } from '@/src/components/blocks/HelpPopover';
import { useFigureReport, type HiddenFigure } from './useFigureScope';
import type { KPITone } from './KPITile.types';
import { FIGURE_TONE, type Tone } from '@/src/components/blocks/tone';
import { ProgressBar, type ProgressTone } from './ProgressBar';
import { ICON_TONE } from './iconTone';
import { LIST_BAND_CLASS, LIST_BAND_CELL_CLASS, LIST_BAND_VALUE_CLASS } from '@/src/components/templates/ListFigureBand';
import { DASHBOARD_TILE_ROW_CLASS, dashboardStripSizeClass } from '@/src/components/templates/DashboardPage';

// Re-exported (not duplicated) from the pure sibling file (see KPITile.types.ts doc comment) —
// still the single source of truth `registry.ts`'s `satisfies` drift guard relies on.
export type { KPITone };

/** Subtle surfaces and solid icon fills use the figure roles for each tone. */
const TONE_ROLE: Record<KPITone, Tone> = {
  blue: 'info', violet: 'accent', amber: 'warning', red: 'danger', green: 'positive',
};
/** A tile that waits on the person takes its state's soft tint and a thin border of the same hue. */
const TINT_LINE: Record<Tone, string> = {
  neutral: 'border-hl-badge-neutral-line', positive: 'border-hl-badge-positive-line', warning: 'border-hl-badge-warning-line',
  danger: 'border-hl-badge-danger-line', info: 'border-hl-badge-info-line', accent: 'border-hl-badge-accent-line',
};
const PROGRESS_TONE: Record<KPITone, ProgressTone> = {
  blue: 'primary', violet: 'primary', amber: 'warning', red: 'destructive', green: 'success',
};

export interface KPIDelta {
  dir: 'up' | 'down' | 'neutral';
  text: string;
}

export interface KPITileProps {
  icon?: IconName;
  tone: KPITone;
  label: string;
  /** Short context shown below the label. */
  sublabel?: string;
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
   * Keep an unknown figure on its own card: it reads `—` with the caption "Unknown", and names itself, its reason
   * (`unavailableReason`) and its fix (`hiddenLink`) in the page's one figures line. Longer detail belongs in `help`.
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
  /** Additional supporting content or an independent action beneath the figure. */
  footerContent?: React.ReactNode;
  /** Keep the label on one line (a money card's label never wraps). */
  nowrapLabel?: boolean;
  /** Screen-reader text read beside the caption (e.g. the rate's source date); not shown. */
  captionNote?: string;
  /** Retained for callers; footer captions now always wrap so facts remain visible. */
  captionWrap?: boolean;
  /** @deprecated Use `caption`. */
  vs?: string;
  /** Comparison shown beside the figure, coloured by direction. */
  delta?: KPIDelta;
  /** The approved dashboard card: the trend sits beside the value and the caption has no rule above it, so the card stays near 140px. */
  compact?: boolean;
  /** Historical values and supporting facts, when supplied by the caller. */
  trend?: number[];
  trendLabel?: string;
  facts?: Array<{ label: string; value: React.ReactNode }>;
  /** Use the tone's subtle surface. */
  tint?: boolean;
  /** Optional progress and its short caption for a tinted tile. */
  progress?: { value: number; caption: string };
  /** Skeleton while the metric query loads. */
  loading?: boolean;
  /** When true, omits the value (fetch error state). With `onRetry` the tile shows the failed value slot ("Could not be loaded" and Retry) in its own frame. */
  error?: boolean;
  /** Retry for the failed value slot (`error`). The tile keeps its icon, label and caption line. */
  onRetry?: () => void;
  /** The failed read is running again: the message stays and the button shows the spinner. */
  retrying?: boolean;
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

/** The tile's caption, including any screen-reader note and action. */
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
    <div className="mt-auto break-words text-label text-muted-foreground">
      {children.split(UNBREAKABLE).map((part, i) => UNBREAKABLE.test(part) ? <span key={i} className="whitespace-nowrap">{part}</span> : part)}
      {tail}
    </div>
  ) : (
    <div className="mt-auto truncate text-label text-muted-foreground" title={children}>{children}{tail}</div>
  );
};

/** Inside a row: 'tile' (its own 16px inset) or 'panel' (the panels' inset, figures on shared rows). */
const KPIRowContext = React.createContext<false | 'tile' | 'panel' | 'band'>(false);
const StackCaptionsContext = React.createContext(false);
/** True in a dashboard row of two or more tiles: on a phone they share one line for labels, one for figures, one for captions. */
const SharedLinesContext = React.createContext(false);
const PHONE_SHARED_LINES = 'max-[639px]:row-span-3 max-[639px]:grid max-[639px]:grid-rows-subgrid';
/** A tile in a panel-inset row lays label, figure and caption on the row's shared lines from 900px up. */
export const PANEL_TILE_LINES = 'min-[900px]:row-span-3 min-[900px]:grid min-[900px]:grid-rows-subgrid min-[900px]:gap-y-1.5';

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
  /** Compact figure band joined to a list. */
  band?: boolean;
  /** Give a standalone band its own outer frame. */
  framed?: boolean;
  /** Place captions and footer content beneath band values rather than beside them. */
  stackCaptions?: boolean;
  /** Size dashboard tiles for the number of figures that are visible. */
  dashboardCount?: number;
}

/**
 * One figure row: tiles share a single bordered frame split by hairlines (the procurement summary strip),
 * so a row of figures reads as one group rather than a grid of identical cards. A last odd cell spans the
 * row on the two-column phone layout instead of leaving a grey hole.
 */
export const KPIRow: React.FC<KPIRowProps> = ({ children, className, 'aria-label': ariaLabel, panelInset = false, band = false, framed = false, stackCaptions = false, dashboardCount }) => (
  <section
    aria-label={ariaLabel}
    tabIndex={band ? 0 : undefined}
    className={cn(
      band ? LIST_BAND_CLASS : cn('grid min-w-0 items-stretch', dashboardCount === undefined && 'gap-4 max-sm:[&>*:last-child:nth-child(odd)]:col-span-full'),
      band && framed && 'rounded-lg border border-border',
      dashboardCount !== undefined && DASHBOARD_TILE_ROW_CLASS,
      dashboardCount !== undefined && dashboardStripSizeClass(dashboardCount),
      className,
    )}
  >
    <KPIRowContext.Provider value={band ? 'band' : panelInset ? 'panel' : 'tile'}><StackCaptionsContext.Provider value={stackCaptions}><SharedLinesContext.Provider value={panelInset && (dashboardCount ?? 0) > 1}>{children}</SharedLinesContext.Provider></StackCaptionsContext.Provider></KPIRowContext.Provider>
  </section>
);

export function KPITile({
  icon,
  tone,
  label,
  sublabel,
  value,
  exactValue,
  unavailableReason,
  negative = false,
  hiddenLink,
  keepWhenUnknown = false,
  help,
  helpLabel,
  caption: captionProp,
  footerContent,
  captionWrap,
  nowrapLabel = false,
  captionNote,
  vs,
  delta,
  trend,
  trendLabel,
  compact = false,
  facts,
  tint = false,
  progress,
  loading: loadingProp = false,
  error: errorProp = false,
  onRetry,
  retrying: retryingProp = false,
  to,
  linkLabel,
  testId,
  className,
}: KPITileProps) {
  const { t, i18n } = useTranslation();
  // A tile that failed before it loaded keeps its failed value slot, marked as retrying, while Retry re-reads.
  const held = useHeldFailure(errorProp && Boolean(onRetry), loadingProp);
  const loading = held.pending;
  const error = errorProp || held.failed;
  const retrying = retryingProp || held.retrying;
  const slowLoading = useSlowAfter(loading && !error);
  const row = React.useContext(KPIRowContext);
  const stackCaptions = React.useContext(StackCaptionsContext);
  const sharedLines = React.useContext(SharedLinesContext);
  const inRow = row !== false;
  const unknownRaw = !loading && !error && (unavailableReason != null || value == null);
  const kept = unknownRaw && keepWhenUnknown;
  // An unknown figure's one caption says so; it never keeps a basis caption that belongs to a value.
  // A tile still loading after five seconds names itself in its caption line.
  const caption = slowLoading ? fillCopy(loadingCopy(i18n.language).sectionSlowNamed, { section: label }) : kept ? t('status:figures.unknownCaption', 'Unknown') : captionProp ?? vs;
  const unknown = unknownRaw && !kept;
  const shownValue = kept ? '—' : value;
  const shownReason = kept ? undefined : unavailableReason;
  // A kept unknown figure stays on its tile as "—" and still names itself, its reason and its fix in the page's one line.
  const hiddenEntry: HiddenFigure[] = unknown || (kept && unavailableReason)
    ? [{ label, reason: unavailableReason ?? '', ...(hiddenLink ? { link: hiddenLink } : {}), ...(kept ? { unknown: true } : {}) }]
    : [];
  const inScope = useFigureReport(hiddenEntry, help && !unknown ? [{ label: helpLabel ?? label, text: help }] : []);
  if (unknown && inScope) return null;
  if (error && onRetry) {
    return <KPITileError testId={testId} icon={icon} tone={tone} label={label} sublabel={sublabel} caption={caption} onRetry={onRetry} retrying={retrying} to={to} linkLabel={linkLabel} className={className} />;
  }
  const isLink = to != null;
  const rootClass = cn(
    row === 'band' ? cn(LIST_BAND_CELL_CLASS, icon && 'pl-12') : cn(
      'relative flex min-w-0 flex-col',
      'h-full gap-2 rounded-card border p-4',
      tint ? cn(FIGURE_TONE[TONE_ROLE[tone]], TINT_LINE[TONE_ROLE[tone]]) : 'border-border bg-card',
    ),
    sharedLines && PHONE_SHARED_LINES,
    // Hover-lift is an interaction affordance — only a drillable (link) tile gets it,
    // so a plain tile reads as a static surface and never promises a click it can't honor
    // (design-review I1: shared hover lift was a false affordance on plain tiles).
    // The press follows the tile's own link, so its help control does not move the tile.
    isLink && 'transition-[background-color,box-shadow,scale] hover:bg-accent/60 has-[>a:active]:scale-[0.98] motion-reduce:has-[>a:active]:scale-100',
    className
  );

  const head = (
    // In a panel-inset row a one-line label starts level with a wrapped neighbour's first line.
    <div className={cn('flex items-center gap-2', icon && row !== 'band' && 'min-h-8 items-start min-[900px]:min-h-10', icon && sharedLines && 'min-[640px]:min-h-9', row === 'panel' && 'min-[900px]:self-start')}>
      {icon && <span aria-hidden
        className={cn(
          'grid shrink-0 place-items-center rounded-md text-card [&_svg]:size-4',
          row === 'band' ? 'absolute left-3 top-1/2 size-7 -translate-y-1/2' : 'size-8',
          ICON_TONE[TONE_ROLE[tone]]
        )}
      >
        <Icon name={icon} />
      </span>}
      <span className="min-w-0"><span className={cn('block', row === 'band' ? 'text-label font-normal text-muted-foreground' : 'text-control font-semibold text-foreground', nowrapLabel ? 'whitespace-nowrap' : 'break-words')}>{label}</span>{sublabel && <span className="block text-label text-muted-foreground">{sublabel}</span>}</span>
      {/* Legacy: outside a FigureScope the help stays a per-tile "?" until the page adopts the scope. */}
      {help && !inScope && (
        <HelpPopover subject={label} ariaLabel={helpLabel ? `${helpLabel}: ${label}` : t('dashboard.kpi.helpLabel', 'Help: {{label}}', { label })} className="pointer-events-auto relative z-10 ml-auto">{helpLabel && <strong className="mb-1 block">{helpLabel}</strong>}{help}</HelpPopover>
      )}
    </div>
  );

  const figure = loading && !error ? (
    <Skeleton data-testid="kpi-skeleton" className="h-7 w-2/3" />
  ) : error ? null : (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
      <div className={cn(FIGURE_LINE_CLASS, negative ? 'text-destructive' : 'text-foreground')}>
        {row === 'band' ? <span className={LIST_BAND_VALUE_CLASS}><FigureContent value={shownValue} exactValue={exactValue} unavailableReason={shownReason} /></span> : <Figure tier="tile" className={negative ? 'text-destructive' : undefined}><FigureContent value={shownValue} exactValue={exactValue} unavailableReason={shownReason} /></Figure>}
      </div>
      {delta && !unknownRaw && <span className={cn('rounded border border-border px-1.5 py-0.5 text-label', delta.dir === 'up' ? 'bg-hl-badge-positive text-success-text' : delta.dir === 'down' ? 'bg-hl-badge-danger text-destructive-text' : 'bg-muted text-muted-foreground')}>{delta.text}</span>}
    </div>
  );
  const progressLine = row !== 'band' && tint && progress && !loading && !error && !unknownRaw && (
    <div className="mt-auto flex min-w-0 flex-col gap-1">
      <ProgressBar value={progress.value} tone={PROGRESS_TONE[tone]} widthless className="w-full" aria-label={progress.caption} />
      <span className="text-label text-muted-foreground">{progress.caption}</span>
    </div>
  );
  const captionLine = caption && !error && <Caption wrap={captionWrap || row === 'band'} note={captionNote} action={kept && !inScope ? hiddenLink : undefined}>{caption}</Caption>;
  const trendLine = trend && trend.length > 1 && trend.every(Number.isFinite) && !loading && !error && !unknownRaw ? (() => {
    const min = Math.min(...trend);
    const range = Math.max(...trend) - min || 1;
    const points = trend.map((v, i) => `${(i / (trend.length - 1)) * 100},${18 - ((v - min) / range) * 16}`).join(' ');
    return <svg role={trendLabel ? 'img' : undefined} aria-label={trendLabel} aria-hidden={trendLabel ? undefined : true} viewBox="0 0 100 20" preserveAspectRatio="none" className={cn('h-6 text-primary', compact ? 'w-16 flex-none max-sm:hidden' : 'w-full')}><polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" /></svg>;
  })() : null;
  const valueLine = row === 'band'
    ? <><div data-band-value-line tabIndex={0} className="flex min-w-0 items-baseline gap-x-2 overflow-x-auto whitespace-nowrap max-sm:flex-col max-sm:items-start max-sm:gap-y-0.5">{figure}{!stackCaptions && captionLine}{progress && !loading && !error && !unknownRaw && <span className="text-label text-muted-foreground">{progress.caption}</span>}{!stackCaptions && footerContent}</div>{stackCaptions && captionLine}{stackCaptions && footerContent && <div className="min-w-0">{footerContent}</div>}</>
    : <div data-kpi-figure className="flex flex-1 flex-col gap-2">{compact && trendLine ? <div className="flex items-end justify-between gap-2">{figure}{trendLine}</div> : <>{figure}{trendLine}</>}{progressLine}</div>;
  const footer = row !== 'band' && ((caption && !error) || (facts && facts.length > 0) || footerContent) && <div data-kpi-footer className={cn('grid grid-cols-2 gap-2 text-label text-muted-foreground', !compact && 'border-t border-border pt-2')}>
    {facts?.map((fact, index) => <div key={index}>{fact.label}{fact.label && ' '}<span className="font-medium text-foreground">{fact.value}</span></div>)}
    {caption && !error && <div className={facts?.length ? undefined : 'col-span-2'}><Caption wrap note={captionNote} action={kept && !inScope ? hiddenLink : undefined}>{caption}</Caption></div>}
    {footerContent && <div className="col-span-2">{footerContent}</div>}
  </div>;

  // Linked tiles retain one full-surface navigation target. Presentation sits
  // outside the link so the help button is an independent, accessible control.
  if (isLink) {
    return (
      <div data-kpi-tile data-testid={testId} className={rootClass}>
        <Link
          to={to}
          aria-label={linkLabel ?? label}
          className={cn('absolute inset-0 z-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring', inRow ? 'focus-visible:-outline-offset-2' : 'rounded-lg focus-visible:outline-offset-2')}
        />
        <div className={cn('relative z-10 flex min-w-0 flex-1 flex-col gap-2 pointer-events-none', sharedLines && PHONE_SHARED_LINES)}>
          {head}
          {valueLine}
          {footer}
        </div>
      </div>
    );
  }

  return (
    <div data-kpi-tile data-testid={testId} className={rootClass}>
      {head}

      {valueLine}
      {footer}
    </div>
  );
}

/**
 * A tile whose figure failed to load. It keeps its icon, label and caption line, so the strip keeps its shape. The
 * value slot holds the failure ("Could not be loaded") and Retry, never a number.
 */
export function KPITileError({ icon, tone = 'blue', label, sublabel, caption, onRetry, retrying = false, cause = 'error', timeoutSeconds, testId, to, linkLabel, className }: {
  icon?: IconName;
  tone?: KPITone;
  label: string;
  sublabel?: string;
  caption?: string;
  onRetry: () => void;
  retrying?: boolean;
  cause?: 'error' | 'timeout';
  timeoutSeconds?: number;
  testId?: string;
  /** The destination the healthy tile opens; a failed tile keeps it on its label. */
  to?: string;
  linkLabel?: string;
  /** Extra classes on the tile, e.g. the loaded height the failed tile shares. */
  className?: string;
}) {
  const { t, ready, i18n } = useTranslation(undefined, { useSuspense: false });
  const copy = loadingCopy(ready ? i18n.language : undefined);
  const row = React.useContext(KPIRowContext);
  const sharedLines = React.useContext(SharedLinesContext);
  const failure = cause === 'timeout' ? fillCopy(copy.valueTimeout, { seconds: timeoutSeconds ?? READ_TIMEOUT_MS / 1000 }) : copy.valueFailed;
  const retryLabel = ready ? t('ui.listState.retry', 'Retry') : 'Retry';
  return (
    <div
      data-kpi-tile
      data-testid={testId}
      role={retrying ? 'status' : 'alert'}
      className={cn('flex h-full min-w-0 flex-col gap-3 rounded-card border border-border bg-card p-4', row === 'panel' && 'min-[900px]:row-span-3', sharedLines && PHONE_SHARED_LINES, className)}
    >
      <div className={cn('flex items-center gap-2', icon && sharedLines && 'min-h-9 max-[639px]:items-start')}>
        {icon && (
          <span aria-hidden className={cn('grid size-8 shrink-0 place-items-center rounded-md text-card [&_svg]:size-4', ICON_TONE[TONE_ROLE[tone]])}>
            <Icon name={icon} />
          </span>
        )}
        <span className="min-w-0"><span className="block break-words text-control font-semibold text-foreground">{to ? <Link to={to} aria-label={linkLabel ?? label} className="hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{label}</Link> : label}</span>{sublabel && <span className="block text-label text-muted-foreground">{sublabel}</span>}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex items-center gap-2 text-control text-foreground"><Icon name="alert" aria-hidden className="size-5 shrink-0 text-destructive" />{failure}</span>
        <Button variant="outline" size="sm" aria-disabled={retrying || undefined} onClick={retrying ? undefined : onRetry} className="max-sm:min-h-11 pointer-coarse:min-h-11">
          <Icon name="refresh" aria-hidden className={cn('size-4', retrying && 'animate-spin')} />
          {retrying ? copy.retrying : retryLabel}
        </Button>
      </div>
      {/* The caption line keeps its place and stays blank: a caption could carry a stale fact about a read that failed. */}
      {caption !== undefined && <span aria-hidden className="mt-auto border-t border-border pt-2 text-label text-muted-foreground">{'\u00a0'}</span>}
    </div>
  );
}
