import React from 'react';
import { Link, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { BackBar } from '@/src/components/shell/BackBar';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { cn } from '@/src/lib/ui/cn';
import { Drawer } from './Drawer';
import { Icon } from '@/src/components/blocks/Icon';
import { SelectField } from '@/src/components/blocks/fields';
import { Tabs, type TabItem } from '@/src/components/blocks/Tabs';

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
  items: TabItem<V>[];
  value: V;
  onChange: (value: V) => void;
  ariaLabel: string;
  idBase: string;
  back?: { label: string; onBack: () => void; phoneOnly?: boolean; testId?: string; className?: string };
  /** Projects keeps its compact phone selector; other records use the shared scrollable tab strip. */
  mobileNavigation?: 'tabs' | 'select';
  mobileSelectorClassName?: string;
  mobileSelectorTestId?: string;
  tabListClassName?: string;
  tabsTestId?: string;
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
  /** A full-width row under the header and above the evidence and the tabs (a stage track). */
  afterHeader?: React.ReactNode;
  /** Content that belongs to the record header band and must precede the section navigation. */
  beforeTabs?: React.ReactNode;
  onTabIntent?: (event: React.PointerEvent<HTMLDivElement> | React.FocusEvent<HTMLDivElement>) => void;
}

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
  const trailLabel = props.trailLabel ?? t('ui:recordShell.trail', 'Record trail');
  const parentHref = props.trail.at(-2)?.href;
  const [shellHasParent, setShellHasParent] = React.useState(false);
  React.useEffect(() => {
    if (props.variant === 'panel') return;
    const nav = document.querySelector('[data-shell-breadcrumb]');
    const update = () => setShellHasParent(Boolean(parentHref && nav && [...nav.querySelectorAll('a[href]')].some((link) => {
      const href = link.getAttribute('href');
      return href && new URL(href, window.location.origin).pathname === new URL(parentHref, window.location.origin).pathname;
    })));
    update();
    if (!nav) return;
    const observer = new MutationObserver(update);
    observer.observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
    return () => observer.disconnect();
  }, [parentHref, props.variant]);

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
  const hasSections = items.length >= 2;
  const mobileNavigation = props.mobileNavigation ?? 'tabs';
  const handleIntent = (event: React.PointerEvent<HTMLDivElement> | React.FocusEvent<HTMLDivElement>) => props.onTabIntent?.(event);

  const main = (
    <>
      {hasSections && mobileNavigation === 'select' && (
        <div data-testid={props.mobileSelectorTestId ?? 'record-shell-mobile-select'} className={cn('sticky top-0 z-10 mb-2 bg-background py-1.5 md:hidden', props.mobileSelectorClassName)}>
          <SelectField
            label={props.ariaLabel}
            hideLabel
            value={props.value}
            onChange={(next) => props.onChange(next as V)}
            // A tab's count rides its option too, so the phone picker says what the tab strip says.
            options={items.map(({ value, label, count }) => ({ value, label: count == null ? label : `${label} ${count}` }))}
            className="touch-target w-full"
          />
        </div>
      )}
      {hasSections && (
        <div
          data-testid={props.tabsTestId ?? 'record-shell-tabs'}
          className={cn(mobileNavigation === 'select' ? 'hidden md:block' : undefined)}
          onPointerOver={handleIntent}
          onPointerDown={handleIntent}
          onFocusCapture={handleIntent}
        >
          <Tabs
            variant="pill"
            items={items}
            value={props.value}
            onChange={props.onChange}
            ariaLabel={props.ariaLabel}
            idBase={props.idBase}
            className={props.tabListClassName}
          />
        </div>
      )}
      {props.children}
    </>
  );
  const sideColumn = Boolean(props.sidePanel || props.sideTop);

  return (
    <div data-testid="record-shell" className={cn('@container min-w-0', props.className)}>
      {!shellHasParent && <RecordTrail parts={props.trail} label={trailLabel} className={props.back ? 'max-sm:hidden' : undefined} />}
      {!shellHasParent && props.back && <div data-testid={props.back.testId} className={props.back.className}>
        <BackBar label={props.back.label} onBack={props.back.onBack} phoneOnly={props.back.phoneOnly ?? true} />
      </div>}
      {renderHeader(props.header, 'page')}
      {props.afterHeader}
      {sideColumn ? (
        // Narrow: evidence, then the notes, tabs and body, then the side panel. Wide: the body on the left, the evidence
        // and the side panel stacked in the right column.
        <div className="grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_19rem] @3xl:grid-rows-[auto_1fr] @3xl:items-start">
          {props.sideTop && <aside data-testid="record-shell-evidence" className="min-w-0 @3xl:col-start-2 @3xl:row-start-1">{props.sideTop}</aside>}
          <div className="min-w-0 @3xl:col-start-1 @3xl:row-span-2 @3xl:row-start-1">{props.beforeTabs}{main}</div>
          {props.sidePanel && <aside data-testid="record-shell-side" className={cn('min-w-0 @3xl:col-start-2', props.sideTop ? '@3xl:row-start-2' : '@3xl:row-start-1')}>{props.sidePanel}</aside>}
        </div>
      ) : <>{props.beforeTabs}{main}</>}
    </div>
  );
}

RecordShell.displayName = 'RecordShell';
