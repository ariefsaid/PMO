import { READ_TIMEOUT_MS } from '@/src/lib/supabase/readTimeoutFetch';
import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/components/shadcn/cn';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { Button, type ButtonVariant } from '@/src/components/blocks/ActionButton';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { ReasonLine } from '@/src/components/blocks/ReasonLine';
import { InsideListCard } from './insideListCard';
import { EmptyCreateContext } from './emptyCreate';
import { fillCopy, loadingCopy } from '@/src/lib/i18n/loading';
import { useOfflineFrame } from '@/src/auth/offlineFrame';

/** A compact empty message inside an existing activity panel. */
export const InlineEmptyState: React.FC<React.HTMLAttributes<HTMLParagraphElement>> = ({ className, ...props }) => (
  <p className={cn('rounded-lg border border-border bg-muted/30 px-4 py-6 text-center text-control text-muted-foreground', className)} {...props} />
);

/** The empty-state icon, by the app's icon names (the Icon block keeps the app's own geometry). */
export type ListStateIcon = IconName;

/** The action button looks: the app button's variants. */
export type ListStateActionVariant = ButtonVariant;

export interface ActionSpec {
  label: string;
  onClick: () => void;
  loading?: boolean;
  /** Empty only: the list's own create action. The `ListPage` header hides its copy while this one is on screen. Set it
   *  only when the list is truly empty (no rows and no filter or search). */
  create?: boolean;
  /** The `data-list-return-focus` key of this button, for a create form that opens on its own page. */
  returnFocus?: string;
}

/** Loading silhouettes shaped like the content they stand in for. */
export type SkeletonShape = 'lines' | 'table' | 'cards' | 'detail' | 'chart' | 'rows' | 'items' | 'figure' | 'bars';

/** A loading silhouette: its shape, row count and least height. */
export interface SkeletonSpec { shape: SkeletonShape; rows?: number; columns?: number; minHeight?: number }

interface ListStateBaseProps {
  /** Table footer alignment that keeps the continuation action in the familiar centered position. */
  partialLayout?: 'row' | 'centeredAction';
  /** Empty/error heading. */
  title?: string;
  /** Render the empty-state title as the page's h1 (a whole-page state such as no access). */
  titleAsPageHeading?: boolean;
  /** Empty/error supporting copy (≤44ch). String or ReactNode (e.g. a Link). */
  sub?: React.ReactNode;
  /** Empty-state icon (defaults to `inbox`). */
  icon?: ListStateIcon;
  /** Empty-state populating action (empty-states guideline). */
  action?: ActionSpec;
  /** Use an outline action when the page around it already carries a filled one. */
  actionVariant?: ListStateActionVariant;
  /** Override the retry label for the current locale. */
  retryLabel?: string;
  /** Put a loading silhouette in the standard card frame, or a compact queue frame. */
  framed?: boolean | 'compact';
  /** Keep an existing test identifier on the loading frame. */
  frameTestId?: string;
  /** Number of skeleton rows for the loading variant. */
  rows?: number;
  /** Loading silhouette: match the page/section it stands in for (defaults to plain lines). */
  shape?: SkeletonShape;
  /** Column count for the `table` silhouette. */
  columns?: number;
  /** Error: one quiet line under a panel's heading (warning icon, message, Retry text button), no tinted box.
   *  Empty: one line inside a panel section (what is absent, its fix; no icon), on the section's left edge, no tall well. */
  quiet?: boolean;
  /** Loading only (older callers): the body's least height in pixels. New sections use `holdClass`. */
  minHeight?: number;
  /** The section's loaded height as CSS classes (responsive where the width changes it), e.g. `min-h-24 max-[899px]:min-h-48`.
   *  The loading and failed states both take it, so the page does not jump between them. */
  holdClass?: string;
  /** Names the section this state stands in for. A failed section reads "{section} could not be loaded." and a
   *  slow one reads "Still loading {section}…". */
  section?: string;
  /** Error only: why the read failed. `timeout` names the time limit; the default is a connection or server fault. */
  cause?: 'error' | 'timeout';
  /** Error only: the time limit, in seconds, for the `timeout` cause. The speed epic sets the value. */
  timeoutSeconds?: number;
  /** Screen-reader loading copy (page/section loads keep their own wording). */
  loadingLabel?: string;
  /** Loading only: false when the read behind this placeholder has not started (a disabled section), so it is not
   *  busy and never shows the slow-wait copy. */
  waiting?: boolean;
  /** Loading only: names the pending read. A new value starts the five-second wait again. */
  readKey?: string;
  /** Use a semantic status region for loading surfaces that previously announced with role=status. */
  loadingRole?: 'status';
  /** Preserve an explicit accessible name for a status loading region. */
  loadingAriaLabel?: string;
  className?: string;
  /** Override the default `liststate-loading` testid for the loading skeleton wrapper. */
  testId?: string;
  /**
   * `empty_state_seen` analytics (2026-07-13 wiring plan) — a stable id for THIS empty
   * surface (e.g. 'companies-empty', 'projects-filtered-empty'). Fired once on mount,
   * only for `variant="empty"`, only when `stateId` + `role` + `module` are ALL given
   * (opt-in — a caller that omits them is simply not tracked).
   */
  stateId?: string;
  /** See `stateId`. The viewer's role. */
  role?: string;
  /** See `stateId`. The module this empty state belongs to (e.g. 'companies'). */
  module?: string;
}

