import { LoginPage, TermsPage, PrivacyPage, ResetPasswordPage, UpdatePasswordPage, OAuthConsentPage } from './publicPages';
import { isPriceVisibilityResolved, subscribeHidePrices } from '@/src/lib/priceReadPath';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  useLocation,
  type DataRouter,
  type RouterState,
} from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { useTranslation } from 'react-i18next';
import { queryClient } from '@/src/lib/queryClient';
import { NavigationFeedback } from './src/components/shell/NavigationFeedback';
import { LoadingFallback } from './components/LoadingFallback';
import { DEFAULT_NS } from '@/src/lib/i18n';
import { RouteCatalogues } from '@/src/lib/i18n/RouteCatalogues';
import { RequireAuth } from '@/src/auth/RequireAuth';
import { RequireInviteAccepted } from '@/src/auth/RequireInviteAccepted';
import { AnalyticsProvider } from '@/src/lib/analytics';
import { ImpersonationBanner } from '@/src/auth/ImpersonationBanner';
import { useAuth } from '@/src/auth/useAuth';
import { useOperatorMembership } from '@/src/auth/useIsOperator';
import { AppShell } from '@/src/components/shell/AppShell';
import { ContextBar } from '@/src/components/shell/ContextBar';
import { PhoneNavBar } from '@/src/components/shell/PhoneNavBar';
import type { BreadcrumbPart } from '@/src/components/shell/Breadcrumb';
import type { TaskTrailContext } from '@/src/components/shell/routeMatch';
import { useCachedRecordLists } from '@/src/hooks/useCachedRecordLists';
import { useEffectiveRole, useOptionalRealRole } from '@/src/auth/impersonation';
import { usePrimaryRoutePrefetch } from '@/src/lib/usePrimaryRoutePrefetch';
import { ShellSyncs, EligibleImpersonationProvider, AnalyticsPlanSync } from '@/src/components/shell/ShellSyncs';
import { useBuiltInRoleKey, usePermission } from '@/src/auth/usePermission';
import { roleHasCapability } from '@/src/auth/builtInRoles';
import { UserRole } from './types';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { TOOLTIP_OPEN_DELAY_MS } from '@/src/components/blocks/tooltipDelay';
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import { EnvBadge } from '@/src/components/EnvBadge';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import { isLightAccount } from '@/src/auth/lightAccount';
import { LightShell } from '@/src/components/shell/LightShell';
import { DocumentViewerProvider } from '@/src/components/documents/DocumentViewerProvider';
import { useFeature } from '@/src/auth/useFeature';
import { useOrgFeatures } from '@/src/hooks/useOrgFeatures';
import { contextualListReturnNavigation, readListReturnContext } from '@/src/lib/listReturnContext';
import { useReturnNavigate } from '@/src/hooks/useListReturn';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
// A2 (ADR-0040): AssistantPanel + provider + hotkey — flag-gated, absent when off.
import { AgentRuntimeProvider } from '@/src/lib/agent/runtime/AgentRuntimeProvider';
import { useAgentRuntimeContext } from '@/src/lib/agent/runtime/AgentRuntimeContext';
import { AssistantPanelSlot } from '@/src/components/panel/AssistantPanelSlot';
import { useAssistantHotkey } from '@/src/hooks/useAssistantHotkey';
// ADR-0045 §3: live context (route/entity/selection) source for agent runs.
import { AgentContextProvider } from '@/src/lib/agent/context/AgentContextProvider';
import { useAgentContextPublisher } from '@/src/lib/agent/context/useAgentContext';
import { DeferredAccountMenu } from '@/src/components/shell/DeferredAccountMenu';
import { AfterFirstData } from '@/src/components/shell/AfterFirstData';
import { RailSlot } from '@/src/components/shell/RailSlot';
import { DeferredFeedbackWidget } from '@/src/components/shell/DeferredFeedbackWidget';
import { DeferredSurveyHost } from '@/src/components/shell/DeferredSurveyHost';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { useDeferredRoutePreload } from '@/src/components/shell/useDeferredRoutePreload';
import { afterPaintIdle } from '@/src/lib/afterPaintIdle';
import { withAccountingGroupCrumb } from '@/src/lib/admin/settingsGroups';

