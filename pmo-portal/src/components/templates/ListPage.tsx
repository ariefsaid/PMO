import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SearchMini, Toolbar } from '@/src/components/templates/table/DataTable';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { Card } from '@/src/components/shadcn/card';
import { NativeSelect } from '@/src/components/shadcn/native-select';
import { cn as cnMerge } from '@/src/components/shadcn/cn';
import { PageHeader } from './PageHeader';
import { Button } from '@/src/components/blocks/ActionButton';
import { Drawer } from './Drawer';
import { ViewToggle, type ViewOption } from '@/src/components/blocks/ViewToggle';
import { TabScrollCue } from '@/src/components/blocks/Tabs';
import { scrollBehavior } from '@/src/lib/motion';
import { MobileToolbarDisclosure } from '@/src/components/blocks/MobileToolbarDisclosure';
import { ColumnChooser } from '@/src/components/templates/table/ColumnChooser';
import { PaginationFooter, type PaginationState } from '@/src/components/templates/table/PaginationFooter';
import { ListFooterContext } from '@/src/components/templates/table/ListFooterContext';
import { ListFilterCountContext } from '@/src/components/templates/table/ListFilterCountContext';
import { ListSummaryTargetContext } from './ListSummaryTargetContext';
import { StatTiles } from '@/src/components/blocks/figures';
import { ListPageSummary, type ListSummaryConfig, type ListSummaryFigure } from './ListPageSummary';
import type { ListColumnsConfig } from '@/src/components/templates/table/useColumnVisibility';
import type { IconName } from '@/src/components/blocks/Icon';
import { cn } from '@/src/lib/ui/cn';

export type { ListSummaryConfig, ListSummaryFigure };

export interface ListLayoutConfig<L extends string = string> {
  options: ViewOption<L>[];
  value: L;
  onChange(layout: L): void;
  ariaLabel: string;
}

export interface ListSearchConfig {
  value: string;
  onChange: (value: string) => void;
  /** Keep the search slot present but inert while its owning list is loading. */
  pending?: boolean;
  placeholder?: string;
  ariaLabel: string;
  searchSurface?: string;
  module?: string;
  resultCount?: number;
}

export interface ListViewPreset<V extends string = string> {
  value: V;
  label: string;
  ariaLabel?: string;
  icon?: IconName;
  count?: number;
  /** A short grey fact after the count in the view menu (the money a view holds). */
  detail?: string;
  testId?: string;
}

export interface ListViewsConfig<V extends string = string> {
  options: ListViewPreset<V>[];
  value: V;
  onChange(value: V): void;
  ariaLabel: string;
  /**
   * `'tabs'` and `'toggle'` draw the views as a strip of pills. `'menu'` draws them as one compact menu
   * in the toolbar row, each option followed by its count (the list page template's default look).
   */
  semantics?: 'tabs' | 'toggle' | 'menu';
  /** Keep the final view slot present while its options are being resolved. */
  pending?: boolean;
  /** Optional test id for the inert pending view slot. */
  pendingTestId?: string;
  /** Keep view controls in a single horizontally scrollable row. */
  horizontal?: boolean;
  /**
   * Seam for #3280 (Saved views): personal saved view pills and a "Save view"
   * control render directly beside the preset pills.
   */
  savedViewsSlot?: React.ReactNode;
}

export interface ListGroupConfig<G extends string = string> {
  options: { value: G; label: string }[];
  value: G;
  onChange(value: G): void;
  label: string;
  /** Keep the grouping control present but inert while list data is loading. */
  pending?: boolean;
  /** Hide when the active layout does not support grouping (e.g. calendar or board). */
  hidden?: boolean;
}

export interface ListExportImportConfig {
  /** Visible label for the Export & import button (defaults to `ui:table.exportImport`). */
  label?: string;
  /** Leading icon for the outlined button (#3270 icon + visible label pattern; defaults to `'export'`). */
  icon?: IconName;
  /** Controlled open state so modal flows like Import wizards stay mounted (DD-BIMP-3). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Actions inside the Export & import menu (ExportButton, ImportButton, etc.). */
  content: React.ReactNode;
}

export interface ListShowingConfig {
  shown: number;
  total: number;
  label?: string;
}