/** The name of the labelled panel around an element: its aria-label, its labelling heading, or null. */
function nearestPanelName(el: HTMLElement | null): string | null {
  const panel = el?.parentElement?.closest('[aria-labelledby], [aria-label]');
  if (!panel) return null;
  const ids = panel.getAttribute('aria-labelledby');
  const text = ids ? ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(' ') : panel.getAttribute('aria-label')?.trim();
  return text || null;
}

/** A failed read must always be recoverable from the state that explains it. A refused read has nothing to retry. */
export type ListStateProps = ListStateBaseProps & (
  | { variant: 'error'; onRetry: () => void; retrying?: boolean }
  | { variant: 'refused'; section: string; onRetry?: never; retrying?: never }
  | { variant: 'loading' | 'empty' | 'partial'; onRetry?: never; retrying?: never }
);

/**
 * The loading silhouette. Every block is the library `Skeleton` — so a page never grows a second skeleton
 * vocabulary. The whole silhouette is aria-hidden: it is a promise of shape, not data.
 */
const SkeletonBody: React.FC<{ shape: SkeletonShape; rows: number; columns: number }> = ({
  shape,
  rows,
  columns,
}) => {
  const lines = (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="my-1.5 h-3" style={{ width: `${90 - (i % 3) * 12}%` }} />
      ))}
    </>
  );

  if (shape === 'table') {
    return (
      <div data-skeleton-shape="table" aria-hidden="true" className="space-y-2.5">
        <div className="flex items-center gap-3 border-b border-border pb-2.5">
          {Array.from({ length: columns }).map((_, i) => (
            <Skeleton key={i} className="h-2.5 flex-1" style={{ opacity: 0.75 }} />
          ))}
        </div>
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="flex items-center gap-3">
            {Array.from({ length: columns }).map((_, c) => (
              <Skeleton key={c} className={c === 0 ? 'h-4 flex-[1.6]' : 'h-4 flex-1'} />
            ))}
          </div>
        ))}
      </div>
    );
  }

  if (shape === 'cards') {
    return (
      <div data-skeleton-shape="cards" aria-hidden="true" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: Math.max(rows, 3) }).map((_, i) => (
          <div key={i} className="space-y-2.5 rounded-card border border-border bg-card p-4">
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-3 w-3/4" />
          </div>
        ))}
      </div>
    );
  }

  if (shape === 'detail') {
    return (
      <div data-skeleton-shape="detail" aria-hidden="true" className="space-y-4">
        <div className="space-y-2 border-b border-border pb-3.5">
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-3 w-1/2" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: Math.max(rows, 3) }).map((_, i) => (
            <div key={i} className="space-y-2.5 rounded-card border border-border bg-card p-4">
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-3 w-3/4" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Rows the height of a filled list row (name, facts, figures, bar), so a list does not jump when it loads.
  if (shape === 'rows') {
    return (
      <div data-skeleton-shape="rows" aria-hidden="true" className="divide-y divide-border">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="grid gap-y-1 py-4">
            <Skeleton className="h-5 w-3/5" />
            <Skeleton className="h-5 w-2/5" />
            <Skeleton className="mt-1 h-5 w-4/5" />
            <Skeleton className="mt-1 h-2 w-full" />
          </div>
        ))}
      </div>
    );
  }

  // Two-line list rows at a filled row's pitch (name, then its supporting line; amount at the right).
  if (shape === 'items') {
    return (
      <div data-skeleton-shape="items" aria-hidden="true" className="divide-y divide-border">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_4rem] items-center gap-x-3 py-2.5">
            <div className="grid gap-1"><Skeleton className="h-5" style={{ width: `${72 - (i % 3) * 10}%` }} /><Skeleton className="h-4 w-2/5" /></div>
            <Skeleton className="h-5" />
          </div>
        ))}
      </div>
    );
  }

  // One figure: its value, a split bar and three short lines (legend and counts).
  if (shape === 'figure') {
    return (
      <div data-skeleton-shape="figure" aria-hidden="true" className="grid gap-2">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-2.5 w-full" />
        <Skeleton className="h-5 w-2/5" />
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-5 w-3/4" />
      </div>
    );
  }

  // Labelled bars on one scale, one 44px row each (a ranking or a funnel).
  if (shape === 'bars') {
    return (
      <div data-skeleton-shape="bars" aria-hidden="true">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex min-h-11 items-center gap-3">
            <Skeleton className="h-4 w-28 shrink-0" />
            <Skeleton className="h-[18px]" style={{ width: `${70 - ((i * 23) % 45)}%` }} />
          </div>
        ))}
      </div>
    );
  }

  if (shape === 'chart') {
    return (
      <div data-skeleton-shape="chart" aria-hidden="true" className="space-y-3">
        <div className="flex h-28 items-end gap-2 sm:h-36">
          {Array.from({ length: Math.max(rows, 6) }).map((_, i) => (
            <Skeleton
              key={i}
              className="flex-1"
              style={{ height: `${35 + ((i * 37) % 55)}%` }}
            />
          ))}
        </div>
        <div className="flex gap-3">
          <Skeleton className="h-2.5 w-16" />
          <Skeleton className="h-2.5 w-12" />
          <Skeleton className="h-2.5 w-14" />
        </div>
      </div>
    );
  }

  return (
    <div data-skeleton-shape="lines" aria-hidden="true">
      {lines}
    </div>
  );
};