type RouteTable = typeof import('./appRoutes');
type RouteDataContext = import('./appRoutes').RouteDataContext;
// #3617 (F4b): the route table, its data preloaders, the route matching and the full icon set load beside the
// startup code instead of inside it. The entry starts this download (index.tsx); the frame reads it once it lands.
let routeTable: RouteTable | null = null;
let routeTableLoad: Promise<RouteTable> | null = null;
const routeTableListeners = new Set<() => void>();
// eslint-disable-next-line react-refresh/only-export-components -- the entry point starts the same download
export const loadRouteTable = (): Promise<RouteTable> => routeTableLoad ??= import('./appRoutes').then((module) => {
  routeTable = module;
  for (const listener of routeTableListeners) listener();
  return module;
});
const subscribeRouteTable = (listener: () => void) => {
  routeTableListeners.add(listener);
  void loadRouteTable().catch(() => undefined);
  return () => { routeTableListeners.delete(listener); };
};
const useRouteTable = (): RouteTable | null => React.useSyncExternalStore(subscribeRouteTable, () => routeTable, () => routeTable);
/** Start code at once; identity-scoped data is available only inside the authenticated shell. */
const preloadForPath = (pathname: string, context?: RouteDataContext): void => {
  if (routeTable) routeTable.preloadForPath(pathname, context);
  else void loadRouteTable().then((table) => table.preloadForPath(pathname, context), () => undefined);
};
/** The routes render once the route table lands; the shell around them draws at once. */
const AppRoutes: React.FC = () => {
  const table = useRouteTable();
  return table ? <table.AppRoutes /> : <LoadingFallback />;
};

// ── Lazy route chunks (lazyWithPreload: each carries an idempotent preload() —
//    #1834 fires it on nav-link hover/focus/pointerdown and on route entry, so
//    the chunk downloads in parallel with the route's data instead of after it) ─
// AppShell mounts the rail on wide signed-in screens and on drawer open elsewhere.
// Starting this import at module load would also fetch the rail on public and light-account routes.
const LazyRail = lazyWithPreload(() => import('@/src/components/shell/Rail').then((m) => ({ default: m.Rail })));
// Perf: the palette and cmdk are needed only once ⌘K / Search is first used. Own chunk, mounted on first open, then kept mounted.
const CommandPaletteHost = lazyWithPreload(() => import('@/src/components/shell/CommandPaletteHost').then((m) => ({ default: m.CommandPaletteHost })));
// #2494: every shared part in its states. Sample data only, so it needs no account. A production build has neither the route nor the file.
const ComponentGalleryPage = import.meta.env.VITE_COMPONENT_GALLERY ? lazyWithPreload(() => import('./src/gallery/ComponentGallery')) : null;

// eslint-disable-next-line react-refresh/only-export-components -- the route data rules read the same hash test
export const isWorkOrderChecksHash = (hash: string): boolean => /^#wo-(checks|inspections|closeout)$/.test(hash);
const preloadHref = (pathname: string, search: string, hash: string): string =>
  pathname + search + (/^\/work-orders\/[^/]+\/?$/.test(pathname) && isWorkOrderChecksHash(hash) ? hash : '');


/** Observe navigation before a React transition can wait for the destination to render. */
// eslint-disable-next-line react-refresh/only-export-components -- the shell and navigation tests use the same subscription
export function subscribeToRoutePreloads(router: DataRouter, preload: (href: string) => void): () => void {
  let previousHref: string | undefined;
  const onRoute = ({ navigation, location }: RouterState) => {
    const { pathname, search, hash } = navigation.location ?? location;
    const href = preloadHref(pathname, search, hash);
    if (href === previousHref) return;
    previousHref = href;
    preload(href);
  };
  const unsubscribe = router.subscribe(onRoute);
  onRoute(router.state);
  return unsubscribe;
}

const AppRouterContext = React.createContext<DataRouter | null>(null);