export interface ListPageProps {
  /** Page H1 (the entity noun — "Companies", "Projects", "Pipeline", …). */
  title: React.ReactNode;
  /** Embedded pages use a compact h2 while standalone list routes remain h1. */
  headingLevel?: 1 | 2;
  /**
   * Embedded mode for record tabs (#3278): renders a compact h2 title while keeping
   * every header, summary, toolbar, and pager control intact.
   */
  embedded?: boolean;
  /**
   * @deprecated No sentence sits under a page title (screen rule "Words"). Callers still passing one are
   * listed in `scripts/header-subtitle-allowlist.json`; the screen sweeps delete the prop (some carry a basis
   * statement that needs a home first), and a new caller fails the guard.
   */
  description?: React.ReactNode;
  /** The page's ONE help control (what a definition on this screen means). */
  help?: React.ReactNode;
  /** Names the help button when the title is not plain text. */
  helpSubject?: string;
  /**
   * Optional result count chip riding alongside the title. Rendered only when a
   * number is supplied (0 still renders, so an empty list reads "0").
   */
  count?: number;
  /** Total count before filters. */
  total?: number | string;
  /**
   * The single per-screen primary CTA ("New <Entity>" / "Raise request" / …),
   * gated by the consumer. Lives top-right in the header row.
   */
  primaryAction?: React.ReactNode;
  /** Route navigation directly below the page header and outside the list card. */
  sectionNavigation?: React.ReactNode;

  // --- Assembled list block config-driven API (#3278) ---
  /** Layout switcher (table, cards, calendar, board, timeline) in the header on desktop, Options on narrow. */
  layouts?: ListLayoutConfig<string>;
  /** Single Export & import menu in the header (icon + label per #3270) on desktop, Options on narrow. */
  exportImport?: ListExportImportConfig;
  /** Optional secondary header controls (e.g. Work in hand link, Add group menu) before Export & import. */
  headerSecondaryActions?: React.ReactNode;
  /** Optional summary strip above the toolbar; clicking a figure applies a filter. */
  summary?: ListSummaryConfig | React.ReactNode;
  /** A child-owned figure strip is rendered into the frame above the toolbar. */
  summaryPortal?: boolean;
  summaryFlush?: boolean;
  /** Config-driven search input in the toolbar. */
  searchConfig?: ListSearchConfig;
  /** Config-driven view pills (All / My… / presets) + savedViewsSlot seam for #3280. */
  viewsConfig?: ListViewsConfig<string>;
  /** Config-driven `+ Add filter` chips and Clear all control. */
  filterBuilder?: React.ReactNode;
  /** Active filters outside the shared chip builders. */
  activeFilterCount?: number;
  /** Reserve the filter row with an inert placeholder until the filter block is ready. */
  filterBuilderPending?: boolean;
  /** Config-driven Group selector in the toolbar. */
  groupConfig?: ListGroupConfig<string>;
  /** Config-driven Columns chooser in the toolbar (persisted per person, per list). */
  columnsConfig?: ListColumnsConfig;
  /** "Showing n of N" count at the right edge of the toolbar. */
  showing?: ListShowingConfig;
  /** Optional bulk-action bar rendered between the toolbar and the body. */
  bulkBar?: React.ReactNode;
  /** Optional bottom pager for non-table layouts (DataTable renders its own when passed directly). */
  pagination?: PaginationState;
  paginationTotal?: number;
  paginationShown?: number;
  /** Viewport width where assembled desktop header/toolbar switches to compact narrow layout (default 1280). */
  toolbarBreakpoint?: number;
  /** Label for the narrow-viewport Options disclosure (defaults to `ui:table.options`). */
  mobileOptionsLabel?: string;
  /** Optional test id on the compact narrow toolbar container. */
  mobileToolbarTestId?: string;
  /** Optional test id on the desktop toolbar row container. */
  desktopToolbarTestId?: string;
  /** Optional test id on the sr-only mobile count element. */
  mobileCountTestId?: string;

