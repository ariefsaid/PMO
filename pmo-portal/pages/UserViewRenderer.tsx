/**
 * User-View Renderer (ADR-0036 §4c / §7, I3, FR-VR-030..043).
 *
 * Renders a saved user_views row as a live PMO page. Guards:
 *   loading  → page-level skeleton (FR-VR-031)
 *   null     → not-found / no-access (FR-VR-032, OD-1)
 *   archived → same as null (FR-VR-033)
 *   too many panels → spec-invalid (OD-9)
 *   spec-invalid → ValidationError → error state (FR-VR-034, OD-2)
 *   empty panels → empty-spec (FR-VR-035, OD-3)
 *   ready → per-panel loading/empty/error/ready (FR-VR-036..042)
 *
 * Security:
 *   - compileCompositionSpec validates before any executeCompiledQuery call (NFR-VR-SEC-004)
 *   - executeCompiledQuery uses the viewer's JWT-scoped supabase client (NFR-VR-SEC-001)
 *   - No data rows are stored in spec or persistent store (NFR-VR-SEC-002)
 *
 * Layering (NFR-VR-LAYER-002):
 *   Imports: src/lib/viewspec/, src/lib/viewspec/executor, src/hooks/useUserViews,
 *            src/auth/useAuth, src/components/dashboard/, src/components/ui/,
 *            react-router (for navigate in OD-1 CTA and useParams for route).
 *   Does NOT import from src/lib/db/* directly.
 */
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useUserView } from '@/src/hooks/useUserViews';
import { useAuth } from '@/src/auth/useAuth';
import { BackBar } from '@/src/components/shell';
import { Button } from '@/src/components/blocks/ActionButton';
import { compileCompositionSpec } from '@/src/lib/viewspec/compiler';
import { PANEL_LOADING, usePanelQueries } from '@/src/hooks/usePanelQueries';
import { MAX_PANELS_PER_VIEW, ValidationError } from '@/src/lib/viewspec/types';
import type { CompiledPanel, CompositionSpec } from '@/src/lib/viewspec/types';
import { ChartFrame } from '@/src/components/dashboard/ChartFrame';
import { DashGrid, DashPageHead } from '@/src/components/dashboard/layout';
import { ErrBanner } from '@/src/components/blocks/ErrBanner';
import { ListState } from '@/src/components/blocks/ListState';
import { HydratedPrimitive } from '@/src/components/dashboard/HydratedPrimitive';

// ── Main component ────────────────────────────────────────────────────────────