/** Shapes whose rows carry their own vertical padding (no extra inset around the silhouette). */
const SHAPES_WITHOUT_INSET = new Set<SkeletonShape>(['rows', 'items', 'figure', 'bars']);

/** Keep a failed read's body to renderable copy and elements, never raw service objects. */
function safeErrorBody(content: React.ReactNode): React.ReactNode {
  if (Array.isArray(content)) return content.map(safeErrorBody);
  if (
    content == null ||
    typeof content === 'string' ||
    typeof content === 'number' ||
    typeof content === 'bigint' ||
    typeof content === 'boolean' ||
    React.isValidElement(content)
  ) {
    return content;
  }
  return null;
}

/**
 * The single source of truth for the three async list states. Consumers render
 * exactly one ListState in place of their content — never hand-roll a spinner
 * or an ad-hoc empty message.
 */
/**
 * The Retry action already says "try again": a body that ends by saying it too would read it twice ("Coba lagi.
 * Coba lagi"). Drop a closing "Try again." sentence, or turn a closing "… and try again." into "…", in the active
 * language. Non-string bodies pass through.
 */
function withoutTryAgain(body: React.ReactNode, sentence: string, clause: string): React.ReactNode {
  if (typeof body !== 'string') return body;
  const text = body.trim();
  const lower = text.toLowerCase();
  const tail = clause.trim().toLowerCase();
  if (tail && lower.endsWith(` ${tail}`)) return `${text.slice(0, -tail.length).trimEnd()}.`;
  const closing = sentence.trim().toLowerCase();
  if (closing && (lower === closing || lower.endsWith(`. ${closing}`))) return text.slice(0, -closing.length).trimEnd() || null;
  return body;
}

/**
 * The one frame of a whole-page empty, not-found or locked state: a bordered card with a least height, so the
 * frame keeps its height whatever the copy. `ListState` (`framed`) and `AccessDenied` both use it.
 */
export const EMPTY_PAGE_FRAME = 'flex min-h-64 flex-col items-center justify-center gap-3 rounded-card border border-border bg-card px-6 py-10 text-center';

export const EmptyIcon: React.FC<{ name: ListStateIcon }> = ({ name }) => (
  <Icon name={name} aria-hidden className="size-6 text-muted-foreground" strokeWidth={1.75} />
);