/** Compatibility entry for the former all-in-one Administration page. The route table mounts it; its role checks stay in this lint-listed file. */
export const AdministrationEntryRedirect: React.FC = () => {
  const { hash } = useLocation();
  const { role } = useAuth();
  const holdsPersonDocuments = roleHasCapability(useBuiltInRoleKey(), 'people_documents_view');
  const target = hash === '#budget-account-map'
    ? '/administration/accounting#budget-account-map'
    : hash === '#org-project-number-pattern'
      ? '/administration/projects#org-project-number-pattern'
      : role === 'Finance'
        ? '/administration/exchange-rates'
        // Walk G9: the roles the menu sends to the people register land there, not on Users (which refuses them).
        : role === 'Project Manager' || (role === 'Engineer' && holdsPersonDocuments)
          ? '/administration/people'
          : '/administration/users';
  return <Navigate to={target} replace />;
};


// ── Shell chrome (inside the workspace provider + AgentRuntimeProvider) ───────
// #3041: the palette chunk loads when the person first reaches for it: the shortcut or the search button opens it, and hovering or focusing
// the search button starts the same download early. No global pointer, key or timer prefetch runs on the opening screen.
const warmPalette = () => { void CommandPaletteHost.preload(); };

export const ShellChrome: React.FC = React.memo(function ShellChrome() {
  const realRole = useOptionalRealRole();
  const { effectiveRole } = useEffectiveRole();
  const priceVisibilityReady = React.useSyncExternalStore(subscribeHidePrices, isPriceVisibilityResolved, () => false);
  const location = useLocation();
  const { pathname, search, hash } = location;
  const router = React.useContext(AppRouterContext);
  const table = useRouteTable();
  usePrimaryRoutePrefetch(router, effectiveRole);
  const { currentUser, session, loading } = useAuth();
  const orgId = currentUser?.org_id;
  const may = usePermission();
  const canViewWorkOrderPlan = may('view', 'workOrderPlan');
  const canReadClaims = may('view', 'progressClaim');
  const canViewBilling = may('view', 'salesInvoice');
  const preload = useCallback((href: string) => {
    // #3392: access travels while the price answer is still in flight, so the price-free project row read
    // starts at the page commit instead of behind the answer. The price-bearing reads stay gated on the
    // resolved answer inside the preloaders; priceVisibilityReady re-fires this preload for the current
    // route the moment the answer lands, so those reads still start without a navigation.
    preloadForPath(href, orgId && currentUser ? { orgId, client: queryClient, canViewWorkOrderPlan, canReadClaims, canViewBilling, viewer: currentUser, overviewAccess: !loading && session ? { may, realRole } : undefined } : undefined);
  // #3392: priceVisibilityReady stays a dependency though the body no longer reads it — its flip re-creates this callback so the subscription effect below re-fires the route preload and the masked reads start the moment the answer lands.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the deliberate retrigger above
  }, [orgId, canViewWorkOrderPlan, canReadClaims, canViewBilling, currentUser, may, realRole, loading, session, priceVisibilityReady]);
  const firstContentReady = useAfterFirstData();
  const preloadOnIntent = useDeferredRoutePreload(preload, firstContentReady);
  useEffect(() => {
    if (!firstContentReady || (pathname !== '/' && pathname !== '/approvals')) return;
    return afterPaintIdle(() => { void import('@/src/lib/repositories/expenseClaims').catch(() => undefined); });
  }, [pathname, firstContentReady]);
  const { t } = useTranslation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteSeen, setPaletteSeen] = useState(false);
  useEffect(() => { if (paletteOpen) setPaletteSeen(true); }, [paletteOpen]);
  const [railOpen, setRailOpen] = useState(false);
  const paletteTriggerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (router) return subscribeToRoutePreloads(router, preload);
  }, [router, preload]);

  // Standalone shell renders can still use a declarative router.
  useEffect(() => {
    if (!router) preload(preloadHref(pathname, search, hash));
  }, [router, pathname, search, hash, preload]);

  // A2: Read panel open-state controls from AgentRuntimeProvider context.
  // These are stable callbacks (never change identity), safe to use here.
  const { togglePanel, openPanel, open: assistantOpen } = useAgentRuntimeContext();
  // The two deployment-gated keys: entitlement AND the env kill switch, in ONE place (useFeature).
  // An operator cannot grant what the deployment turned off, and the env flag still hides the
  // surface for every org (S3 constraint; `aiComposer` stays an env-only sub-flag).
  const assistantEntitled = useFeature('agent_assistant');
  const userViewsEntitled = useFeature('user_views');

  // A2: Register ⌘J / Ctrl+J global hotkey — flag-gated (FR-AP-004).
  useAssistantHotkey({
    enabled: assistantEntitled,
    onToggle: togglePanel,
  });

  // Cache-only record lists (#840) — read from whatever the index / detail pages already loaded;
  // the shell NEVER triggers a list fetch just to name a crumb. A cold deep link keeps its parent
  // until the page's own query resolves, then shows the record name or "Not found". A Loss-Tender deal (Blocker 1,
  // AC-IXD-PROJ-005, ADR-0020 §4) lives in neither the active-projects nor open-pipeline cache, so
  // it resolves from the project detail record or the lost-deals cache (unioned into
  // `opportunities`). The incidents list is read although the `incidents` flag hides the module
  // (CW-4a): the routes redirect, so it stays dormant — a one-line flag flip, do NOT "tidy" it away.
  const { lists: cachedLists, resolved: recordResolved } = useCachedRecordLists(pathname, search);
  const { projects, opportunities, procurements, companies, contacts } = cachedLists;
  const userViewsList = cachedLists.userViews;
  const contextualParent = useMemo(() => {
    return contextualListReturnNavigation(pathname, location.state);
  }, [location.state, pathname]);

  // Desktop breadcrumb navigation pushes the same clean return entry the mobile BackBar uses:
  // the validated list path plus its one-shot scroll-restore state (no pmoListReturn on the list).
  const breadcrumbNavigate = useReturnNavigate();

  // The shell already has enough cached record data to render the detail breadcrumb before a lazy
  // page chunk mounts. Publish that same identity before paint so an immediate Assistant turn made
  // from the loading shell is grounded; detail pages republish the identical value once mounted.
  const { setEntity } = useAgentContextPublisher();
  const routeEntity = useMemo(
    () =>
      table?.agentEntityForPath(pathname, {
        projects,
        opportunities,
        procurements,
        companies,
        contacts,
      }),
    [table, pathname, projects, opportunities, procurements, companies, contacts],
  );
  useLayoutEffect(() => {
    setEntity(routeEntity);
    return () => setEntity(undefined);
  }, [routeEntity, setEntity]);

  // ⌘K record search and the palette rows live with the palette's own chunk (CommandPaletteHost, #3041): the record lists load only
  // while it is open (#840) — never on a cold page load. (AC-CMDK-001/003/004/005)

  // Global ⌘K / Ctrl-K → open the command palette.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        paletteTriggerRef.current = document.activeElement as HTMLElement;
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const openPalette = useCallback(() => {
    paletteTriggerRef.current = document.activeElement as HTMLElement;
    setPaletteOpen(true);
  }, []);
  // Stable callbacks/elements so the memoised Rail and ContextBar skip shell re-renders.
  const closeRail = useCallback(() => setRailOpen(false), []);
  const toggleRail = useCallback(() => setRailOpen((v) => !v), []);
  const feedbackWidget = useMemo(() => <DeferredFeedbackWidget />, []);
  const assistantPanel = useMemo(() => <AssistantPanelSlot open={assistantOpen} />, [assistantOpen]);

  // Breadcrumb derives from the ROUTE (URL is the source of truth) — no tab
  // state. A detail route resolves its record name from the cached index lists;
  // a placeholder route reads its own page title; the module segment navigates
  // to its index. (AC-NAV-003/004/005)
  const breadcrumb = useMemo<BreadcrumbPart[]>(() => {
    if (pathname === '/settings/profile') {
      return [{ label: t('shell.nav.profileSettings', 'Profile & preferences') }];
    }
    if (pathname === '/administration/clearance' || pathname.startsWith('/administration/clearance/')) {
      const detail = pathname !== '/administration/clearance';
      return [
        { label: t('admin.nav.title', 'Administration'), href: '/administration', onClick: () => breadcrumbNavigate('/administration') },
        { label: t('shell.nav.clearance', 'Clearance'), ...(detail ? { href: '/administration/clearance', onClick: () => breadcrumbNavigate('/administration/clearance') } : {}) },
        ...(detail ? [{ label: table?.recordLabelForPath(pathname, cachedLists) ?? t('administration:clearance.person.heading', 'Cleared-for-site checklist') }] : []),
      ];
    }
    const recordListPath = (location.state as { recordContext?: { listPath?: string } } | null)?.recordContext?.listPath;
    const invoiceRecordLabel = (location.state as { recordContext?: { recordLabel?: string } } | null)?.recordContext?.recordLabel;
    const canonicalReceivablesList = (fallbackPayments = false) => {
      const legacyPath = /^\/(sales-invoices|incoming-payments)(?:$|\?)/.test(recordListPath ?? '')
        ? recordListPath!
        : '';
      const source = legacyPath || recordListPath || `/finance/receivables${location.search}`;
      const parsed = new URL(source, window.location.origin);
      if (parsed.pathname === '/sales-invoices' || parsed.pathname === '/incoming-payments') parsed.pathname = '/finance/receivables';
      parsed.searchParams.delete('layout');
      if (fallbackPayments) parsed.searchParams.set('view', 'payments');
      return `${parsed.pathname}${parsed.search}`;
    };
    if (/^\/sales-invoices\/[^/]+$/.test(pathname)) {
      const listReturn = readListReturnContext(location.state, 'receivables') ? contextualParent : undefined;
      const listPath = listReturn?.path ?? canonicalReceivablesList();
      return [
        {
          label: t('shell.nav.finance', 'Finance'),
          href: '/finance',
          onClick: () => breadcrumbNavigate('/finance'),
        },
        {
          label: t('shell.nav.receivables', 'Receivables'),
          href: listPath,
          onClick: () => breadcrumbNavigate(listReturn ?? listPath),
        },
        { label: invoiceRecordLabel ?? t('shell.nav.invoiceRecord', 'Invoice record') },
      ];
    }
    if (/^\/incoming-payments\/[^/]+$/.test(pathname)) {
      const listPath = canonicalReceivablesList(true);
      return [
        {
          label: t('shell.nav.finance', 'Finance'),
          href: '/finance',
          onClick: () => breadcrumbNavigate('/finance'),
        },
        {
          label: t('shell.nav.receivables', 'Receivables'),
          href: listPath,
          onClick: () => breadcrumbNavigate(listPath),
        },
        { label: t('financeHub:nav.incomingPayment', 'Incoming payment') },
      ];
    }
    // Other crumbs name records through the route matching, which loads with the route table (#3617).
    if (!table) return [];
    const { recordLabelForPath, breadcrumbForPath, recordContractualNameForPath, recordStatusGroupForPath } = table;
    const fromPayables = (location.state as { recordContext?: { origin?: string } } | null)?.recordContext?.origin === 'finance-payables';
    if (fromPayables && /^\/procurement\/[^/]+$/.test(pathname)) {
      const recordLabel = recordLabelForPath(pathname, cachedLists);
      return [
        {
          label: t('financeHub:hub.payablesTitle', 'Payables'),
          href: '/finance/payables',
          onClick: () => breadcrumbNavigate('/finance/payables'),
        },
        {
          label: t('shell.nav.procurement', 'Procurement'),
          href: '/procurement',
          onClick: () => breadcrumbNavigate('/procurement'),
        },
        ...(recordLabel ? [{ label: recordLabel }] : recordResolved ? [{ label: t('shell.breadcrumb.recordNotFound', 'Not found') }] : []),
      ];
    }
    // The pipeline partition the resolvers read = open pipeline ∪ lost deals (Blocker 1). A lost
    // deal is absent from both the open-pipeline cache and the active-projects cache, so it must be
    // unioned in here or its crumb resolves to "Projects > Not found".
    const recordLabel = recordLabelForPath(pathname, cachedLists);
    const orderId = /^\/work-orders\/([^/]+)(?:\/[^/]+)?$/.exec(pathname)?.[1];
    const safetyDay = /^\/safety-days\/([^/]+)$/.test(pathname) ? cachedLists.safetyDays?.[0] : undefined;
    const taskId = /^\/tasks\/([^/]+)$/.exec(pathname)?.[1];
    const taskRecord = taskId ? cachedLists.tasks?.find((item) => item.id === taskId) : undefined;
    const order = orderId
      ? cachedLists.workOrders?.find((item) => item.id === orderId)
      : safetyDay
        ? cachedLists.workOrders?.find((item) => item.id === safetyDay.work_order_id)
        : taskRecord?.work_order_id
          ? cachedLists.workOrders?.find((item) => item.id === taskRecord.work_order_id)
          : undefined;
    const resolvedProjectId = order?.project_id ?? taskRecord?.project_id ?? undefined;
    const parentProject = resolvedProjectId
      ? cachedLists.projects?.find((item) => item.id === resolvedProjectId)
      : undefined;
    const taskMeeting = taskRecord?.meeting_id
      ? cachedLists.meetings?.find((item) => item.id === taskRecord.meeting_id)
      : undefined;
    const taskTrail: TaskTrailContext | undefined = taskRecord
      ? {
          projectId: taskRecord.project_id ?? null,
          workOrderId: taskRecord.work_order_id ?? null,
          workOrder: order ? { id: order.id, label: order.wo_number ?? order.title } : undefined,
          meetingId: taskRecord.meeting_id ?? null,
          meeting: taskMeeting ? { id: taskMeeting.id, title: taskMeeting.title } : undefined,
        }
      : undefined;
    const routeParts = breadcrumbForPath(
      pathname,
      recordLabel,
      breadcrumbNavigate,
      recordResolved,
      contextualParent,
      // A filtered doorway (e.g. Vendors = Companies?type=Vendor) owns its visible
      // vocabulary in the route-derived parts; the Breadcrumb component keeps a
      // render-level fallback for direct mounts without the router location.
      location.search,
      parentProject ? { id: parentProject.id, name: projectDisplayName(parentProject) } : undefined,
      safetyDay ? { id: safetyDay.work_order_id, label: order?.wo_number ?? order?.title } : undefined,
      taskTrail,
    );
    const parts = withAccountingGroupCrumb(routeParts, pathname, location.hash, t);
    const contractualName = recordContractualNameForPath(pathname, cachedLists);
    const stageGroup = recordStatusGroupForPath(pathname, { projects, opportunities });
    if ((stageGroup === 'pipeline' || stageGroup === 'lost') && /^\/projects\/[^/]+/.test(pathname) && parts.length > 0) {
      parts[0] = { label: t('shell.nav.sales', 'Sales Pipeline'), href: '/sales', onClick: () => breadcrumbNavigate('/sales') };
    }
    if (!contractualName || parts.length === 0) return parts;
    const current = parts.length - 1;
    return parts.map((part, index) => index === current ? { ...part, title: contractualName } : part);
  }, [
    table,
    pathname,
    location.search,
    location.hash,
    location.state,
    contextualParent,
    t,
    breadcrumbNavigate,
    cachedLists,
    recordResolved,
    projects,
    opportunities,
  ]);

  // Option A (Task D): stage-aware rail highlight for /projects/:id detail routes.
  // Reuses the same cached lists as the breadcrumb — no new query. The override is
  // null while caches are pending (NavLink URL-based fallback) and resolves on the
  // next render once the pipeline/projects lists settle.
  const railActiveOverride = useMemo<'salesPipeline' | 'projects' | null>(() => {
    if (!table) return null;
    const statusGroup = table.recordStatusGroupForPath(pathname, { projects, opportunities });
    return table.deriveRailActiveOverride(pathname, statusGroup);
  }, [table, pathname, projects, opportunities]);

  // AC-W3-N3: filter Navigate items by the viewer's REAL role, plus verified Operator membership.
  // A plain Engineer does not see Sales/Procurement/Companies/Administration; a verified Operator
  // gains Administration. Outside the provider there are no Navigate items.

  // AC-ADMIA-002: a REAL server-confirmed platform Operator gains Administration in ⌘K regardless
  // of base role. Sourced from the settled `useIsOperator()` projection — never effective/preview
  // role — so a plain Engineer stays hidden. Fail-closed (false) while loading.
  const operatorMembership = useOperatorMembership();
  const isOperator = operatorMembership.isOperator;
  const { data: orgFeatures } = useOrgFeatures();
  const needsOperatorRecovery = Boolean(realRole) && operatorMembership.isError &&
    realRole !== UserRole.Admin && realRole !== UserRole.Executive;

  return (
    <>
      {/* ShellChrome already sits inside Shell's AfterFirstData gate, so the prefetch reads the same settled state. */}
      <AppShell
        phoneNav={
          <PhoneNavBar
            onOpenMore={toggleRail}
            onOpenSearch={openPalette}
            moreOpen={railOpen}
          />
        }
        drawerActions={<DeferredAccountMenu showIdentity />}
        rail={
          <RailSlot
            source={LazyRail}
            onNavigate={closeRail}
            onPreloadHref={preloadOnIntent}
            railActiveOverride={railActiveOverride}
            operatorAccessError={needsOperatorRecovery}
            // A2: pass openPanel so the Rail "Assistant" button opens the panel (FR-AP-005).
            onOpenAssistant={assistantEntitled ? openPanel : undefined}
            // A2: thread open state so aria-pressed reflects the actual panel state (WCAG 4.1.2).
            assistantPanelOpen={assistantEntitled ? assistantOpen : undefined}
          />
        }
        header={
          <ContextBar
            breadcrumb={breadcrumb}
            onOpenPalette={openPalette}
            onWarmPalette={warmPalette}
            onOpenMore={toggleRail}
            moreOpen={railOpen}
            beforeBell={feedbackWidget}
          />
        }
        banner={<ImpersonationBanner />}
        railOpen={railOpen}
        onCloseRail={closeRail}
        assistantOpen={assistantEntitled ? assistantOpen : false}
        // A2: mount the panel as a sibling of <main> when flag is on (FR-AP-002, D-A2-6).
        assistant={assistantEntitled ? assistantPanel : undefined}
      >
        <AppRoutes />
      </AppShell>
      <DeferredSurveyHost />
      {(paletteOpen || paletteSeen) && (
        <Suspense fallback={null}>
          <CommandPaletteHost
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            returnFocusTo={paletteTriggerRef.current}
            realRole={realRole}
            isOperator={isOperator}
            needsOperatorRecovery={needsOperatorRecovery}
            orgFeatures={orgFeatures}
            userViewsEntitled={userViewsEntitled}
            userViewsList={userViewsList}
            onAskAi={
              assistantEntitled
                ? (query) => {
                    setPaletteOpen(false);
                    openPanel(query);
                  }
                : undefined
            }
          />
        </Suspense>
      )}
    </>
  );
});