  // --- Legacy toolbar slots (kept working until rollout tickets migrate callers) ---
  /** Left-most: status filter segments / text chips. */
  filters?: React.ReactNode;
  /** The `SearchMini` field. */
  search?: React.ReactNode;
  /** Secondary `Filter` controls (e.g. customer / company / PM select dropdowns). */
  secondaryFilter?: React.ReactNode;
  /** `ExportButton`. */
  exportAction?: React.ReactNode;
  /** `ImportButton` (master-data lists). */
  importAction?: React.ReactNode;
  /** The `ViewToggle` view-switcher — rendered right-aligned (icon segmented). */
  view?: React.ReactNode;
  /** Legacy opt-in phone-width toolbar. */
  mobileToolbar?: React.ReactNode;
  /** Viewport width at which the canonical desktop toolbar replaces `mobileToolbar` (default 768px). */
  mobileToolbarBreakpoint?: number;
  /** Page-specific desktop toolbar layout refinements. */
  desktopToolbarClassName?: string;
  /** Page-specific phone toolbar layout refinements. */
  mobileToolbarClassName?: string;

  /** Embedded under a page that already names the list (a switch labels it): no second title, help or count chip. */
  hideHeader?: boolean;

  /** Optional banner (e.g. an in-use delete `GateNotice` or finding line) above the toolbar. */
  banner?: React.ReactNode;
  /** Body — the table / board / cards / calendar render + list states. */
  children?: React.ReactNode;
  className?: string;
}

/** Keeps the active pill scrolled into view in a horizontally scrollable mobile pill strip. */
function ScrollSelectedIntoView({ value, className, children }: { value: string; className: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const scroller = ref.current;
    if (!scroller) return;
    const measure = () => setMore(scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1);
    measure();
    scroller.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(scroller);
    const mutations = typeof MutationObserver === 'undefined' ? null : new MutationObserver(measure);
    mutations?.observe(scroller, { childList: true, subtree: true, characterData: true });
    return () => { scroller.removeEventListener('scroll', measure); observer?.disconnect(); mutations?.disconnect(); };
  }, []);
  useEffect(() => {
    const scroller = ref.current;
    const selected = scroller?.querySelector<HTMLElement>('[aria-selected="true"], [aria-pressed="true"], [aria-checked="true"]');
    if (!scroller || !selected) return;
    const left = selected.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft;
    if (left < scroller.scrollLeft || left + selected.offsetWidth > scroller.scrollLeft + scroller.clientWidth) {
      scroller.scrollLeft = Math.max(0, left - (scroller.clientWidth - selected.offsetWidth) / 2);
    }
  }, [value]);
  return (
    <div className="relative min-w-0 flex-1">
      <div ref={ref} data-testid="status-filter-scroll" className={cn(className, more && 'scroll-fade-x')}>
        {children}
      </div>
      {more && <TabScrollCue surface="card" onClick={() => ref.current?.scrollBy({ left: Math.max(200, ref.current.clientWidth * 0.7), behavior: scrollBehavior() })} />}
    </div>
  );
}

/**
 * Canonical assembled list block (#3278, DESIGN.md §7). ONE anatomy for every
 * list page and record tab:
 *
 *   Header:  [title + count] … [layout switch] [secondary] [Export & import] [primary CTA]
 *   Summary: optional clickable figures strip (collapses behind tap on phone)
 *   Toolbar: search · view pills (+ saved-views seam) · + Add filter · Group · Columns · "Showing n of N"
 *   Body:    table / cards / board / calendar / timeline + bottom pager
 *
 * Legacy slot props (`filters`, `search`, `secondaryFilter`, `exportAction`, `importAction`, `view`,
 * `mobileToolbar`) remain supported until rollout tickets migrate their pages.
 */
/** No card look: border, fill, shadow and ring go. */
const BARE = 'border-0 bg-transparent shadow-none ring-0';