export const ListState: React.FC<ListStateProps> = ({
  variant,
  partialLayout = 'row',
  title,
  titleAsPageHeading = false,
  sub,
  icon = 'inbox',
  action,
  actionVariant = 'primary',
  onRetry,
  retrying = false,
  retryLabel,
  section,
  holdClass,
  cause = 'error',
  timeoutSeconds,
  rows = 5,
  shape = 'lines',
  columns = 5,
  loadingLabel,
  loadingRole,
  loadingAriaLabel,
  waiting = true,
  readKey,
  framed = false,
  frameTestId,
  quiet = false,
  minHeight,
  className,
  testId,
  stateId,
  role,
  module,
}) => {
  // Authentication loading can render before I18nProvider finishes its first async init.
  // This shared state primitive must remain renderable during that boot window.
  const { t, ready, i18n } = useTranslation(undefined, { useSuspense: false });
  const loadingRef = useRef<HTMLDivElement>(null);
  // A placeholder inside a hidden panel measures 0 by 0. Without a size report it counts as shown.
  const [shown, setShown] = useState(true);
  // The wait a person can see now, by its read. Null: nothing visible is pending.
  const wait = variant === 'loading' && waiting && shown ? readKey ?? '' : null;
  // The slow copy belongs to the wait that earned it, so a new read never renders the old read's copy.
  const [slowWait, setSlowWait] = useState<string | null>(null);
  const noConnection = useOfflineFrame();
  const slowLoading = wait !== null && (noConnection || slowWait === wait);
  // A caller that passes no section still gets a named wait where the panel around it names itself.
  const [inferredSection, setInferredSection] = useState<string | null>(null);
  const slowName = section ?? inferredSection;
  const slowCopy = noConnection ? loadingCopy(ready ? i18n.language : undefined).waitingConnection : slowName ? fillCopy(loadingCopy(ready ? i18n.language : undefined).sectionSlowNamed, { section: slowName }) : loadingCopy().sectionSlow;
  const resolvedRetryLabel = retryLabel ?? (ready ? t('ui.listState.retry', 'Retry') : 'Retry');
  useEffect(() => {
    const el = loadingRef.current;
    if (variant !== 'loading' || !el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setShown(entry.contentRect.width > 0 || entry.contentRect.height > 0));
    observer.observe(el);
    return () => observer.disconnect();
  }, [variant]);
  useEffect(() => {
    if (wait === null) return;
    const timer = setTimeout(() => {
      setInferredSection(nearestPanelName(loadingRef.current));
      setSlowWait(wait);
    }, 5_000);
    return () => {
      clearTimeout(timer);
      setSlowWait(null);
    };
  }, [wait]);
  // empty_state_seen (2026-07-13 wiring plan) — fired once on mount, only for the
  // rendered "empty" variant, only when the caller opted in with all three ids. Must
  // run unconditionally (Rules of Hooks) ahead of the loading/error early returns below.
  useEffect(() => {
    if (variant === 'empty' && stateId && role && module) {
      void import('@/src/lib/analytics').then(({ trackEmptyStateSeen }) => {
        trackEmptyStateSeen(stateId, role, module);
      }).catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the empty_state_seen event fires once on mount by design
  }, []);

  // Before paint, so the header copy never flashes beside this one.
  const registerEmptyCreate = useContext(EmptyCreateContext);
  const offersCreate = variant === 'empty' && Boolean(action?.create);
  useLayoutEffect(() => (offersCreate ? registerEmptyCreate?.() : undefined), [offersCreate, registerEmptyCreate]);

  // Bars start on the text edge of the card around them, not on its border.
  const insideListCard = useContext(InsideListCard);

  if (variant === 'loading') {
    const body = (
      <div
        ref={loadingRef}
        data-testid={testId ?? 'liststate-loading'}
        data-loading-feedback="section"
        role={wait !== null ? loadingRole : undefined}
        aria-busy={wait !== null}
        aria-label={loadingAriaLabel}
        aria-live={wait !== null ? 'polite' : 'off'}
        className={cn(!SHAPES_WITHOUT_INSET.has(shape) && 'py-4', (shape === 'lines' || shape === 'table') && (insideListCard || framed) && 'px-3', framed === 'compact' && 'p-0', holdClass, className)}
        style={minHeight ? { minHeight } : undefined}
      >
        <span className="sr-only">{slowLoading ? slowCopy : loadingLabel ?? (ready ? t('ui.listState.loading', 'Loading…') : 'Loading…')}</span>
        <SkeletonBody shape={shape} rows={rows} columns={columns} />
        {slowLoading && <span aria-hidden="true" className="mt-2 block px-3 pb-3 text-control text-muted-foreground">{slowCopy}</span>}
      </div>
    );
    return framed ? <div data-testid={frameTestId} className={cn('rounded-card border', framed === 'compact' ? 'border-border/70' : 'border-border bg-card')}>{body}</div> : body;
  }

  if (variant === 'partial') {
    return (
      <div
        role="status"
        aria-live="polite"
        className={cn(
          partialLayout === 'centeredAction'
            ? 'grid grid-cols-1 gap-y-2 text-center sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:text-left'
            : 'flex flex-wrap items-center gap-3',
          'text-control text-muted-foreground',
          className,
        )}
      >
        {title && <span className="min-w-0 flex-1">{title}</span>}
        {sub && <span className="min-w-0">{sub}</span>}
        {action && (
          <Button variant="outline" size="sm" loading={action.loading} onClick={action.onClick}>
            {action.label}
          </Button>
        )}
      </div>
    );
  }

  if (variant === 'refused') {
    // The section's title sits inside the sentence; an abbreviation keeps its capitals.
    const inSentence = (section ?? '').replace(/^\p{Lu}(?=\p{Ll})/u, (letter) => letter.toLowerCase());
    return (
      <ReasonLine data-testid={testId} className={cn(quiet ? 'py-2' : 'px-4 py-3', className)}>
        {t('ui.listState.refused', 'Your role does not see {{section}}. Ask an admin for access.', { section: inSentence })}
      </ReasonLine>
    );
  }

  if (variant === 'error') {
    // A failed refresh can keep its error and data while a new read is in flight. The message stays, the same
    // button keeps focus, and a second tap does not restart the read.
    const copy = loadingCopy(ready ? i18n.language : undefined);
    const named = section ? fillCopy(copy.sectionFailed, { section }) : undefined;
    const message = retrying && titleAsPageHeading ? copy.page : title ?? named;
    const headline = !quiet && !retrying && 'font-semibold';
    // The cause says why in one muted line. A caller's own supporting copy replaces it.
    const defaultCause = cause === 'timeout'
      ? fillCopy(copy.causeTimeout, { seconds: timeoutSeconds ?? READ_TIMEOUT_MS / 1000 })
      : copy.causeError;
    const callerSub = withoutTryAgain(safeErrorBody(sub), t('ui.listState.tryAgainSentence', 'Try again.'), t('ui.listState.andTryAgain', ' and try again.'));
    const safeSub = callerSub ?? defaultCause;
    // One failure treatment app-wide: a warning icon (the only red) beside the message and its cause, then an
    // outline Retry button under the text. On a phone the button is at least 44px tall. Inside a panel (`quiet`) the
    // state is plain. Standing alone it is the same plain state with a dark headline: no tint and no red frame.
    return (
      <div
        role={retrying ? 'status' : 'alert'}
        aria-live={retrying ? 'polite' : 'assertive'}
        className={cn(
          'flex flex-col items-start gap-3 text-control',
          holdClass,
          quiet ? 'py-2' : 'px-4 py-3',
          className,
        )}
      >
        <div className="flex min-w-0 items-start gap-x-2">
          <span className="flex h-lh shrink-0 items-center">
            <Icon name="alert" aria-hidden className="size-5 text-destructive" />
          </span>
          <div className="min-w-0 flex-1 text-foreground">
            {/* O18: a page whose only content is this error keeps its level-one heading. */}
            {message && (titleAsPageHeading
              ? <h1 className={cn('block', headline)}>{message}</h1>
              : <span className={cn('block font-medium', headline)}>{message}</span>)}
            {safeSub && !(retrying && titleAsPageHeading) && <span className="mt-px block text-muted-foreground">{safeSub}</span>}
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          aria-disabled={retrying || undefined}
          onClick={retrying ? undefined : onRetry}
          className={cn('ms-7 text-foreground max-sm:min-h-11 pointer-coarse:min-h-11', retrying && 'cursor-progress')}
        >
          <Icon name="refresh" aria-hidden className={cn('size-4', retrying && 'animate-spin')} />
          {retrying ? copy.retrying : resolvedRetryLabel}
        </Button>
      </div>
    );
  }

  // empty
  if (quiet) {
    return (
      <div data-testid={testId} className={cn('flex min-w-0 flex-col items-start gap-1 py-2 text-left', className)}>
        {title && <div className="text-control text-foreground">{title}</div>}
        {sub && <div className="max-w-[60ch] text-control text-muted-foreground">{sub}</div>}
        {action && (
          <Button variant={actionVariant} size="sm" onClick={action.onClick} className="mt-1">
            {action.label}
          </Button>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid={testId}
      className={cn(
        framed ? EMPTY_PAGE_FRAME : 'flex min-h-40 flex-col items-center justify-center gap-3 px-6 py-6 text-center',
        className
      )}
    >
      <EmptyIcon name={icon} />
      {title && (titleAsPageHeading ? <h1 className="text-group font-semibold">{title}</h1> : <div className="text-group font-semibold">{title}</div>)}
      {sub && <div className="max-w-[44ch] text-control text-muted-foreground">{sub}</div>}
      {action && (
        <Button variant={actionVariant} onClick={action.onClick} data-list-return-focus={action.returnFocus} className="mt-1">
          {action.label}
        </Button>
      )}
    </div>
  );
};
