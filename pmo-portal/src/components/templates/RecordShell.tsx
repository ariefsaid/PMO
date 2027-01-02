import React from 'react';
import { Link, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { BackBar } from '@/src/components/shell/BackBar';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { cn } from '@/src/lib/ui/cn';
import { Drawer } from './Drawer';
import { Icon } from '@/src/components/blocks/Icon';
import { Tabs, type TabItem } from '@/src/components/blocks/Tabs';
import { Card } from '@/src/components/shadcn/card';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { tabId } from '@/src/lib/ui/tabIds';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { RecordSectionPicker } from './RecordSectionPicker';

export interface RecordTrailPart {
  label: string;
  href?: string;
}

export interface RecordPanelOptions {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** The real canonical record route (not the list or a tab). */
  openFullPageHref: string;
  /**
   * Open the page through the caller's own seam instead of a plain link. A list's panel passes its
   * list-return capture here, so Back on the opened page still returns to the filtered list.
   */
  onOpenFullPage?: () => void;
  openFullPageLabel?: string;
  overviewLabel?: string;
  backLabel?: string;
  onBack: () => void;
}

type HeaderVariant = 'page' | 'drawer';
type HeaderRenderer = React.ReactNode | ((variant: HeaderVariant) => React.ReactNode);

interface RecordShellBaseProps {
  /** Parent chain in data order, ending with the current record. */
  trail: RecordTrailPart[];
  /** The record header. A render function can adapt the same header to the drawer frame. */
  header: HeaderRenderer;
  children: React.ReactNode;
  className?: string;
  trailLabel?: string;
}

interface RecordPageShellProps<V extends string> extends RecordShellBaseProps {
  variant?: 'page';
  /** The route supplies the same parent as a link in the application breadcrumb. */
  parentInBreadcrumb?: boolean;
  items: TabItem<V>[];
  value: V;
  onChange: (value: V) => void;
  ariaLabel: string;
  idBase: string;
  back?: { label: string; onBack: () => void; phoneOnly?: boolean; testId?: string; className?: string };
  mobileSelectorTestId?: string;
  tabListClassName?: string;
  tabsTestId?: string;
  /** The record header and its section navigation share one card on every record page. Pass false only for a page with no header surface. */
  headerCard?: boolean;
  /** @deprecated The page template draws its own tab strip; kept so callers keep compiling. */
  tabsInsetFirstTab?: boolean | 'panel';
  /**
   * A panel beside the tabs and the body (a record's activity). It sits to the right when the page is wide
   * and under the body when it is narrow. Use an `ActivityPanel` block.
   */
  sidePanel?: React.ReactNode;
  /**
   * The evidence for the decision on this record (a budget impact). It sits at the top of the side column when the
   * page is wide. On a narrow page it comes before the tabs and the body, so the evidence is read before the decision.
   */
  sideTop?: React.ReactNode;
  /** The body width from which the side column stands beside the body. `compact` suits a body of short rows: it splits at 64rem in place of 72rem. */
  sideFrom?: 'standard' | 'compact';
  /** A full-width row under the header and above the evidence and the tabs (a stage track). */
  afterHeader?: React.ReactNode;
  /** Content that belongs to the record header band and must precede the section navigation. */
  beforeTabs?: React.ReactNode;
  /** A control at the end of the section navigation row. */
  tabsEnd?: React.ReactNode;
  /** Opt in: below 640 px the tab strip becomes one button that opens a bottom sheet of the sections. */
  phonePicker?: { title: string; position: (index: number, total: number) => string };
  onTabIntent?: (event: React.PointerEvent<HTMLDivElement> | React.FocusEvent<HTMLDivElement>) => void;
}

const SIDE_COLUMN = {
  standard: {
    grid: '@6xl:grid-cols-[minmax(0,1fr)_19rem] @6xl:grid-rows-[auto_1fr] @6xl:items-start',
    body: '@6xl:col-start-1 @6xl:row-span-2 @6xl:row-start-1', top: '@6xl:col-start-2 @6xl:row-start-1', below: '@6xl:col-start-2 @6xl:row-start-2',
  },
  compact: {
    grid: '@5xl:grid-cols-[minmax(0,1fr)_22.5rem] @5xl:grid-rows-[auto_1fr] @5xl:items-start',
    body: '@5xl:col-start-1 @5xl:row-span-2 @5xl:row-start-1', top: '@5xl:col-start-2 @5xl:row-start-1', below: '@5xl:col-start-2 @5xl:row-start-2',
  },
} as const;

interface RecordPanelShellProps extends RecordShellBaseProps {
  variant: 'panel';
  panel: RecordPanelOptions;
}

export type RecordShellProps<V extends string = string> = RecordPageShellProps<V> | RecordPanelShellProps;

function RecordTrail({ parts, label, className }: { parts: RecordTrailPart[]; label: string; className?: string }) {
  return (
    <nav aria-label={label} className={cn('mb-3 min-w-0 text-control', className)}>
      <ol className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {parts.map((part, index) => {
          const current = index === parts.length - 1;
          return (
            <li key={`${part.label}-${index}`} className="inline-flex min-w-0 items-center gap-2">
              {index > 0 && <span aria-hidden="true" className="shrink-0 text-muted-foreground">›</span>}
              {part.href && !current
                ? <Link to={part.href} className="min-w-0 break-words text-muted-foreground hover:text-foreground hover:underline">{part.label}</Link>
                : <span aria-current={current ? 'page' : undefined} className={cn('min-w-0 break-words', current ? 'font-medium text-foreground' : 'text-muted-foreground')}>{part.label}</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function renderHeader(header: HeaderRenderer, variant: HeaderVariant): React.ReactNode {
  return typeof header === 'function' ? header(variant) : header;
}

export function RecordShell<V extends string = string>(props: RecordShellProps<V>) {
  const { t } = useTranslation();
  const location = useLocation();
  const isWide = useIsDesktop(640);
  const trailLabel = props.trailLabel ?? t('ui:recordShell.trail', 'Record trail');
  if (props.variant === 'panel') {
    const panel = props.panel;
    const backLabel = panel.backLabel ?? t('ui:recordShell.back', 'Back');
    const overviewLabel = panel.overviewLabel ?? t('ui:recordShell.overview', 'Overview');
    const openFullPageLabel = panel.openFullPageLabel ?? t('ui:recordShell.openFullPage', 'Open full page');
    return (
      <Drawer
        open
        width="lg"
        title={panel.title}
        subtitle={panel.subtitle}
        onClose={panel.onBack}
        closeLabel={backLabel}
        closeIcon={<Icon name="back" />}
        headerContent={(
          <div className="min-w-0 flex-1">
            <RecordTrail parts={props.trail} label={trailLabel} />
            {renderHeader(props.header, 'drawer')}
          </div>
        )}
        footer={(
          <Link
            to={panel.openFullPageHref}
            state={location.state}
            replace
            onClick={panel.onOpenFullPage ? (event) => { event.preventDefault(); panel.onOpenFullPage?.(); } : undefined}
            className={buttonClasses('outline', 'sm')}
          >
            <Icon name="chev" />
            {openFullPageLabel}
          </Link>
        )}
      >
        <section aria-labelledby="record-shell-overview-heading" className="space-y-3">
          <h2 id="record-shell-overview-heading" className="text-group font-semibold text-foreground">{overviewLabel}</h2>
          {props.children}
        </section>
      </Drawer>
    );
  }

  const items = props.items;
  const headerCard = props.headerCard !== false;
  const hasSections = items.length >= 2;
  const handleIntent = (event: React.PointerEvent<HTMLDivElement> | React.FocusEvent<HTMLDivElement>) => props.onTabIntent?.(event);

  const navigation = (
    <>
      {hasSections && (
        <div
          data-testid={props.tabsTestId ?? 'record-shell-tabs'}
          data-slot="record-shell-tabs"
          onPointerOver={handleIntent}
          onPointerDown={handleIntent}
          onFocusCapture={handleIntent}
        >
          <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 flex-1" data-testid={props.mobileSelectorTestId}>
            {props.phonePicker && !isWide ? (
              <RecordSectionPicker items={items} value={props.value} onChange={props.onChange} title={props.phonePicker.title}
                position={props.phonePicker.position} id={tabId(props.idBase, props.value)} className="mb-3" />
            ) : <Tabs
              kind="section"
              items={items}
              value={props.value}
              onChange={props.onChange}
              ariaLabel={props.ariaLabel}
              idBase={props.idBase}
              cueSurface={headerCard ? 'card' : 'canvas'}
              className={props.tabListClassName}
            />}
          </div>
          {props.tabsEnd && !(props.phonePicker && !isWide) && <div className="shrink-0">{props.tabsEnd}</div>}
          </div>
        </div>
      )}
    </>
  );
  const sideColumn = Boolean(props.sidePanel || props.sideTop);
  const side = SIDE_COLUMN[props.sideFrom ?? 'standard'];
  // The top bar hides its parent link at 1100px and narrower, exactly where a phoneOnly back link shows, so every width
  // has one way back and never two.
  const parentAbove = Boolean(props.parentInBreadcrumb);

  return (
    <div data-testid="record-shell" className={cn('@container min-w-0', props.className)}>
      {items.length === 1 && <span id={tabId(props.idBase, items[0].value)} hidden>{items[0].label}</span>}
      {props.back && <div data-testid={props.back.testId} className={parentAbove ? undefined : cn(props.back.phoneOnly === false ? undefined : 'sm:hidden', props.back.className)}>
        <BackBar label={props.back.label} onBack={props.back.onBack} phoneOnly={parentAbove || (props.back.phoneOnly ?? true)} />
      </div>}
      {headerCard ? <Card data-testid="record-shell-header-card" className="mb-[var(--space-panel-gap)] gap-0 overflow-hidden py-0 [&_[data-testid=record-header]]:mb-0 [&_[data-testid=record-header]]:rounded-none [&_[data-testid=record-header]]:ring-0 [&_[data-slot=record-shell-tabs]>div>div>div]:mb-0">
        {renderHeader(props.header, 'page')}
        {props.afterHeader}
        {/* The tab strip keeps the card inset under it too, as on the project page. */}
        {hasSections && <div className="px-4">{navigation}</div>}
      </Card> : <>{renderHeader(props.header, 'page')}{props.afterHeader}{navigation}</>}
      {sideColumn ? (
        // Narrow: evidence then body and side panel. Wide: body left, evidence and side panel right.
        <div className={cn('grid gap-[var(--space-panel-gap)]', side.grid)}>
          {props.sideTop && <aside data-testid="record-shell-evidence" className={cn('min-w-0', side.top)}>{props.sideTop}</aside>}
          <div className={cn('min-w-0', side.body)}>{props.beforeTabs}{props.children}</div>
          {props.sidePanel && <aside data-testid="record-shell-side" className={cn('min-w-0', props.sideTop ? side.below : side.top)}>{props.sidePanel}</aside>}
        </div>
      ) : <>{props.beforeTabs}{props.children}</>}
    </div>
  );
}

RecordShell.displayName = 'RecordShell';

/**
 * The silhouette of a whole record while it loads: the header card with its title, identity line, held line, four
 * facts and the tab row, so the page does not jump when the record arrives. The caller renders its own back link.
 */
export function RecordShellSkeleton({ facts = 4, className }: { facts?: number; className?: string }) {
  const { t } = useTranslation();
  return (
    <div data-testid="record-shell-skeleton" aria-busy="true" className={cn('@container min-w-0', className)}>
      <span role="status" className="sr-only">{t('ui:recordShell.loading', 'Loading this record…')}</span>
      <Card aria-hidden="true" className="mb-[var(--space-panel-gap)] gap-0 overflow-hidden px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton data-part="title" className="h-7 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
          </div>
          <Skeleton className="h-9 w-28 max-sm:w-9" />
        </div>
        <div className="mt-3 border-t border-border pt-3"><Skeleton className="h-4 w-1/2" /></div>
        <div className="mt-3 grid gap-x-4 gap-y-3 max-sm:grid-cols-2 sm:grid-cols-4">
          {Array.from({ length: facts }).map((_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-12" />
              <Skeleton data-part="fact" className="h-5 w-2/3" />
            </div>
          ))}
        </div>
        <div data-part="tabs" className="mt-4 flex gap-4 border-t border-border pt-3">
          {[24, 20, 16, 20].map((w, i) => <Skeleton key={i} className="h-5" style={{ width: `${w}%` }} />)}
        </div>
      </Card>
    </div>
  );
}
