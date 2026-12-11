import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { monthToUtcEpoch } from './agentCostMetrics.utils';
import { FigureHiddenLine, FigureScope, StatTiles, type StatTile } from '@/src/components/blocks/figures';
import { ListState } from '@/src/components/blocks/ListState';
import { ChartFrame, type ChartState } from '@/src/components/dashboard/ChartFrame';
import { usePrefersReducedMotion } from '@/src/components/dashboard/usePrefersReducedMotion';
import { tooltipContentStyle, tooltipLabelStyle, axisTickStyle } from '@/src/components/dashboard/chartChrome';
import { chartTheme } from '@/src/components/blocks/figures';
import { PLATFORM_CURRENCY, formatCurrencyFine, formatPercent, formatNumberExact, formatUtcMonthYear } from '@/src/lib/format';

/**
 * Agent cost dashboard — presentational panel (ops-admin surface, agent-cost-dashboard
 * plan 2026-07-10). Props-only: no data fetching, no db/hook imports. Sourced entirely
 * from the two rows the caller passes in (the `org_agent_run_stats`/`org_usage_summary`
 * family + their operator equivalents) — the privacy line (NFR-PRIV-001, agent_usage-only)
 * is enforced by the caller, not this component.
 *
 * Row shapes are declared locally (not imported from `src/lib/db/usage`) so this component
 * stays decoupled from the parallel data-layer track — it only needs the fields it reads.
 */

export interface AgentCostSummaryRow {
  prompt_tokens: number;
  completion_tokens: number;
  cached_tokens: number;
  reasoning_tokens: number;
  cost: number;
  month: string;
  action: string;
}

export interface AgentCostRunStatsRow {
  action: string;
  month: string;
  runs: number;
  avg_rounds: number;
  p50_cost: number;
  p95_cost: number;
  max_cost: number;
  cache_hit_pct: number;
  p50_ms: number;
  p95_ms: number;
}

export interface AgentCostMetricsProps {
  summaryRows: AgentCostSummaryRow[];
  runStatsRows: AgentCostRunStatsRow[];
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
}

/** ms → "X.Xs" at/above 1000ms, else "Xms" (rounded). Locale decimal separator (#2089). */
function formatMs(ms: number): string {
  if (ms >= 1000) return `${formatNumberExact(ms / 1000)}s`;
  return `${Math.round(ms)}ms`;
}

function pct(numerator: number, denominator: number): string | null {
  if (denominator === 0) return null;
  return formatPercent(numerator / denominator, 1);
}

interface DerivedKpis {
  cacheHitRate: string | null;
  reasoningShare: string | null;
  costP50: string | null;
  costP95: string | null;
  latencyP95: string | null;
}

function deriveKpis(
  summaryRows: AgentCostSummaryRow[],
  runStatsRows: AgentCostRunStatsRow[],
): DerivedKpis {
  const totals = summaryRows.reduce(
    (acc, r) => ({
      prompt: acc.prompt + r.prompt_tokens,
      completion: acc.completion + r.completion_tokens,
      cached: acc.cached + r.cached_tokens,
      reasoning: acc.reasoning + r.reasoning_tokens,
    }),
    { prompt: 0, completion: 0, cached: 0, reasoning: 0 },
  );

  const totalRuns = runStatsRows.reduce((sum, r) => sum + r.runs, 0);
  const costP50 =
    totalRuns === 0
      ? null
      : formatCurrencyFine(runStatsRows.reduce((sum, r) => sum + r.p50_cost * r.runs, 0) / totalRuns, PLATFORM_CURRENCY);
  const costP95 =
    runStatsRows.length === 0
      ? null
      : formatCurrencyFine(Math.max(...runStatsRows.map((r) => r.p95_cost)), PLATFORM_CURRENCY);
  const latencyP95 =
    runStatsRows.length === 0
      ? null
      : formatMs(Math.max(...runStatsRows.map((r) => r.p95_ms)));

  return {
    cacheHitRate: pct(totals.cached, totals.prompt),
    reasoningShare: pct(totals.reasoning, totals.completion),
    costP50,
    costP95,
    latencyP95,
  };
}

interface MonthlyCacheHitPoint {
  ts: number;
  month: string;
  pct: number;
}

/** Groups summaryRows by month → 100·Σcached/Σprompt per month, sorted ascending by time. */
function deriveMonthlyCacheHit(summaryRows: AgentCostSummaryRow[]): MonthlyCacheHitPoint[] {
  const byMonth = new Map<string, { cached: number; prompt: number }>();
  for (const r of summaryRows) {
    const bucket = byMonth.get(r.month) ?? { cached: 0, prompt: 0 };
    bucket.cached += r.cached_tokens;
    bucket.prompt += r.prompt_tokens;
    byMonth.set(r.month, bucket);
  }
  return Array.from(byMonth.entries())
    .map(([month, { cached, prompt }]) => ({
      ts: monthToUtcEpoch(month),
      month,
      pct: prompt === 0 ? 0 : (100 * cached) / prompt,
    }))
    .sort((a, b) => a.ts - b.ts);
}

function formatMonthTick(epochMs: number): string {
  return formatUtcMonthYear(new Date(epochMs));
}

