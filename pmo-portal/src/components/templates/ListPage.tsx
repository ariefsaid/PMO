import React, { useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { InsideListCard } from '@/src/components/blocks/insideListCard';
import { EmptyCreateContext } from '@/src/components/blocks/emptyCreate';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { SearchMini, Toolbar } from '@/src/components/templates/table/DataTable';
import { SettledText } from '@/src/components/templates/table/SettledText';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { Card } from '@/src/components/shadcn/card';
import { NativeSelect } from '@/src/components/shadcn/native-select';
import { cn as cnMerge } from '@/src/components/shadcn/cn';
import { PageHeader } from './PageHeader';
import { DashboardPage } from './DashboardPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { ViewToggle, type ViewOption } from '@/src/components/blocks/ViewToggle';
import { MobileToolbarDisclosure } from '@/src/components/blocks/MobileToolbarDisclosure';
import { ColumnChooser } from '@/src/components/templates/table/ColumnChooser';
import { PaginationFooter, type PaginationState } from '@/src/components/templates/table/PaginationFooter';
import { extractNodeText } from '@/src/components/templates/table/dataTableSort';
import { ListPhoneSortContext } from '@/src/components/templates/table/ListPhoneSortContext';
import { ListFooterContext } from '@/src/components/templates/table/ListFooterContext';
import { ListFilterCountContext } from '@/src/components/templates/table/ListFilterCountContext';
import { ListSummaryTargetContext } from './ListSummaryTargetContext';
import { ListPageSummary, type ListSummaryConfig, type ListSummaryFigure } from './ListPageSummary';
import type { ListColumnsConfig } from '@/src/components/templates/table/useColumnVisibility';
import type { IconName } from '@/src/components/blocks/Icon';
import { cn } from '@/src/lib/ui/cn';
import type { FirstContentState } from '@/src/components/shell/firstContentState';

const Drawer = lazyWithPreload(() => import('./Drawer').then((module) => ({ default: module.Drawer })));

export type { ListSummaryConfig, ListSummaryFigure };

const EmbeddedExportTarget = React.createContext<HTMLElement | null>(null);

export interface ListLayoutConfig<L extends string = string> {
  options: ViewOption<L>[];
  value: L;
  onChange(layout: L): void;
  ariaLabel: string;
  variant?: 'segmented' | 'line';
  semantics?: 'tabs' | 'toggle';
  /** Draw every option as its icon only (names stay for screen readers). */
  iconOnly?: boolean;
}

export interface ListSearchConfig {
  value: string;
  onChange: (value: string) => void;
  /** An address-owned search: the box holds the typed text, and `onChange` runs once typing settles. */
  settled?: boolean;
  /** With `settled`: change it to drop typed text that has not settled yet (a Clear button). */
  resetKey?: number;
  /** Keep the search slot present but inert while its owning list is loading. */
  pending?: boolean;
  placeholder?: string;
  ariaLabel: string;
  searchSurface?: string;
  module?: string;
  resultCount?: number;
  /** On a wide screen, draw the field at the right of the title row instead of in the toolbar. Narrow screens keep it in the toolbar. */
  inHeader?: boolean;
  /** A search whose placeholder is long gets a wider field when the row has room for it. */
  wide?: boolean;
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
   * Kept for callers migrating from tabs and toggles; views now share one compact menu in the toolbar.
   */
  semantics?: 'tabs' | 'toggle' | 'menu';
  /** Hold the closed menu to a short width on a wide screen, so a long toolbar keeps one row. */
  compact?: boolean;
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
  /** Width class for the select, for a page that needs its toolbar on one row. */
  className?: string;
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
  /** Dashboard pages place their common header and figure row above the list surface. */
  dashboard?: boolean;
  /** On phones, put the work list before a dashboard summary. */
  dashboardFiguresAfterOnPhone?: boolean;
  /** Optional phone-only controls and placement for a list-specific layout. */
  phoneListControls?: React.ReactNode;
  /** On a phone the figure strip follows the list (E09-REQ-20). Default: yes. */
  phoneSummaryAfterList?: boolean;
  /** On a phone the figure strip sits under the control row and above the list, inside the card. Default: no (it sits above the controls). */
  phoneSummaryBelowControls?: boolean;
  /** The notice line sits under the figure strip instead of above it. Default: above. */
  summaryNoticeBelowSummary?: boolean;
  /** On a phone the primary action stays at the right of the title (the default); pass false to let it drop under a long title. */
  headerActionBesideOnPhone?: boolean;
  /** On a wide screen the layout switch rides the title row beside the page actions, so a long toolbar keeps one row. */
  layoutsInHeader?: boolean;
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
  /** Supporting status beneath the page title. */
  headerSubtitle?: React.ReactNode;
  /** A long supporting line wraps under the title and the primary action stays on the title row. */
  headerKeepsAction?: boolean;
  /** The page's ONE help control (what a definition on this screen means). */
  help?: React.ReactNode;
  /** Names the help button when the title is not plain text. */
  helpSubject?: string;
  /**
   * Optional result count chip riding alongside the title. Rendered only when a
   * number is supplied (0 still renders, so an empty list reads "0").
   */
  count?: number;
  /** A descriptive count line in the card header, using the same count as the list. */
  countLine?: React.ReactNode;
  /** Previous results are still on screen while the next query loads. Keep search editable. */
  resultsPending?: boolean;
  /** Total count before filters. */
  total?: number | string;
  /**
   * The single per-screen primary CTA ("New <Entity>" / "Raise request" / …),
   * gated by the consumer. Lives top-right in the header row. It is hidden while the list's empty state offers the
   * same create action (`action.create`), so pass only that action here.
   */
  primaryAction?: React.ReactNode;
  /** Controls drawn just before the primary action (an import, a settings link). They stay when the list is empty. */
  besidePrimaryAction?: React.ReactNode;
  /** Route navigation directly below the page header and outside the list card. */
  sectionNavigation?: React.ReactNode;

  // --- Assembled list block config-driven API (#3278) ---
  /** Layout switcher (table, cards, calendar, board, timeline) in the header on desktop, Options on narrow. */
  layouts?: ListLayoutConfig<string>;
  /** Single Export & import menu in the header (icon + label per #3270) on desktop, Options on narrow. */
  exportImport?: ListExportImportConfig;
  /** Allow an embedded list to place its export control in this header. */
  embeddedExportToHeader?: boolean;
  /** Place an embedded export in the parent's existing phone Options panel. */
  embeddedExportToOptions?: boolean;
  /** Controls of the layout on screen, right after the layout switch (in Options on a narrow screen). */
  layoutControls?: React.ReactNode;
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
  /** Draw the status views on their own row above the other controls, so the layout switch stays on the controls' row. */
  viewsOwnRow?: boolean;
  /** Config-driven `+ Add filter` chips and Clear all control. */
  filterBuilder?: React.ReactNode;
  /** Active filters outside the shared chip builders. */
  activeFilterCount?: number;
  /** Defer the narrow-screen builder until Options opens; activeFilterCount must include its rules. */
  deferMobileFilterBuilder?: boolean;
  /** Reserve the filter row with an inert placeholder until the filter block is ready. */
  filterBuilderPending?: boolean;
  /** Config-driven Group selector in the toolbar. */
  groupConfig?: ListGroupConfig<string>;
  /** Config-driven Columns chooser in the toolbar (persisted per person, per list). */
  columnsConfig?: ListColumnsConfig;
  /** "Showing n of N" count at the right edge of the toolbar. */
  showing?: ListShowingConfig;
  /**
   * The list count placed at the right end of the toolbar row (right-aligned in the narrow
   * toolbar) instead of the header count line and footer count line, which are then suppressed.
   */
  toolbarCount?: React.ReactNode;
  /** A longer count line (the sum with its parts) drawn in the footer when the toolbar carries the short count. */
  footerCount?: React.ReactNode;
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
  /** A primary phone filter that must stay visible outside the Options menu. */
  mobilePrimaryFilter?: React.ReactNode;
  /** On a phone, this is the whole control row: it replaces the views, the filter builder and Options. Wider screens ignore it. */
  phoneControls?: React.ReactNode;
  /** Viewport width at which the canonical desktop toolbar replaces `mobileToolbar` (default 768px). */
  mobileToolbarBreakpoint?: number;
  /** Page-specific desktop toolbar layout refinements. */
  desktopToolbarClassName?: string;
  /** Page-specific phone toolbar layout refinements. */
  mobileToolbarClassName?: string;

  /** Keep the list card when its current state has no toolbar or pager. */
  forceFrame?: boolean;

  /** Side padding for the card's body. On by default with `forceFrame`, whose body is more than one table.
   *  Switch it off only when a table or list must reach the card's edge, or the body pads itself. */
  bodyInset?: boolean;

  /** Embedded under a page that already names the list (a switch labels it): no second title, help or count chip. */
  hideHeader?: boolean;

  /** Optional banner (e.g. an in-use delete `GateNotice` or finding line) above the toolbar. */
  banner?: React.ReactNode;
  /** A one-line notice about the strip itself (a figure hidden for this role), drawn above the figures. */
  summaryNotice?: React.ReactNode;
  /** True while the list body shows a failure: the body keeps the height it had when it last showed rows, so the page does not jump. */
  keepBodyHeight?: boolean;
  /** Body — the table / board / cards / calendar render + list states. */
  children?: React.ReactNode;
  /** Marks this page as the screen's first content, for the reads that wait for it. Give it `firstContentState(query)`. */
  firstContent?: FirstContentState;
  /** Optional inset for a non-table body, such as a form in the page frame. */
  bodyClassName?: string;
  className?: string;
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
  dashboard = false,
  dashboardFiguresAfterOnPhone = false,
  title,
  headingLevel = 1,
  embedded = false,
  help,
  helpSubject,
  description,
  headerSubtitle,
  headerKeepsAction = false,
  count: resultCount,
  countLine,
  resultsPending = false,
  total,
  primaryAction: createAction,
  besidePrimaryAction,
  sectionNavigation,
  layouts,
  exportImport,
  embeddedExportToHeader = false,
  embeddedExportToOptions = false,
  layoutControls,
  headerSecondaryActions,
  summary,
  summaryPortal = false,
  summaryFlush = false,
  phoneListControls,
  phoneSummaryAfterList: phoneSummaryAfterListProp,
  phoneSummaryBelowControls = false,
  summaryNoticeBelowSummary = false,
  headerActionBesideOnPhone = true,
  layoutsInHeader = false,
  searchConfig,
  viewsConfig,
  viewsOwnRow = false,
  filterBuilder,
  activeFilterCount = 0,
  deferMobileFilterBuilder = false,
  filterBuilderPending = false,
  groupConfig,
  columnsConfig,
  showing,
  toolbarCount,
  footerCount,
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
  mobilePrimaryFilter,
  phoneControls,
  mobileToolbarBreakpoint = 768,
  desktopToolbarClassName,
  mobileToolbarClassName,
  hideHeader = false,
  forceFrame = false,
  bodyInset = forceFrame,
  banner,
  summaryNotice,
  keepBodyHeight,
  children,
  bodyClassName,
  className,
  firstContent,
}) => {
  const { t } = useTranslation(['common', 'ui']);
  const count = resultsPending ? undefined : resultCount;
  const phone = !useIsDesktop(640);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterDrawerRequested, setFilterDrawerRequested] = useState(false);
  const [tableFooters, setTableFooters] = useState(0);
  const [emptyCreates, setEmptyCreates] = useState(0);
  const parentEmptyCreate = React.useContext(EmptyCreateContext);
  const registerEmptyCreate = React.useCallback(() => {
    setEmptyCreates((count) => count + 1);
    return () => setEmptyCreates((count) => count - 1);
  }, []);
  // One create action (#2956): the empty state's button stands in for the header's.
  const shownCreate = emptyCreates > 0 ? undefined : createAction;
  const primaryAction = besidePrimaryAction
    ? <span className="flex flex-wrap items-center gap-2">{besidePrimaryAction}{shownCreate}</span>
    : shownCreate;
  const [filterCounts, setFilterCounts] = useState<Record<string, number>>({});
  const parentExportTarget = React.useContext(EmbeddedExportTarget);
  // A list inside another list's card draws no card of its own: its square, white corners would show over the outer card's rounded ones.
  const insideListCard = React.useContext(InsideListCard);
  const [exportTarget, setExportTarget] = useState<HTMLElement | null>(null);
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
  const [optionsEverOpened, setOptionsEverOpened] = useState(false);

  const isAssembled = Boolean(
    layouts || exportImport || embeddedExportToHeader || headerSecondaryActions || summary
    || searchConfig || viewsConfig || filterBuilder || filterBuilderPending || groupConfig || columnsConfig || showing || toolbarCount != null,
  );

  const isWideAssembled = useIsDesktop(toolbarBreakpoint);
  const isBelowLegacyMobileBreakpoint = !useIsDesktop(mobileToolbarBreakpoint);

  const optionsOpen = exportImport?.open !== undefined ? exportImport.open : internalOptionsOpen;
  React.useEffect(() => { if (optionsOpen) setOptionsEverOpened(true); }, [optionsOpen]);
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
      variant={layouts.variant ?? 'segmented'}
      semantics={layouts.semantics}
      // Three or more icon layouts draw as icons: their names stay for screen readers, and the toolbar keeps one row.
      labelClassName={layouts.iconOnly || (layouts.options.length >= 3 && layouts.options.every((option) => option.icon)) ? 'sr-only' : undefined}
    />
  ) : null;

  const renderSearchField = (containerClassName: string) => {
    if (!searchConfig) return null;
    const field = (value: string, onChange: (value: string) => void) => (
      <SearchMini
        placeholder={searchConfig.placeholder ?? searchConfig.ariaLabel}
        aria-label={searchConfig.ariaLabel}
        disabled={searchConfig.pending}
        aria-busy={searchConfig.pending ? 'true' : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        searchSurface={searchConfig.searchSurface}
        module={searchConfig.module}
        resultCount={resultsPending ? undefined : searchConfig.resultCount}
        containerClassName={containerClassName}
      />
    );
    return searchConfig.settled
      ? <SettledText key={searchConfig.resetKey} value={searchConfig.value} onSettled={searchConfig.onChange}>{field}</SettledText>
      : field(searchConfig.value, searchConfig.onChange);
  };

  // On a wide screen the layout switch rides the toolbar row's far end; the title band keeps the page actions.
  const layoutInHeader = Boolean(layoutsInHeader && layoutSwitch && isWideAssembled && !hideHeader);
  const hasDesktopHeaderControls = Boolean(headerSecondaryActions || exportImportMenu || embeddedExportToHeader || layoutInHeader);
  // The wrapper stays whether or not the controls exist yet: when the Export & import menu appears
  // (after the first read), the primary action must keep its place in the tree, or a click that is
  // already under way lands on a button that has just been replaced.
  const searchInHeader = Boolean(searchConfig?.inHeader && isWideAssembled && !hideHeader);
  const headerAction = isAssembled && isWideAssembled && (hasDesktopHeaderControls || primaryAction || searchInHeader) ? (
    <span className="flex flex-wrap items-center gap-2">
      {searchInHeader && renderSearchField('w-64 shrink-0')}
      {hasDesktopHeaderControls && (
        <span data-testid="list-page-header-controls" className="flex flex-wrap items-center gap-2">
          {layoutInHeader && layoutSwitch}
          {headerSecondaryActions}
          {embeddedExportToHeader && <span ref={setExportTarget} />}
          {!hideHeader && exportImportMenu}
        </span>
      )}
      {primaryAction}
    </span>
  ) : embeddedExportToHeader && !embeddedExportToOptions ? (
    // On a phone the embedded list's Export & import still sits beside the page actions.
    <span className="flex flex-wrap items-center gap-2"><span ref={setExportTarget} />{primaryAction}</span>
  ) : (
    primaryAction
  );

  // --- Assembled toolbar (desktop & narrow) ---
  const localExport = hideHeader && parentExportTarget ? undefined : exportImport;
  const hasAssembledToolbar = Boolean(
    (searchConfig && !searchInHeader) || viewsConfig || filterBuilder || filterBuilderPending || showGroup || showColumns || toolbarCount != null
    || (phone && phoneControls)
    || (isWideAssembled && ((layoutSwitch && !layoutInHeader) || (hideHeader && !parentExportTarget && exportImportMenu)))
    || (!isWideAssembled && (layoutSwitch || headerSecondaryActions || localExport || embeddedExportToOptions)),
  );

  // Every list opens on an All view that shows its count: when a list gives no counts of its own, the first view
  // ("All") carries the unfiltered count.
  const allViewCount = showing?.total ?? (typeof total === 'number' ? total : count);
  const viewOptions = viewsConfig && allViewCount !== undefined
    && viewsConfig.options.every((o) => o.count === undefined)
    && ['', 'all', 'All', 'ALL'].includes(viewsConfig.options[0]?.value ?? 'x')
    ? viewsConfig.options.map((o, i) => i === 0 ? { ...o, count: allViewCount } : o)
    : viewsConfig?.options;

  const [phoneSortTarget, setPhoneSortTarget] = useState<HTMLElement | null>(null);

  const renderViewPills = (compact = false) => {
    if (!viewsConfig || !viewOptions) return null;
    if (viewsConfig.pending) {
      return (
        <div
          data-testid={viewsConfig.pendingTestId ?? 'list-page-views-pending'}
          role="group"
          aria-label={`${viewsConfig.ariaLabel} loading`}
          aria-busy="true"
          // The height of the tab strip and select that replace it, and no more width than they take (the real strip
          // is about 420px for seven English statuses), so the filters beside it keep their row when it lands.
          className="flex h-11 min-w-0 items-center gap-3 overflow-hidden"
        >
          {compact
            ? <span aria-hidden="true" className="h-8 w-32 shrink-0 rounded-md bg-muted" />
            : viewsConfig.options.map((_, index) => (
              <span
                key={index}
                aria-hidden="true"
                className={cn('h-4 shrink-0 rounded-md bg-muted', index === 0 ? 'w-10' : 'w-12')}
              />
            ))}
        </div>
      );
    }
    if (!compact && (viewsConfig.semantics === 'tabs' || viewsConfig.semantics === 'toggle')) {
      return (
        <div data-testid="status-filter-scroll" className="inline-flex min-w-0 max-w-full items-center gap-2">
          <ViewToggle
            options={viewOptions} value={viewsConfig.value} onChange={viewsConfig.onChange}
            ariaLabel={viewsConfig.ariaLabel} semantics={viewsConfig.semantics} showZeroCounts
            className={isWideAssembled ? undefined : 'h-auto flex-wrap gap-x-3 group-data-[orientation=horizontal]/tabs:h-auto [&>button]:min-h-11 [&>button]:px-0'}
          />
          {viewsConfig.savedViewsSlot}
        </div>
      );
    }
    return (
      <div data-testid="status-filter-scroll" className="inline-flex min-w-0 max-w-full items-center gap-2">
          <NativeSelect
            aria-label={viewsConfig.ariaLabel}
            size="sm"
            value={viewsConfig.value}
            onChange={(e) => viewsConfig.onChange(e.target.value)}
            className={cn('min-w-0 max-w-full font-medium [&>select]:pl-2.5 [&>select]:pr-7 [&>select]:text-ellipsis', viewsConfig.compact && 'lg:max-w-36')}
          >
            {viewOptions.map((o) => (
              <option key={o.value} value={o.value} data-testid={o.testId} aria-label={o.ariaLabel}>{[(o.count ?? (o.value === viewsConfig.value ? count : undefined)) === undefined ? o.label : `${o.label} ${o.count ?? count}`, o.detail].filter(Boolean).join(' · ')}</option>
            ))}
          </NativeSelect>
          {viewsConfig.savedViewsSlot}
      </div>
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
      <div className="flex min-w-0 shrink items-center gap-1.5">
        <NativeSelect
          id="list-page-group-by"
          size="sm"
          // As wide as the chosen option, so a long choice is read whole and an unchosen long one takes no room.
          // The padding is the view select's, which stands in the same row.
          className={cnMerge('min-w-fit max-w-full [&>select]:field-sizing-content [&>select]:pl-2.5 [&>select]:pr-7 [&>select]:text-ellipsis', groupConfig.className)}
          aria-label={groupConfig.label}
          value={groupConfig.value}
          onChange={(e) => groupConfig.onChange(e.target.value)}
          disabled={groupConfig.pending}
          aria-busy={groupConfig.pending ? 'true' : undefined}
        >
          {groupConfig.options.map((o) => <option key={o.value} value={o.value}>{o.value === 'none' ? groupConfig.label : o.label.includes(':') ? o.label : `${groupConfig.label}: ${o.label}`}</option>)}
        </NativeSelect>
      </div>
    ) : null;

  const busyToolbar = toolbarCount != null && activeFilterCount >= 2 && !viewsConfig;
  const renderAssembledToolbar = () => {
    if (!hasAssembledToolbar) return null;

    if (phone && phoneControls) {
      return (
        <div data-testid="list-page-toolbar" className={mobileToolbarClassName}>
          <div data-testid={mobileToolbarTestId} className="flex w-full min-w-0 flex-col px-3 py-2">{phoneControls}</div>
        </div>
      );
    }

    if (!isWideAssembled) {
      // The group-by select is a secondary control: on a phone it lives in Options, not on a row of its own.
      const hasOptions = Boolean(layoutSwitch || headerSecondaryActions || localExport || embeddedExportToOptions || showColumns || showGroup || filterBuilder || filterBuilderPending);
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
            {(filterBuilder || filterBuilderPending) && <div data-testid="list-page-mobile-filters">
              {(!deferMobileFilterBuilder || optionsOpen || optionsEverOpened) && (deferMobileFilterBuilder
                ? <ListFilterCountContext.Provider value={null}>{renderFilterBuilder()}</ListFilterCountContext.Provider>
                : renderFilterBuilder())}
            </div>}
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
                  variant={layouts.variant ?? 'segmented'}
                  semantics={layouts.semantics}
                />
              </div>
            )}
            {layoutControls}
            {(headerSecondaryActions || localExport || embeddedExportToOptions || showColumns) && (
              <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
                {headerSecondaryActions}
                {localExport?.content}
                {embeddedExportToOptions && <span ref={setExportTarget} data-export-inline />}
                {showColumns && columnsConfig && <ColumnChooser {...columnsConfig} />}
              </div>
            )}
          </div>
        </MobileToolbarDisclosure>
        </ListFilterCountContext.Provider>
      ) : null;
      const phoneRow = !(phone && phoneListControls) && Boolean(viewsConfig || optionsMenu);
      const hasControlRow = Boolean(searchConfig || filterBuilder || filterBuilderPending || optionsMenu || viewsConfig || toolbarCount != null);
      return (
        <div data-testid="list-page-toolbar" className={mobileToolbarClassName}>
          <div data-testid={mobileToolbarTestId} className="flex w-full min-w-0 flex-col">
            {hasControlRow && (
              <Toolbar flat className="flex-wrap items-center">
                {searchConfig && (
                  <div data-testid="list-page-mobile-search-row" className="flex min-w-0 basis-full flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1">{renderSearchField('w-full min-w-0')}</div>
                  </div>
                )}
                {phone && phoneListControls && <div data-testid="work-orders-phone-controls" className="flex w-full min-w-0 items-center gap-2">{phoneListControls}{optionsMenu}</div>}
                {phoneRow ? (
                  // The picture's phone row: the view, the sort and Options side by side, the count under them.
                  <div data-testid="list-page-phone-controls" className="flex w-full min-w-0 items-center gap-2">
                    {viewsConfig && <div data-testid="list-page-mobile-views" className="min-w-0 flex-1">{renderViewPills(true)}</div>}
                    <div ref={setPhoneSortTarget} data-testid="list-page-phone-sort" className="w-[4.75rem] min-w-0 flex-none empty:hidden" />
                    {optionsMenu}
                  </div>
                ) : viewsConfig && <div data-testid="list-page-mobile-views" className="min-w-0 max-w-full">
                  {renderViewPills(viewsConfig.options.length > 3)}
                </div>}
                {toolbarCount != null && <span data-testid="list-page-count" className={cn('text-control text-muted-foreground tabular-nums', phoneRow || (phone && phoneListControls) ? 'w-full text-end' : cn('shrink-0', !optionsMenu && 'ms-auto'))}>{toolbarCount}</span>}
                {!phoneRow && !(phone && phoneListControls) && optionsMenu}
              </Toolbar>
            )}
            {mobilePrimaryFilter && <div className="px-3 pt-2 pb-3">{mobilePrimaryFilter}</div>}
          </div>
        </div>
      );
    }

    const hasControls = Boolean(
      viewsConfig || (searchConfig && !searchInHeader) || filterBuilder || filterBuilderPending || showGroup || showColumns || (layoutSwitch && !layoutInHeader) || toolbarCount != null || (hideHeader && !parentExportTarget && exportImportMenu),
    );
    return (
      <div data-testid="list-page-toolbar">
        {hasControls && (
          <Toolbar flat className={desktopToolbarClassName}>
            <div data-testid={desktopToolbarTestId} className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-2 [&_[data-slot=button]]:h-8 [&_[data-slot=native-select]]:h-8">
              {viewsConfig && (viewsOwnRow ? <div className="basis-full">{renderViewPills()}</div> : renderViewPills())}
              {!searchInHeader && renderSearchField(busyToolbar ? 'w-40 shrink-0' : viewsConfig || layoutSwitch ? 'w-48 min-w-36 shrink' : searchConfig?.wide ? 'w-72 min-w-36 shrink' : 'w-56 min-w-36 shrink')}
              {/* Floor at the slot's own fit-content width (the widest control inside, e.g. a longer
                  locale's `+ Tambah filter` button): flex-basis 0 with a `min-w-0` floor let the row
                  shrink the slot under the Group select instead of wrapping it (#1202). The row is
                  `flex-wrap`, so a slot that no longer fits flows to the next line, uncut. */}
              {(filterBuilder || filterBuilderPending) && (
                <div className={busyToolbar
                  ? 'min-w-0 flex-1 overflow-x-auto py-1 [&_[data-slot=filters]]:w-max [&_[data-slot=filters]]:flex-nowrap [&_[role=toolbar]]:flex-nowrap [&_[data-slot=button-group-text]]:px-1.5'
                  : 'min-w-fit max-w-full flex-1'}>{renderFilterBuilder()}</div>
              )}
              {renderGroupControl()}
              {showColumns && columnsConfig && <ColumnChooser {...columnsConfig} compact={busyToolbar} />}
              {/* An embedded list without a parent header target keeps its export menu here. */}
              {hideHeader && !parentExportTarget && exportImportMenu}
              {((layoutSwitch && !layoutInHeader) || toolbarCount != null) && (
                <div className={cn('ms-auto flex items-center gap-x-2', layoutControls ? 'max-w-full flex-wrap justify-end gap-y-2' : 'shrink-0')}>
                  {!layoutInHeader && layoutSwitch}
                  {layoutControls}
                  {toolbarCount != null && <span data-testid="list-page-count" className="text-control text-muted-foreground tabular-nums">{toolbarCount}</span>}
                </div>
              )}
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
          {search && <div className="min-w-0 basis-full">{search}</div>}
          <Button variant="outline" onClick={() => { setFilterDrawerRequested(true); setFiltersOpen(true); }}>
            {t('ui:filters', 'Filters')}
          </Button>
          {filterDrawerRequested && <React.Suspense fallback={<span role="status">{t('common:ui.listState.loading', 'Loading…')}</span>}><Drawer open={filtersOpen} onClose={() => setFiltersOpen(false)} title={t('ui:filters', 'Filters')}>
            <div className="space-y-4">
              {filters}
              {secondaryFilter}
              <div className="flex flex-wrap gap-2">
                {view}
                {exportAction}
                {importAction}
              </div>
            </div>
          </Drawer></React.Suspense>}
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
  const distinctShowingTotal = hasPager && showing && showing.total !== paginationTotal;
  // A count placed in the toolbar replaces the header and footer count lines, so they do not repeat it.
  const showingFooterText = toolbarCount != null ? null
    : (!hasPager || distinctShowingTotal) && (tableFooters === 0 || Boolean(showing && showing.shown !== showing.total) || (count !== undefined && total !== undefined && count !== total)) && (showing ? showing.shown > 0 : count !== 0) ? showingText
    ?? (count !== undefined && total !== undefined
      ? t('ui.listPage.showingOf', 'Showing {{count}} of {{total}}', { count, total })
      : null) : null;

  // Cards and figures share the list frame; the summary renders their dividing strip.
  const summaryInCard = summary;
  const hasListChrome = Boolean(
    forceFrame || description || (!dashboard && summaryInCard) || banner || summaryNotice || (isAssembled ? hasAssembledToolbar : hasLegacyToolbar)
    || bulkBar || showing || showingFooterText || hasPager,
  );
  const headerCount = resultsPending
    ? <span role="status">{t('ui:listPage.updatingResults', 'Updating results…')}</span>
    : toolbarCount != null ? undefined
    : countLine ?? (count === undefined || !extractNodeText(title) ? undefined
      : count === 1 ? t('ui:listPage.singleResult', '1 result')
      : searchConfig?.value.trim() && searchConfig.resultCount === count
        ? t('ui:listPage.searchResults', { count, defaultValue: '{{count}} results' })
        : `${count} ${extractNodeText(title).toLocaleLowerCase()}`);
  const header = !hideHeader && (
    <PageHeader
      framed={!dashboard && hasListChrome}
      className={dashboard ? undefined : hasListChrome ? 'border-b' : 'mb-3'}
      data-testid="list-page-header"
      title={title}
      headingLevel={effectiveHeadingLevel}
      help={help}
      helpSubject={helpSubject}
      subtitleLine={dashboard ? <>{headerCount != null && <span data-testid="list-page-count" className="tabular-nums">{headerCount}</span>}{headerSubtitle}</> : headerSubtitle}
      action={headerAction}
      countAsLine
      keepActionBeside={headerKeepsAction}
      actionBesideOnPhone={headerActionBesideOnPhone && phone}
      count={dashboard ? undefined : headerCount}
    />
  );

  // E09-REQ-20: on a phone the figure strip follows the list, on a record's tab too (approved project picture, 23 Dec).
  const phoneSummaryAfterList = phoneSummaryAfterListProp ?? true;
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const bodyHeight = React.useRef(0);
  // The slot is `display: contents`, so its height is the sum of its children's.
  // Reading a height makes the browser lay out the page at once, so only a page that
  // passes `keepBodyHeight` does it, and once a frame, not on every redraw.
  React.useEffect(() => {
    if (keepBodyHeight !== false) return;
    const frame = requestAnimationFrame(() => {
      const height = Array.from(bodyRef.current?.children ?? []).reduce((sum, child) => sum + (child as HTMLElement).offsetHeight, 0);
      if (height > 0) bodyHeight.current = height;
    });
    return () => cancelAnimationFrame(frame);
  });
  const content = (
    <>
      <Card className={cn('min-w-0 gap-0 overflow-visible bg-card py-0 [--table-row-min-height:56px]', (!hasListChrome || insideListCard) && BARE, insideListCard && 'rounded-none',
        // On a phone the nested list's table frame is square with only its dividing line: more content follows inside the same outer card.
        insideListCard && phone && '[&_.rounded-b-lg.border-border]:rounded-none [&_.rounded-b-lg.border-border]:border-x-0 [&_.rounded-b-lg.border-border]:border-b-0')}>
      <div className="min-w-0 rounded-xl">
      {!dashboard && header}
      {!dashboard && sectionNavigation && <div className={hasListChrome ? 'px-3' : undefined}>{sectionNavigation}</div>}
        {description && <p className="max-w-[68ch] border-b px-3 py-2 text-sm text-muted-foreground">{description}</p>}

        {summaryNotice && !summaryNoticeBelowSummary && <div className="min-w-0 border-b px-3 py-2 empty:hidden">{summaryNotice}</div>}
        {!dashboard && summaryInCard && !(phone && (phoneSummaryAfterList || phoneSummaryBelowControls)) && <ListPageSummary summary={summaryInCard} embedded={embedded} flush={summaryFlush} />}
        {summaryPortal && !(phone && phoneSummaryAfterList) && <div ref={setSummaryTarget} className="empty:hidden border-b" />}
        {summaryNotice && summaryNoticeBelowSummary && <div className="min-w-0 border-b px-3 py-2 empty:hidden">{summaryNotice}</div>}
        {banner && <div className="min-w-0 px-3 py-2 empty:hidden">{banner}</div>}

        {isAssembled ? renderAssembledToolbar() : renderLegacyToolbar()}
        {!dashboard && summaryInCard && phone && phoneSummaryBelowControls && !phoneSummaryAfterList && <ListPageSummary summary={summaryInCard} embedded={embedded} flush={summaryFlush} />}

        {bulkBar}

        {/* A list without its own header reports to the page that draws the button. */}
        <EmptyCreateContext.Provider value={hideHeader && parentEmptyCreate ? parentEmptyCreate : registerEmptyCreate}>
        <ListFooterContext.Provider value={{ frameHasPager: hasPager || resultsPending, registerTableFooter }}>
          <EmbeddedExportTarget.Provider value={exportTarget}>
          <InsideListCard.Provider value={hasListChrome || insideListCard}>
            <ListPhoneSortContext.Provider value={phoneSortTarget}><ListSummaryTargetContext.Provider value={summaryPortal ? summaryTarget : null}>{bodyClassName ? <div className={bodyClassName}>{children}</div> : <div ref={bodyRef} data-testid="list-page-slot" style={keepBodyHeight && bodyHeight.current ? { minHeight: bodyHeight.current } : undefined} className={bodyInset ? 'min-w-0 px-3 pb-3' : cn(keepBodyHeight ? 'block' : 'contents', '[&>p]:px-3')}>{children}</div>}</ListSummaryTargetContext.Provider></ListPhoneSortContext.Provider>
          </InsideListCard.Provider>
          </EmbeddedExportTarget.Provider>
        </ListFooterContext.Provider>
        </EmptyCreateContext.Provider>

        {!resultsPending && showingFooterText && (
          <p
            data-testid={isWideAssembled ? 'list-page-showing' : mobileCountTestId}
            aria-live="polite"
            className="border-t px-3 py-2 text-xs text-muted-foreground tabular-nums"
          >
            {showingFooterText}
          </p>
        )}
        {!resultsPending && footerCount && (
          <p data-testid="list-page-footer-count" aria-live="polite" className="border-t px-3 py-2 text-xs text-muted-foreground tabular-nums">{footerCount}</p>
        )}
        {!resultsPending && hasPager && pagination && (
          <PaginationFooter
            pagination={pagination}
            total={paginationTotal as number}
            shown={paginationShown ?? 0}
          />
        )}
      </div>
      </Card>
      {!dashboard && phone && phoneSummaryAfterList && summaryPortal && <div ref={setSummaryTarget} className="mt-3 overflow-hidden rounded-card border border-border bg-card empty:hidden" />}
      {!dashboard && phone && phoneSummaryAfterList && summaryInCard && <div className="mt-3 overflow-hidden rounded-card border border-border bg-card"><ListPageSummary summary={summaryInCard} embedded={embedded} flush={summaryFlush} phoneRows /></div>}
    </>
  );

  return (
    <div className={cnMerge('min-w-0', className)} data-first-content={firstContent}>
      {hideHeader && parentExportTarget && exportImport && createPortal(parentExportTarget.hasAttribute('data-export-inline') ? exportImport.content : exportImportMenu, parentExportTarget)}
      {dashboard ? (
        <DashboardPage
          header={<>{header}{sectionNavigation}</>}
          figuresLabel={extractNodeText(title) ?? ''}
          tiles={[]}
          figureBandAfterOnPhone={dashboardFiguresAfterOnPhone}
          figureBand={summaryInCard && (React.isValidElement(summaryInCard) ? summaryInCard : <div className="overflow-hidden rounded-card border border-border bg-card"><ListPageSummary summary={summaryInCard} embedded={embedded} flush={summaryFlush} /></div>)}
        >
          {content}
        </DashboardPage>
      ) : content}
    </div>
  );
};