// ── Shell (eager — renders after auth is confirmed) ────────────────────────
const Shell: React.FC = () => {
  const { role } = useAuth();
  // The shell's own secondary reads (ownership sync, demo gate, rail facts, badge) start once the
  // opening route's data has settled — the gate lives HERE, above every shell reader.
  return (
    <AfterFirstData>
    <ShellSyncs />
    <AnalyticsPlanSync />
    <EligibleImpersonationProvider realRole={role}>
      <ToastProvider>
        {/* #2123: one tooltip delay group for the whole shell. 400ms of hover intent stops a
            pointer sweeping a table from flashing a panel per cell; Base UI then opens a
            neighbour instantly (data-instant) once one tooltip has opened. */}
        <BaseTooltip.Provider delay={TOOLTIP_OPEN_DELAY_MS} closeDelay={0}>
          {/* A2 (D-A2-5): AgentRuntimeProvider above ShellChrome (above the router)
              so the runtime + open state survive route changes. It is the SOLE
              importer of PmoNativeRuntime (port isolation, AC-AP-024).
              Flag-off: provides runtime=null, open=false — zero overhead.
              ADR-0045 §3: AgentContextProvider nests inside — it reads the router
              location (useLocation, available here since Shell renders inside
              the data router) and is the source useAssistantPanel reads via
              useAgentContext() when threading context on createRun/followUp. */}
          <AgentRuntimeProvider>
            <AgentContextProvider>
              {/* Reliability harden #4: a render throw anywhere in the authenticated
                  shell/routes renders the ErrorBoundary fallback (retry / reload / home)
                  instead of white-screening the SPA. Wrapped inside the providers so a
                  recovery keeps auth/runtime/toast context intact. */}
              <ErrorBoundary>
                {/* #1474: one side-panel document viewer for every document entry point; it sits inside the
                    router (route change closes it) and above the routes so the panel survives list re-renders. */}
                <DocumentViewerProvider>
                  <ShellChrome />
                </DocumentViewerProvider>
              </ErrorBoundary>
            </AgentContextProvider>
          </AgentRuntimeProvider>
        </BaseTooltip.Provider>
      </ToastProvider>
    </EligibleImpersonationProvider>
    </AfterFirstData>
  );
};

