import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CartesianGrid, Line, LineChart, XAxis, YAxis,
} from 'recharts';
import { ChartFrame, type ChartState } from '@/src/components/dashboard/ChartFrame';
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/src/components/shadcn/chart';
import { axisTickStyle } from '@/src/components/dashboard/chartChrome';
import type { ChartConfig } from '@/src/components/shadcn/chart';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { formatIsoDay, formatPercent } from '@/src/lib/format';
import { buildWorkOrderProgressCurve } from '@/src/lib/workOrderProgressCurve';
import type { WorkOrderAcceptanceWithLines, WorkOrderLineRow } from '@/src/lib/db/workOrderAcceptances';
import type { BoqItemRow } from '@/src/lib/db/progressBilling';
import { formatSCurveAxisDate, evenAxisTicks } from '@/src/lib/delivery/sCurve';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/src/components/shadcn/card';

interface Props {
  startDate: string | null;
  endDate: string | null;
  allocations: readonly WorkOrderLineRow[];
  items: readonly BoqItemRow[];
  acceptances: readonly WorkOrderAcceptanceWithLines[];
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
}

const chartColors = {
  planned: 'hsl(var(--primary))',
  actual: 'hsl(var(--success))',
} as const;
const gridStroke = 'hsl(var(--border))';
const curveTickStyle = { ...axisTickStyle, fontSize: 12 } as const;

/** Planned schedule against value-weighted confirmed BAST progress, from reads already mounted on the work-order page. */
export const ProgressCurveSection: React.FC<Props> = ({
  startDate, endDate, allocations, items, acceptances, isPending, isError, onRetry,
}) => {
  const { t } = useTranslation('workOrders');
  const today = useOrgToday();
  const curve = useMemo(() => buildWorkOrderProgressCurve({
    start_date: startDate,
    end_date: endDate,
    as_of: today,
    allocations,
    items,
    acceptances,
  }), [startDate, endDate, today, allocations, items, acceptances]);
  const title = t('scope.progressCurve.title', 'Progress curve');
  const chartConfig: ChartConfig = {
    planned: { label: t('scope.progressCurve.planned', 'Planned'), color: chartColors.planned },
    actual: { label: t('scope.progressCurve.actual', 'Actual'), color: chartColors.actual },
  };
  const state: ChartState = isPending
    ? 'loading'
    : isError
      ? 'error'
      : curve.points.length === 0
        ? 'empty'
        : 'ready';
  const todayPoint = curve.points.find((point) => point.date === today);
  const summary = t('scope.progressCurve.summary', 'Work-order progress curve: actual {{actual}}, planned {{planned}} on {{date}}.', {
    actual: formatPercent((todayPoint?.actual ?? 0) / 100, 0),
    planned: formatPercent((todayPoint?.planned ?? 0) / 100, 0),
    date: formatIsoDay(today),
  });
  const timestamps = curve.points.map((point) => point.ts);
  const ticks = timestamps.length > 0 ? evenAxisTicks(Math.min(...timestamps), Math.max(...timestamps)) : undefined;

  return (
    <Card role="region" aria-label={title} data-testid="wo-progress-curve" className="min-w-0 gap-0 py-0">
      <CardHeader className="py-4">
        <CardTitle>{title}</CardTitle><CardDescription>{t('recordFrame.curve', 'Planned and accepted progress over time.')}</CardDescription>
      </CardHeader>
      <CardContent className="pb-4">
      <ChartFrame
        embedded
        state={state}
        loadingRows={4}
        emptyIcon="cal"
        emptyTitle={t('scope.progressCurve.emptyTitle', 'No dated progress plan yet')}
        emptySub={t('scope.progressCurve.emptySub', 'Add start and end dates and allocate contract lines to compare planned and actual progress.')}
        errorTitle={t('scope.progressCurve.loadError', 'The progress curve could not be loaded.')}
        errorSub={t('scope.progressCurve.errorSub', 'The work-order scope could not be read. Try again.')}
        onRetry={onRetry}
      >
        <figure role="img" aria-label={summary} className="m-0">
          <ChartContainer
            config={chartConfig}
            initialDimension={{ width: 640, height: 240 }}
            className="h-[240px] w-full aspect-auto"
          >
            <LineChart data={curve.points} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis
                dataKey="ts"
                type="number"
                scale="time"
                domain={['dataMin', 'dataMax']}
                ticks={ticks}
                tickFormatter={formatSCurveAxisDate}
                tick={curveTickStyle}
                tickLine={false}
                axisLine={{ stroke: gridStroke }}
                minTickGap={32}
              />
              <YAxis
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                tickFormatter={(value: number) => `${value}%`}
                tick={curveTickStyle}
                tickLine={false}
                axisLine={{ stroke: gridStroke }}
                width={44}
              />
              <ChartTooltip
                content={(
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => formatSCurveAxisDate(Number(payload[0]?.payload?.ts))}
                    formatter={(value, name) => (
                      <span className="flex w-full items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5">
                          <span aria-hidden="true" className="h-0.5 w-3" style={{ backgroundColor: chartColors[String(name) as keyof typeof chartColors] }} />
                          {chartConfig[String(name)]?.label ?? String(name)}
                        </span>
                        <span className="font-mono font-medium tabular-nums">{formatPercent(Number(value) / 100, 0)}</span>
                      </span>
                    )}
                  />
                )}
              />
              <ChartLegend content={<ChartLegendContent verticalAlign="top" className="text-control" />} />
              <Line
                type="linear"
                dataKey="planned"
                stroke="var(--color-planned)"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="linear"
                dataKey="actual"
                stroke="var(--color-actual)"
                strokeWidth={2}
                dot={curve.points.length === 1 ? { r: 4 } : false}
                connectNulls
                isAnimationActive={false}
              />
            </LineChart>
          </ChartContainer>
        </figure>
      </ChartFrame>
      </CardContent>
    </Card>
  );
};