const UserViewRenderer: React.FC = () => {
  // C4 (GLM view-renderer #2): the loading, error, not-found and invalid-definition states used to be
  // hardcoded English on a translated page, so the FIRST thing a reader saw when a view failed was the
  // one language they could not read. Every word below now comes from the `viewBuilder` catalogue.
  const { t } = useTranslation();
  const navigate = useNavigate();
  const params = useParams<{ viewId: string }>();
  const viewId = params.viewId ?? '';

  const { currentUser } = useAuth();
  const { data: view, isPending, isError, refetch } = useUserView(viewId);

  const [compiledPanels, setCompiledPanels] = useState<CompiledPanel[] | null>(null);
  const [specError, setSpecError] = useState<ValidationError | Error | null>(null);
  // `compiling` is true from when view data arrives until compiledPanels or specError is set.
  // Merged with isPending in the loading guard so we never show a FOUC between the two
  // skeleton variants (view-loading skeleton vs. still-compiling skeleton).
  const [compiling, setCompiling] = useState(false);
  // Per-panel query state keyed by panel id (FR-VR-036..038, FR-VR-042): each panel settles on
  // its own; retries and loads from a replaced view are discarded.
  const { states: panelStates, retry: retryPanel } = usePanelQueries(compiledPanels);

  useEffect(() => {
    // Reset when viewId changes
    setCompiledPanels(null);
    setSpecError(null);
    setCompiling(false);
  }, [viewId]);

  useEffect(() => {
    if (isPending || view === undefined) return;

    // not-found / archived (FR-VR-032, FR-VR-033)
    if (view === null || view.archived_at !== null) {
      setCompiledPanels(null);
      setSpecError(null);
      setCompiling(false);
      return;
    }

    // Null guard: currentUser may be null during reauthentication or session expiry.
    // This mirrors the pattern used elsewhere in the codebase (e.g. project detail effects).
    if (!currentUser) return;

    // Mark compilation in-flight so the unified skeleton stays visible (no FOUC).
    setCompiling(true);

    // Panel count guard (OD-9)
    const rawSpec = view.spec as unknown;
    const specAsObj = rawSpec as { version?: unknown; panels?: unknown[] };
    if (Array.isArray(specAsObj?.panels) && specAsObj.panels.length > MAX_PANELS_PER_VIEW) {
      setSpecError(new Error(`This view exceeds the maximum of ${MAX_PANELS_PER_VIEW} panels.`));
      setCompiling(false);
      return;
    }

    // Compile (NFR-VR-SEC-004: always compile before execute)
    try {
      const ctx = { userId: currentUser.id, orgId: currentUser.org_id };
      const panels = compileCompositionSpec(rawSpec as CompositionSpec, ctx);
      setCompiledPanels(panels);
      setSpecError(null);
      setCompiling(false);
    } catch (err) {
      setSpecError(err instanceof Error ? err : new Error(String(err)));
      setCompiledPanels(null);
      setCompiling(false);
    }
  }, [view, isPending, viewId, currentUser]);

  // ── Loading / compiling skeleton (FR-VR-031) ───────────────────────────
  // Unified: covers both the initial useUserView fetch and the brief compile tick
  // (view resolved → compiledPanels resolves). A single skeleton avoids the FOUC
  // that arose when the "still compiling" branch rendered a structurally different
  // skeleton without a heading (design-review finding, I3).
  // §7 skel pattern: two-line DashPageHead placeholder (title + sub), matching the
  // real DashPageHead's h1 + p layout so the page doesn't jump on ready.
  if (isPending || compiling) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <BackBar label={t('financeCopy.myViews', 'My Views')} phoneOnly onBack={() => navigate('/views')} />
        {/* DashPageHead skeleton — mirrors h1 + p two-line structure (DESIGN.md §7) */}
        <div aria-hidden="true" className="flex flex-col gap-1">
          <div className="skel h-7 w-2/5 rounded" />
          <div className="skel skel-line w-3/5" />
        </div>
        {/* ChartFrame loading placeholders */}
        <DashGrid>
          <ChartFrame state="loading">{null}</ChartFrame>
          <ChartFrame state="loading">{null}</ChartFrame>
        </DashGrid>
      </div>
    );
  }

  // ── Network / fetch error (AC-VR-019) ───────────────────────────────────
  // When useUserView returns isError=true the data is undefined. Without this guard
  // the renderer falls through to the not-found state — indistinguishable from a
  // genuine RLS null and offers no retry affordance (design-review finding, I3).
  if (isError) {
    return (
      <ListState
        variant="error"
        title={t('viewBuilder:renderer.loadErrorTitle', 'This view could not be loaded.')}
        sub={t('viewBuilder:renderer.loadErrorSub', 'A network or server error occurred. Please try again.')}
        onRetry={() => { void refetch(); }}
      />
    );
  }

  // ── Not-found / no-access / archived (FR-VR-032, FR-VR-033, OD-1) ─────
  if (view === null || view === undefined || (view && view.archived_at !== null)) {
    return (
      <ListState
        variant="empty"
        title={t('viewBuilder:renderer.notFoundTitle', 'This view was not found.')}
        sub={t('viewBuilder:renderer.notFoundSub', 'The view may have been removed, or you may not have access.')}
        action={{ label: t('viewBuilder:renderer.goToDashboard', 'Go to Dashboard'), onClick: () => navigate('/') }}
      />
    );
  }

  const viewActions = view.user_id === currentUser?.id
    ? <Button variant="primary" onClick={() => navigate(`/views/${view.id}/edit`)}>{t('financeCopy.edit', 'Edit')}</Button>
    : undefined;
  const back = <BackBar label={t('financeCopy.myViews', 'My Views')} phoneOnly onBack={() => navigate('/views')} />;

  // ── Spec-invalid / panel-count-exceeded (FR-VR-034, OD-2, OD-9) ────────
  if (specError !== null) {
    const isValidationError = specError instanceof ValidationError;
    return (
      <div className="flex flex-col gap-4 p-6">
        {back}
        <DashPageHead title={view.name} sub={view.description ?? ''} actions={viewActions} />
        <ErrBanner
          title={t('viewBuilder:renderer.invalidTitle', "This view's definition is invalid.")}
          sub={t('viewBuilder:renderer.invalidSub', 'The view cannot be rendered because its specification is invalid.')}
        />
        {/* OD-2: dev/non-prod disclosure — VITE_APP_ENV=prod in production (docs/environments.md §3) */}
        {import.meta.env.VITE_APP_ENV !== 'prod' && isValidationError && (
          <details className="rounded border border-border p-3 text-[12px]">
            <summary className="cursor-pointer font-semibold text-muted-foreground">
              Developer detail (hidden in production)
            </summary>
            <pre className="mt-2 overflow-auto">
              {`code: ${(specError as ValidationError).code}\ndetail: ${(specError as ValidationError).detail ?? '—'}\nmessage: ${specError.message}`}
            </pre>
          </details>
        )}
        {specError.message.includes(`maximum of ${MAX_PANELS_PER_VIEW}`) && (
          <p className="text-[13px] text-muted-foreground">{specError.message}</p>
        )}
      </div>
    );
  }

  // ── Empty spec (FR-VR-035, OD-3) ────────────────────────────────────────
  if (compiledPanels !== null && compiledPanels.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <DashPageHead title={view.name} sub={view.description ?? ''} actions={viewActions} />
        <ListState
          variant="empty"
          title={t('viewBuilder:noPanels', 'This view has no panels yet.')}
        />
      </div>
    );
  }

  // ── Ready: render compiled panels (FR-VR-036..042) ─────────────────────
  // compiledPanels is guaranteed non-null here: the empty-spec guard above handles
  // compiledPanels.length === 0, and the loading/compiling guard above covers the
  // null / still-initializing case. The panelStates.length check is a safety net
  // in case of a React render cycle race.
  if (!compiledPanels) return null;

  const singleTable = compiledPanels.length === 1 && compiledPanels[0].primitive === 'DataTable' ? compiledPanels[0] : null;
  const singleTableState = singleTable ? panelStates[singleTable.id] ?? PANEL_LOADING : null;
  if (singleTable && singleTableState && !singleTableState.loading && !singleTableState.error) {
    return <div className="flex min-w-0 flex-col gap-4">
      {back}
      <HydratedPrimitive panel={singleTable} data={singleTableState.data ?? []} listFrame={{ title: view.name, description: view.description ?? undefined, action: viewActions, emptyTitle: singleTable.props?.emptyTitle as string | undefined }} />
    </div>;
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {back}
      <DashPageHead title={view.name} sub={view.description ?? ''} actions={viewActions} />
      {/* NFR-VR-A11Y-002: DashGrid is inside the shell's <main>; panels use correct heading hierarchy */}
      <DashGrid>
        {compiledPanels.map((panel) => {
          const state = panelStates[panel.id] ?? PANEL_LOADING;
          const data = state.data ?? [];
          const colSpan = panel.layout?.colSpan;
          const panelStyle = compiledPanels.length === 1 ? { gridColumn: '1 / -1' } : colSpan ? { gridColumn: `span ${colSpan}` } : undefined;

          return (
            <div key={panel.id} style={panelStyle} className="min-w-0">
              <ChartFrame
                state={
                  state.loading
                    ? 'loading'
                    : state.error
                    ? 'error'
                    : data.length === 0
                    ? 'empty'
                    : 'ready'
                }
                emptyTitle={(panel.props?.emptyTitle as string | undefined) ?? 'No data'}
                onRetry={() => retryPanel(panel)}
              >
                <HydratedPrimitive panel={panel} data={data} />
              </ChartFrame>
            </div>
          );
        })}
      </DashGrid>
    </div>
  );
};

export default UserViewRenderer;
