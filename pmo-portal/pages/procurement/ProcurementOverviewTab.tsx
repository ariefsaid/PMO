/**
 * ProcurementOverviewTab — the Overview-tab bento orchestrator.
 *
 * A 2-column bento (DESIGN.md / option-h-hybrid contract):
 *   • left 2/3 (ov-main): StatTiles (2×2) → the Budget signal (DecisionSupportPanel) →
 *     the Detail `<dl>`.
 *   • right 1/3 (ov-side, sticky on desktop): the Progression timeline (history folded
 *     in — there is NO separate History tab).
 *
 * Responsive via the app's REAL breakpoint (`lg:`, the rail-collapse boundary), NOT the
 * mockup's container-query trick: the grid collapses to a single column below `lg`, so
 * the Progression timeline drops BELOW the stats/budget/detail; the Detail `<dl>` goes
 * 2-col → 1-col; the side slot is `lg:sticky` (static on mobile). Single DOM branch per
 * breakpoint — no dual a11y tree. Token-pure (DESIGN.md §6).
 */
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { StatTiles, type StatTile } from '@/src/components/blocks/figures';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import type { ProgressionEvent } from '@/src/lib/db/procurementHistory';
import type { ProcurementStatus } from '@/src/lib/db/procurementLifecycle';
import { DecisionSupportPanel } from '@/src/components/procurement/DecisionSupportPanel';
import { ProcurementProgressionTimeline } from './ProcurementProgressionTimeline';

/** One row in the Overview Detail `<dl>` (the Field grammar: overline dt + dd). */
export interface DetailRow {
  label: string;
  value: React.ReactNode;
}

export interface ProcurementOverviewTabProps {
  /** Stat tiles (2×2 on the bento; sparse auto-fits when < 3). */
  tiles: StatTile[];
  /** The Detail `<dl>` rows. */
  detailRows: DetailRow[];
  /** Progression-history events (ASCENDING by time; the timeline presents newest-first). */
  events: ProgressionEvent[];
  /** Linked project id (drives the Budget signal; null/undefined omits it). */
  projectId: string | null | undefined;
  /** Linked project display name. */
  projectName: string | null | undefined;
  projectLegalName?: string | null;
  /** The project's own status; a pipeline project names its stage at the Budget signal heading. */
  projectStatus?: string | null;
  /** This request's total_value (the Budget signal "This request" figure). */
  totalValue: number;
  /** The case's current status — drives the Budget signal's per-stage math + visibility. */
  status: ProcurementStatus;
  /** The procurement's own ISO-4217 currency (FR-L10N-020), threaded to the Budget signal. */
  currency: string;
}

export const ProcurementOverviewTab: React.FC<ProcurementOverviewTabProps> = ({
  tiles,
  detailRows,
  events,
  projectId,
  projectName,
  projectLegalName,
  projectStatus,
  totalValue,
  status,
  currency,
}) => {
  const { t } = useTranslation('procurement');
  const maySeePrices = useMaySeePrices(); // #2699
  return (
  <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
    {/* ── ov-main (left 2/3) ─────────────────────────────────────────────── */}
    <div className="min-w-0">
      {/* StatTiles 2×2. `columns={2}` is the bento layout; the strip auto-fits
          when sparse (e.g. a single Draft tile). */}
      <StatTiles tiles={tiles} columns={2} variant="bare" className="mb-4" />

      {/* Budget signal — renders only when project_id is set (no empty card). */}
      {maySeePrices && <DecisionSupportPanel
        projectId={projectId}
        totalValue={totalValue}
        projectName={projectName ?? null}
        projectLegalName={projectLegalName}
        projectStatus={projectStatus}
        status={status}
        currency={currency}
      />}

      {/* Detail <dl> — the Field grammar (overline dt + dd). 2-col on desktop,
          1-col below the rail-collapse breakpoint. */}
      <Card variant="bare">
        <CardHead>{t('overview.detail', 'Detail')}</CardHead>
        <CardPad>
          <dl
            data-testid="procurement-detail-dl"
            className="grid grid-cols-1 gap-x-8 gap-y-3.5 lg:grid-cols-2"
          >
            {detailRows.map((row) => (
              <div key={row.label}>
                <dt className="text-sm font-semibold text-muted-foreground">
                  {row.label}
                </dt>
                <dd className="mt-0.5 text-sm">{row.value}</dd>
              </div>
            ))}
          </dl>
        </CardPad>
      </Card>
    </div>

    {/* ── ov-side (right 1/3, sticky on desktop) ─────────────────────────── */}
    <aside data-testid="procurement-progression" className="min-w-0 lg:sticky lg:top-4">
      <Card>
        <CardHead>{t('overview.progression', 'Progression')}</CardHead>
        <CardPad>
          <ProcurementProgressionTimeline events={events} />
        </CardPad>
      </Card>
    </aside>
  </div>
  );
};

ProcurementOverviewTab.displayName = 'ProcurementOverviewTab';