/**
 * #2710: a light account (Foreman, Field user) gets its one phone home screen instead of the full shell. Everyone else renders the
 * same `Shell` as before. The database enforces the limit; this only chooses the surface.
 */
const ShellGate: React.FC = () => {
  const { currentUser } = useAuth();
  return isLightAccount(currentUser) ? <AfterFirstData><AnalyticsPlanSync /><LightShell /></AfterFirstData> : <Shell />;
};

const RouteLayout = () => {
  const router = React.useContext(AppRouterContext);
  return <AnalyticsProvider>
    {router && <NavigationFeedback router={router} />}
    <Outlet />
  </AnalyticsProvider>;
};

// ── Router (data router — enables router-level Back/Forward blocking) ──────
/**
 * The application's router, as DATA (#1525). `createBrowserRouter` replaces the plain
 * `<BrowserRouter><Routes>` tree so the shared unsaved-changes guard can hold a browser
 * Back/Forward change (`useBlocker` needs a data router): the router reverts the history entry
 * and keeps the form mounted until the user confirms.
 *
 * Every path, layout, redirect, lazy chunk and the `/` + `/*` history envelope is unchanged:
 * the five public pages stay outside the gates, `<RequireAuth>` then `<RequireInviteAccepted>`
 * still wrap `/oauth/consent` and the whole authenticated shell, and the authenticated shell
 * still resolves its own `appRouteConfig` table via `AppRoutes`, exactly as before.
 * `<AnalyticsProvider>` keeps the position it had between the router and the routes (it reads
 * `useLocation`), now as the root layout route.
 */