export const ListPage: React.FC<ListPageProps> = ({
  title,
  headingLevel = 1,
  embedded = false,
  help,
  helpSubject,
  description,
  count,
  total,
  primaryAction,
  sectionNavigation,
  layouts,
  exportImport,
  headerSecondaryActions,
  summary,
  summaryPortal = false,
  summaryFlush = false,
  searchConfig,
  viewsConfig,
  filterBuilder,
  activeFilterCount = 0,
  filterBuilderPending = false,
  groupConfig,
  columnsConfig,
  showing,
  bulkBar,
  pagination,
  paginationTotal,
  paginationShown,
  toolbarBreakpoint = 1280,
  mobileOptionsLabel,
  mobileToolbarTestId = 'list-page-mobile-toolbar',
  desktopToolbarTestId = 'list-page-toolbar-row',
  mobileCountTestId = 'list-page-mobile-count',
  filters,
  search,
  secondaryFilter,
  exportAction,
  importAction,
  view,
  mobileToolbar,
  mobileToolbarBreakpoint = 768,
  desktopToolbarClassName,
  mobileToolbarClassName,
  hideHeader = false,
  banner,
  children,
  className,
}) => {
  const { t } = useTranslation(['common', 'ui']);
  const phone = !useIsDesktop(640);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tableFooters, setTableFooters] = useState(0);
  const [filterCounts, setFilterCounts] = useState<Record<string, number>>({});
  const [summaryTarget, setSummaryTarget] = useState<HTMLDivElement | null>(null);
  const reportFilterCount = React.useCallback((id: string, count: number | null) => {
    setFilterCounts((previous) => {
      if (count === null && !(id in previous)) return previous;
      if (count !== null && previous[id] === count) return previous;
      const next = { ...previous };
      if (count === null) delete next[id]; else next[id] = count;
      return next;
    });
  }, []);
  const registerTableFooter = React.useCallback(() => {
    setTableFooters((count) => count + 1);
    return () => setTableFooters((count) => count - 1);
  }, []);
  const [internalOptionsOpen, setInternalOptionsOpen] = useState(false);

  const isAssembled = Boolean(
    layouts || exportImport || headerSecondaryActions || summary
    || searchConfig || viewsConfig || filterBuilder || filterBuilderPending || groupConfig || columnsConfig || showing,
  );

  const isWideAssembled = useIsDesktop(toolbarBreakpoint);
  const isBelowLegacyMobileBreakpoint = !useIsDesktop(mobileToolbarBreakpoint);

  const optionsOpen = exportImport?.open !== undefined ? exportImport.open : internalOptionsOpen;
  const setOptionsOpen = (next: boolean) => {
    if (exportImport?.open === undefined) setInternalOptionsOpen(next);
    exportImport?.onOpenChange?.(next);
  };

  const effectiveHeadingLevel: 1 | 2 = embedded ? 2 : headingLevel;

  const showGroup = Boolean(groupConfig && !groupConfig.hidden && groupConfig.options.length > 0);
  const showColumns = Boolean(columnsConfig && !columnsConfig.hidden && columnsConfig.columns.length > 0);

  const showingText = showing
    ? showing.label ?? t('ui.listPage.showingOf', 'Showing {{count}} of {{total}}', {
        count: showing.shown,
        total: showing.total,
      })
    : null;

  // --- Assembled header right-side action cluster ---
  const exportImportMenu = exportImport ? (
    <MobileToolbarDisclosure
      label={exportImport.label ?? t('ui:table.exportImport', 'Export & import')}
      icon={exportImport.icon ?? 'export'}
      open={optionsOpen}
      onOpenChange={setOptionsOpen}
      className="relative [&>[role=region]]:absolute! [&>[role=region]]:right-0 [&>[role=region]]:top-full [&>[role=region]]:z-20 [&>[role=region]]:h-auto! [&>[role=region]]:overflow-visible! [&>[role=region]]:w-max"
      panelClassName="mt-1 shadow-md"
    >
      <div className="flex flex-col items-stretch gap-2">{exportImport.content}</div>
    </MobileToolbarDisclosure>
  ) : null;

  const layoutSwitch = layouts ? (
    <ViewToggle
      options={layouts.options}
      value={layouts.value}
      onChange={layouts.onChange}
      ariaLabel={layouts.ariaLabel}
    />
  ) : null;

  // On a wide screen the layout switch rides the toolbar row's far end; the title band keeps the page actions.
  const hasDesktopHeaderControls = Boolean(headerSecondaryActions || exportImportMenu);
  // The wrapper stays whether or not the controls exist yet: when the Export & import menu appears
  // (after the first read), the primary action must keep its place in the tree, or a click that is
  // already under way lands on a button that has just been replaced.
  const headerAction = isAssembled && isWideAssembled && (hasDesktopHeaderControls || primaryAction) ? (
    <span className="flex flex-wrap items-center gap-2">
      {hasDesktopHeaderControls && (
        <span data-testid="list-page-header-controls" className="flex flex-wrap items-center gap-2">
          {headerSecondaryActions}
          {!hideHeader && exportImportMenu}
        </span>
      )}
      {primaryAction}
    </span>
  ) : (
    primaryAction
  );

  // --- Assembled toolbar (desktop & narrow) ---
  const hasAssembledToolbar = Boolean(
    searchConfig || viewsConfig || filterBuilder || filterBuilderPending || showGroup || showColumns
    || (isWideAssembled && (layoutSwitch || (hideHeader && exportImportMenu)))
    || (!isWideAssembled && (layoutSwitch || headerSecondaryActions || exportImport)),
  );

  const viewsMenu = Boolean(viewsConfig && !viewsConfig.pending && viewsConfig.semantics === 'menu');

  const renderSearchField = (containerClassName: string) =>
    searchConfig ? (
      <SearchMini
        placeholder={searchConfig.placeholder ?? searchConfig.ariaLabel}
        aria-label={searchConfig.ariaLabel}
        disabled={searchConfig.pending}
        aria-busy={searchConfig.pending ? 'true' : undefined}
        value={searchConfig.value}
        onChange={(e) => searchConfig.onChange(e.target.value)}
        searchSurface={searchConfig.searchSurface}
        module={searchConfig.module}
        resultCount={searchConfig.resultCount}
        containerClassName={containerClassName}
      />
    ) : null;

  const renderViewPills = (toggleClassName?: string) => {
    if (!viewsConfig) return null;
    if (viewsConfig.pending) {
      return (
        <div
          data-testid={viewsConfig.pendingTestId ?? 'list-page-views-pending'}
          role="group"
          aria-label={`${viewsConfig.ariaLabel} loading`}
          aria-busy="true"
          className="flex h-8 min-w-full items-center gap-4 overflow-hidden"
        >
          {viewsConfig.options.map((_, index) => (
            <span
              key={index}
              aria-hidden="true"
              className={cn('h-4 shrink-0 rounded-md bg-muted', index === 0 ? 'w-12' : 'w-16')}
            />
          ))}
        </div>
      );
    }
    if (viewsConfig.semantics === 'menu') {
      return (
        <>
          <NativeSelect
            aria-label={viewsConfig.ariaLabel}
            size="sm"
            value={viewsConfig.value}
            onChange={(e) => viewsConfig.onChange(e.target.value)}
            className="shrink-0 font-medium max-sm:max-w-24"
          >
            {viewsConfig.options.map((o) => (
              <option key={o.value} value={o.value}>{[o.count === undefined ? o.label : `${o.label} ${o.count}`, o.detail].filter(Boolean).join(' · ')}</option>
            ))}
          </NativeSelect>
          {viewsConfig.savedViewsSlot}
        </>
      );
    }
    return (
      <ViewToggle
        variant="segmented"
        className={viewsConfig.horizontal ? 'flex-nowrap' : toggleClassName}
        options={viewsConfig.options}
        value={viewsConfig.value}
        onChange={viewsConfig.onChange}
        ariaLabel={viewsConfig.ariaLabel}
        semantics={viewsConfig.semantics ?? 'tabs'}
      />
    );
  };

  // Pending: the real control, inert, so the slot already has the width (and the line wrap) the resolved one will have
  // in either language. Only a caller with no control to show gets the bare bar.
  const renderFilterBuilder = () => filterBuilderPending ? (
    <div
      data-testid="list-page-filter-pending"
      aria-busy="true"
      aria-hidden="true"
      inert
      className={filterBuilder ? 'pointer-events-none opacity-50' : 'h-8 min-w-[8rem] max-w-full rounded-md bg-muted max-sm:h-11'}
    >
      {filterBuilder}
    </div>
  ) : filterBuilder;

  const renderGroupControl = () =>
    showGroup && groupConfig ? (
      <div className="flex min-w-0 shrink-0 items-center gap-1.5">
        <NativeSelect
          id="list-page-group-by"
          size="sm"
          aria-label={groupConfig.label}
          value={groupConfig.value}
          onChange={(e) => groupConfig.onChange(e.target.value)}
          disabled={groupConfig.pending}
          aria-busy={groupConfig.pending ? 'true' : undefined}
        >
          {groupConfig.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </NativeSelect>
      </div>
    ) : null;

  const renderAssembledToolbar = () => {
    if (!hasAssembledToolbar) return null;

    if (!isWideAssembled) {
      // The group-by select is a secondary control: on a phone it lives in Options, not on a row of its own.
      const hasOptions = Boolean(layoutSwitch || headerSecondaryActions || exportImport || showColumns || showGroup || filterBuilder || filterBuilderPending || viewsMenu);
      const optionsMenu = hasOptions ? (
        <ListFilterCountContext.Provider value={reportFilterCount}>
        <MobileToolbarDisclosure
          label={mobileOptionsLabel ?? t('ui:table.options', 'Options')}
          count={activeFilterCount + Object.values(filterCounts).reduce((sum, count) => sum + count, 0)}
          keepMounted
          open={optionsOpen}
          onOpenChange={setOptionsOpen}
          className="relative shrink-0 ml-auto [&>[role=region]]:absolute! [&>[role=region]]:right-0 [&>[role=region]]:top-full [&>[role=region]]:z-20 [&>[role=region]]:h-auto! [&>[role=region]]:overflow-visible! [&>[role=region]]:w-[min(20rem,calc(100vw-2rem))]"
          panelClassName="mt-1 shadow-md"
          closeOnSelectChange={showGroup}
        >
          <div className="flex w-full min-w-0 flex-col gap-3">
            {viewsMenu && <div data-testid="list-page-mobile-views">{renderViewPills()}</div>}
            {(filterBuilder || filterBuilderPending) && <div data-testid="list-page-mobile-filters">{renderFilterBuilder()}</div>}
            {renderGroupControl()}
            {layouts && (
              <div data-testid="list-page-mobile-view-scroll" className="min-w-0 max-w-full overflow-x-auto">
                <ViewToggle
                  className="flex-wrap"
                  options={layouts.options}
                  value={layouts.value}
                  onChange={(v) => {
                    layouts.onChange(v);
                    setOptionsOpen(false);
                  }}
                  ariaLabel={layouts.ariaLabel}
                />
              </div>
            )}
            {(headerSecondaryActions || exportImport || showColumns) && (
              <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
                {headerSecondaryActions}
                {exportImport?.content}
                {showColumns && columnsConfig && <ColumnChooser {...columnsConfig} />}
              </div>
            )}
          </div>
        </MobileToolbarDisclosure>
        </ListFilterCountContext.Provider>
      ) : null;
      // Options joins the control row, so the status tabs keep the full width and are never covered.
      const hasControlRow = Boolean(searchConfig || filterBuilder || filterBuilderPending || optionsMenu || viewsMenu);
      return (
        <div data-testid="list-page-toolbar" className={mobileToolbarClassName}>
          <div data-testid={mobileToolbarTestId} className="flex w-full min-w-0 flex-col">
            {viewsConfig && !viewsMenu && (
              <div className="flex min-w-0 items-start gap-2 border-b px-3">
                <ScrollSelectedIntoView
                  value={viewsConfig.value}
                  className="flex min-w-0 items-center gap-2 overflow-x-auto [&_button]:whitespace-nowrap"
                >
                  {renderViewPills()}
                  {viewsConfig.savedViewsSlot}
                </ScrollSelectedIntoView>
              </div>
            )}
            {hasControlRow && (
              <Toolbar flat className="items-start">
                {searchConfig && (
                  <div data-testid="list-page-mobile-search-row" className="min-w-0 flex-1">
                    {renderSearchField('w-full min-w-0')}
                  </div>
                )}
                {optionsMenu}
              </Toolbar>
            )}
          </div>
        </div>
      );
    }

    const hasControls = Boolean(
      viewsMenu || searchConfig || filterBuilder || filterBuilderPending || showGroup || showColumns || layoutSwitch || (hideHeader && exportImportMenu),
    );
    return (
      <div data-testid="list-page-toolbar">
        {viewsConfig && !viewsMenu && (
          <div
            data-testid="status-filter-scroll"
            className={cn(
              'flex min-w-0 max-w-full items-center gap-2 border-b px-3',
              viewsConfig.horizontal ? 'overflow-x-auto [&_button]:whitespace-nowrap' : 'flex-wrap',
            )}
          >
            {renderViewPills('flex-wrap')}
            {viewsConfig.savedViewsSlot}
          </div>
        )}
        {hasControls && (
          <Toolbar flat className={desktopToolbarClassName}>
            <div data-testid={desktopToolbarTestId} className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-2">
              {viewsMenu && renderViewPills()}
              {renderSearchField('w-56 shrink-0')}
              {/* Floor at the slot's own fit-content width (the widest control inside, e.g. a longer
                  locale's `+ Tambah filter` button): flex-basis 0 with a `min-w-0` floor let the row
                  shrink the slot under the Group select instead of wrapping it (#1202). The row is
                  `flex-wrap`, so a slot that no longer fits flows to the next line, uncut. */}
              {(filterBuilder || filterBuilderPending) && (
                <div className="min-w-fit max-w-full flex-1">{renderFilterBuilder()}</div>
              )}
              {renderGroupControl()}
              {showColumns && columnsConfig && <ColumnChooser {...columnsConfig} />}
              {/* An embedded list hides its header, so its Export & import menu lives in the toolbar. */}
              {hideHeader && exportImportMenu}
              {layoutSwitch && <div className="ms-auto shrink-0">{layoutSwitch}</div>}
            </div>
          </Toolbar>
        )}
      </div>
    );
  };

  // --- Legacy toolbar (preserved verbatim for unmigrated callers) ---
  const hasLegacyToolbar = Boolean(
    filters || search || secondaryFilter || exportAction || importAction || view || mobileToolbar,
  );
  const useLegacyMobileToolbar = Boolean(mobileToolbar) && isBelowLegacyMobileBreakpoint;

  const renderLegacyToolbar = () => {
    if (!hasLegacyToolbar) return null;
    if (useLegacyMobileToolbar) {
      return (
        <Toolbar
          flat
          data-testid="list-page-toolbar"
          className={`flex-col items-stretch gap-2.5 ${mobileToolbarClassName ?? ''}`}
        >
          {mobileToolbar}
        </Toolbar>
      );
    }
    if (phone) {
      return (
        <Toolbar flat data-testid="list-page-toolbar" className="flex items-center gap-2">
          {search && <div className="min-w-0 flex-1">{search}</div>}
          <Button variant="outline" onClick={() => setFiltersOpen(true)}>
            {t('ui:filters', 'Filters')}
          </Button>
          <Drawer open={filtersOpen} onClose={() => setFiltersOpen(false)} title={t('ui:filters', 'Filters')}>
            <div className="space-y-4">
              {filters}
              {secondaryFilter}
              <div className="flex flex-wrap gap-2">
                {view}
                {exportAction}
                {importAction}
              </div>
            </div>
          </Drawer>
        </Toolbar>
      );
    }
    return (
      <Toolbar
        flat
        data-testid="list-page-toolbar"
        className={`grid min-w-0 grid-cols-1 gap-2 ${search ? 'md:grid-cols-[minmax(0,1fr)_220px_auto]' : 'md:grid-cols-[minmax(0,1fr)_auto]'} md:items-center ${desktopToolbarClassName ?? ''}`}
      >
        {(filters || secondaryFilter) && (
          <div
            data-testid="list-page-filter-group"
            className="flex min-w-0 max-w-full flex-wrap items-center gap-2 overflow-x-auto [&>*]:max-w-full md:col-start-1 md:row-start-1"
          >
            {filters}
            {secondaryFilter}
          </div>
        )}
        {search && (
          <div data-testid="list-page-search-group" className="min-w-0 md:col-start-2 md:row-start-1">
            {search}
          </div>
        )}
        {(view || exportAction || importAction) && (
          <div
            data-testid="list-page-action-group"
            className={`flex min-w-0 flex-wrap items-center gap-2 ${search ? 'md:col-start-3' : 'md:col-start-2'} md:row-start-1`}
          >
            {view && (
              <div data-testid="list-page-view" className="shrink-0">
                {view}
              </div>
            )}
            {exportAction}
            {importAction}
          </div>
        )}
      </Toolbar>
    );
  };

  const hasPager = Boolean(pagination && paginationTotal !== undefined);
  // The footer always reads "Showing x of y" when the counts are known; a pager already states its own range.
  const showingFooterText = !hasPager && tableFooters === 0 ? showingText
    ?? (count !== undefined && total !== undefined
      ? t('ui.listPage.showingOf', 'Showing {{count}} of {{total}}', { count, total })
      : null) : null;

  // Cards and figures share the list frame; the summary renders their dividing strip.
  const summaryConfig = summary && typeof summary === 'object' && !React.isValidElement(summary) ? (summary as ListSummaryConfig) : null;
  const figureCards = summaryConfig?.cards?.length ? summaryConfig.cards : null;
  const figureTiles = summaryConfig?.tiles?.length ? summaryConfig.tiles : null;
  const summaryInCard = summaryConfig && (figureCards || figureTiles) ? { ...summaryConfig, cards: undefined, tiles: undefined } : summary;
  const hasListChrome = Boolean(
    description || summaryInCard || banner || (isAssembled ? hasAssembledToolbar : hasLegacyToolbar)
    || bulkBar || showing || showingFooterText || hasPager,
  );

  return (
    <div className={cnMerge('min-w-0', className)}>
      {/* The card frames the list controls and the list under them. A page with no list controls (sections, settings,
          its own cards) gets no outer card, so its content is not pressed against a card edge or drawn as a card inside
          a card. Such a page puts each table in its own section card. */}
      <Card className={cn('min-w-0 gap-0 overflow-visible bg-card py-0', !hasListChrome && BARE)}>
      <div className="min-w-0 rounded-xl">
      {!hideHeader && (
        <PageHeader
          framed={hasListChrome}
          className={hasListChrome ? "border-b" : "mb-3"}
          data-testid="list-page-header"
          title={title}
          headingLevel={effectiveHeadingLevel}
          help={help}
          helpSubject={helpSubject}
          action={headerAction}
          count={count}
        />
      )}
      {sectionNavigation}
      {figureTiles && summaryConfig && (
        <section aria-label={summaryConfig.tilesLabel} data-testid={summaryConfig.tilesTestId ?? 'list-page-figure-tiles'}>
          <StatTiles tiles={figureTiles} columns={4} />
        </section>
      )}
      {figureCards && <ListPageSummary summary={{ cards: figureCards, summaryLabel: summaryConfig?.summaryLabel, collapsibleOnPhone: summaryConfig?.collapsibleOnPhone }} embedded={embedded} />}
        {description && <p className="max-w-[68ch] border-b px-3 py-2 text-sm text-muted-foreground">{description}</p>}

        {summaryInCard && <ListPageSummary summary={summaryInCard} embedded={embedded} flush={summaryFlush} />}
        {summaryPortal && <div ref={setSummaryTarget} className="empty:hidden border-b" />}
        {banner && <div className="min-w-0 px-3 py-2 empty:hidden">{banner}</div>}

        {isAssembled ? renderAssembledToolbar() : renderLegacyToolbar()}

        {bulkBar}

        <ListFooterContext.Provider value={{ frameHasPager: hasPager, registerTableFooter }}>
          <ListSummaryTargetContext.Provider value={summaryPortal ? summaryTarget : null}>{children}</ListSummaryTargetContext.Provider>
        </ListFooterContext.Provider>

        {showingFooterText && (
          <p
            data-testid={isWideAssembled ? 'list-page-showing' : mobileCountTestId}
            aria-live="polite"
            className="border-t px-3 py-2 text-xs text-muted-foreground tabular-nums"
          >
            {showingFooterText}
          </p>
        )}
        {hasPager && pagination && (
          <PaginationFooter
            pagination={pagination}
            total={paginationTotal as number}
            shown={paginationShown ?? 0}
          />
        )}
      </div>
      </Card>
    </div>
  );
};