export const AgentCostMetrics: React.FC<AgentCostMetricsProps> = ({
  summaryRows,
  runStatsRows,
  isPending,
  isError,
  onRetry,
}) => {
  const kpis = useMemo(() => deriveKpis(summaryRows, runStatsRows), [summaryRows, runStatsRows]);
  const monthlyCacheHit = useMemo(() => deriveMonthlyCacheHit(summaryRows), [summaryRows]);
  const prefersReducedMotion = usePrefersReducedMotion();
  const { t } = useTranslation('administration');

  if (isPending) {
    return (
      <div className="rounded-lg border border-border bg-card">
        <ListState variant="loading" rows={4} />
      </div>
    );
  }

  if (isError) {
    return (
      <ListState
        variant="error"
        title={t('agentCost.errorTitle', "Couldn't load agent cost metrics")}
        sub={t('usage.errorSub', 'The request failed. Check your connection and try again.')}
        onRetry={onRetry}
      />
    );
  }

  if (summaryRows.length === 0 && runStatsRows.length === 0) {
    return (
      <ListState
        variant="empty"
        quiet
        className="rounded-lg border border-border bg-card px-4 py-4"
        icon="admin"
        title={t('agentCost.emptyTitle', 'No agent cost data yet')}
        sub={t('agentCost.emptySub', 'Agent cost telemetry appears here once your workspace starts using the assistant.')}
      />
    );
  }

  const noRuns = t('agentCost.noRunStats', 'Cost per run and latency need recorded run statistics.');
  const tiles: StatTile[] = [
    { label: t('agentCost.cacheHit', 'Cache hit-rate'), value: kpis.cacheHitRate,
      unavailableReason: kpis.cacheHitRate === null ? t('agentCost.noPromptTokens', 'Cache hit-rate needs recorded prompt tokens.') : undefined },
    { label: t('agentCost.reasoning', 'Reasoning share'), value: kpis.reasoningShare,
      unavailableReason: kpis.reasoningShare === null ? t('agentCost.noCompletionTokens', 'Reasoning share needs recorded completion tokens.') : undefined },
    { label: t('agentCost.costP50', 'Cost / run (p50, weighted by runs)'), value: kpis.costP50,
      unavailableReason: kpis.costP50 === null ? noRuns : undefined },
    { label: t('agentCost.costP95', 'Cost / run (p95, max)'), value: kpis.costP95,
      unavailableReason: kpis.costP95 === null ? noRuns : undefined },
    { label: t('agentCost.latencyP95', 'Latency (p95, max)'), value: kpis.latencyP95,
      unavailableReason: kpis.latencyP95 === null ? noRuns : undefined },
  ];

  const chartState: Exclude<ChartState, 'error'> = monthlyCacheHit.length >= 2 ? 'ready' : 'empty';
  const chartSummary = t('agentCost.chartSummary', 'Cache hit-rate by month, {{count}} months.', { count: monthlyCacheHit.length });

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="mb-1 text-[14px] font-bold tracking-[-0.01em]">{t('agentCost.overview', 'Agent cost overview')}</h2>
        {/* Honesty caption (code-quality review): the tiles blend all actions/months (and, on the
            unscoped Operator path, all orgs) — so the numbers read as a portfolio overview, not a
            single-cohort statistic. */}
        <p className="mb-3 text-control text-muted-foreground">{t('agentCost.across', 'Across all actions and months.')}</p>
        <FigureScope>
          <StatTiles tiles={tiles} columns={5} />
          <FigureHiddenLine className="mt-3 text-control text-muted-foreground" />
        </FigureScope>
      </div>

      <div>
        <h3 className="mb-3 text-control font-semibold text-muted-foreground">
          {t('agentCost.cacheByMonth', 'Cache hit-rate by month')}
        </h3>
        <ChartFrame
          state={chartState}
          emptyTitle={t('agentCost.notEnoughTitle', 'Not enough data yet')}
          emptySub={t('agentCost.notEnoughSub', 'Cache hit-rate trends appear once usage spans two or more months.')}
        >
          <figure role="img" aria-label={chartSummary} className="m-0">
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={monthlyCacheHit} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                <XAxis
                  dataKey="ts"
                  type="number"
                  scale="time"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={formatMonthTick}
                  tick={axisTickStyle}
                  tickLine={false}
                  axisLine={{ stroke: chartTheme.grid }}
                  minTickGap={32}
                />
                <YAxis
                  domain={[0, 100]}
                  tickFormatter={(v: number) => formatPercent(v / 100, 1)}
                  tick={axisTickStyle}
                  tickLine={false}
                  axisLine={{ stroke: chartTheme.grid }}
                  width={40}
                />
                <Tooltip
                  contentStyle={tooltipContentStyle}
                  labelStyle={tooltipLabelStyle}
                  labelFormatter={(label) => formatMonthTick(Number(label))}
                  formatter={(value) => [formatPercent(Number(value) / 100, 1), 'Cache hit-rate']}
                />
                <Line
                  type="monotone"
                  dataKey="pct"
                  name="Cache hit-rate"
                  stroke={chartTheme.series.primary}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  isAnimationActive={!prefersReducedMotion}
                />
              </LineChart>
            </ResponsiveContainer>
          </figure>
        </ChartFrame>
      </div>
    </div>
  );
};