// eslint-disable-next-line react-refresh/only-export-components -- the entry point creates the one router instance
export const createAppRouter = (): DataRouter => createBrowserRouter([
  {
    element: <RouteLayout />,
    children: [
      { path: '/login', element: <Suspense fallback={<LoadingFallback />}><LoginPage /></Suspense> },
      { path: '/terms', element: <Suspense fallback={<LoadingFallback />}><TermsPage /></Suspense> },
      { path: '/privacy', element: <Suspense fallback={<LoadingFallback />}><PrivacyPage /></Suspense> },
      { path: '/reset-password', element: <Suspense fallback={<LoadingFallback />}><ResetPasswordPage /></Suspense> },
      { path: '/update-password', element: <UpdatePasswordPage /> },
      ...(ComponentGalleryPage ? [{ path: '/component-gallery', element: <Suspense fallback={<LoadingFallback />}><ComponentGalleryPage /></Suspense> }] : []),
      {
        element: <RequireAuth />,
        children: [
          {
            element: <RequireInviteAccepted />,
            children: [
              // #728: Supabase's OAuth server sends the browser here to approve an outside
              // client (the PMO CLI). Signed-in only, but outside the app shell.
              { path: '/oauth/consent', element: <OAuthConsentPage /> },
              { path: '/*', element: <ShellGate /> },
            ],
          },
        ],
      },
    ],
  },
]);

// ── Routed application (auth provider lives in the eager Startup boundary) ─────────────────────────
export interface AppProps {
  /**
   * The router instance, created once by the entry point outside React. Tests that mount the root
   * omit it and get a router per mount, so each mount starts from the URL it set up.
   */
  router?: DataRouter;
}

export const RoutedApp: React.FC<AppProps> = ({ router: injectedRouter }) => {
  const { currentUser } = useAuth();
  const [router] = useState<DataRouter>(() => injectedRouter ?? createAppRouter());
  return (
    <>
      {/* Non-prod backend ribbon (renders null in prod) — see VITE_APP_ENV in docs/environments.md. */}
      <EnvBadge />
      <Suspense fallback={<LoadingFallback />}>
        <RouteCatalogues namespaces={currentUser ? [DEFAULT_NS, 'home'] : [DEFAULT_NS]}>
          <AppRouterContext.Provider value={router}>
            <RouterProvider router={router} />
          </AppRouterContext.Provider>
        </RouteCatalogues>
      </Suspense>
    </>
  );
};

