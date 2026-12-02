import React from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardHead } from '@/src/components/ui/Card';
import { chartTheme } from '@/src/components/ui/chartTheme';
import { ListState, type SkeletonSpec } from '@/src/components/ui/ListState';
import { useFigureReport } from '@/src/components/ui/useFigureScope';
import { tooltipContentStyle, tooltipCursorFill, tooltipLabelStyle } from '@/src/components/dashboard/chartChrome';
import { usePrefersReducedMotion } from '@/src/components/dashboard/usePrefersReducedMotion';
import { peakLabelIndexes } from './chartLabels';
import { wrapProjectName } from './hub/company/projectName';

/**
 * Home graphics (screen-rules "Graphics"): bars carry their value as a direct label, one neutral series colour,
 * one accent, red only for an exception. Nothing is drawn for a value that is unknown (the row or series is left
 * out). Each chart's accessible name carries its values.
 */
export type ChartTone = 'neutral' | 'accent' | 'bad' | 'second';
const toneFill: Record<ChartTone, string> = {
  neutral: chartTheme.series.neutral,
  // The second series of a pair (collected beside invoiced): its own chart channel, never a grey that reads as disabled.
  second: chartTheme.categorical[1],
  accent: chartTheme.series.primary,
  bad: chartTheme.series.destructive,
};

const INK = 'hsl(var(--foreground))';
/** Direct labels are read, so they stay at 14px; only axis ticks drop to 12px. */
const LABEL_STYLE = { fontSize: 14, fontWeight: 600, fill: INK } as const;
const TICK_STYLE = { fontSize: 12, fill: chartTheme.axis } as const;

export interface BarRow {
  id: string;
  name: string;
  /** Null = unknown: no bar and no label. */
  value: number | null;
  /** The direct label ("$1.2M", "47%"). */
  label?: string;
  tone?: ChartTone;
  /** Second series (paired bars). */
  value2?: number | null;
  label2?: string;
  tone2?: ChartTone;
}

/** A name on up to two lines (names are read whole; only a name longer than two lines ends in an ellipsis). */
const NameTick: React.FC<{ x?: number; y?: number; payload?: { value: string }; max: number }> = ({ x = 0, y = 0, payload, max }) => {
  const lines = wrapProjectName(payload?.value ?? '', max);
  return (
    <text x={x - 6} y={y} dy={lines.length > 1 ? -3 : 5} textAnchor="end" style={{ fontSize: 14, fill: INK }}>
      <title>{payload?.value}</title>
      {lines.map((line, index) => <tspan key={index} x={x - 6} dy={index === 0 ? 0 : 16}>{line}</tspan>)}
    </text>
  );
};

/**
 * Horizontal bars, one row per item (a comparison, a ranking, a funnel on one scale). Pass `value2` for paired bars
 * (e.g. budget and spent). Rows keep the order given: sort before passing.
 */
export const BarList: React.FC<{
  rows: BarRow[];
  ariaLabel: string;
  /** Names of the two series for the tooltip and the accessible name. */
  seriesNames?: [string, string?];
  nameWidth?: number;
  /** A fixed upper bound for the value scale (e.g. 100 for percentages). */
  domainMax?: number;
  /** Row pitch for single bars (default 34px). */
  rowPitch?: number;
}> = ({ rows, ariaLabel, seriesNames, nameWidth: fixedNameWidth, domainMax, rowPitch = 34 }) => {
  // The name column fits the longest name (up to 22 characters a line); a longer name takes a second line.
  const nameWidth = fixedNameWidth ?? Math.min(190, Math.max(96, Math.ceil(Math.max(0, ...rows.map((row) => row.name.length)) * 8.4)));
  const nameChars = Math.floor(nameWidth / 8.4);
  const wraps = rows.some((row) => wrapProjectName(row.name, nameChars).length > 1);
  const reduced = usePrefersReducedMotion();
  const paired = rows.some((row) => row.value2 !== undefined);
  const data = rows.map((row) => ({ ...row, a: row.value, b: row.value2 ?? null }));
  const rowHeight = paired ? 62 : wraps ? Math.max(rowPitch, 44) : rowPitch;
  const max = domainMax ?? Math.max(1, ...rows.flatMap((row) => [row.value ?? 0, row.value2 ?? 0]));
  return (
    <div>
      <div role="img" aria-label={`${ariaLabel}. ${rows.map((row) => `${row.name}: ${[row.label && `${paired && seriesNames?.[0] ? `${seriesNames[0]} ` : ''}${row.label}`, row.label2 && `${seriesNames?.[1] ? `${seriesNames[1]} ` : ''}${row.label2}`].filter(Boolean).join(', ')}`).join('; ')}`} style={{ height: rows.length * rowHeight + 4 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 2, right: 80, bottom: 2, left: 0 }} barCategoryGap="20%" barGap={4} barSize={paired ? 16 : 18}>
            <XAxis type="number" hide domain={[0, max]} />
            <YAxis type="category" dataKey="name" width={nameWidth} tick={<NameTick max={nameChars} />} tickLine={false} axisLine={false} interval={0} />
            <Tooltip cursor={tooltipCursorFill} contentStyle={tooltipContentStyle} labelStyle={tooltipLabelStyle} formatter={(_value, key, item) => [(key === 'a' ? item.payload.label : item.payload.label2) ?? '', key === 'a' ? seriesNames?.[0] ?? '' : seriesNames?.[1] ?? '']} />
            <Bar dataKey="a" radius={[0, 4, 4, 0]} isAnimationActive={!reduced} minPointSize={(value: number | null | undefined) => value == null || value === 0 ? 0 : 2}>
              {data.map((row) => <Cell key={row.id} fill={toneFill[row.tone ?? 'neutral']} />)}
              <LabelList dataKey="label" position="right" style={LABEL_STYLE} />
            </Bar>
            {paired && (
              <Bar dataKey="b" radius={[0, 4, 4, 0]} isAnimationActive={!reduced} minPointSize={(value: number | null | undefined) => value == null || value === 0 ? 0 : 2}>
                {data.map((row) => <Cell key={row.id} fill={toneFill[row.tone2 ?? 'accent']} />)}
                <LabelList dataKey="label2" position="right" style={LABEL_STYLE} />
              </Bar>
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

/** A two-item key under a paired chart: a swatch and the series name, in text. */
export const SeriesKey: React.FC<{ items: Array<{ label: string; tone: ChartTone }> }> = ({ items }) => (
  <ul className="mb-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-control text-muted-foreground">
    {items.map((item) => (
      <li key={item.label} className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: toneFill[item.tone] }} />{item.label}</li>
    ))}
  </ul>
);

export interface ColumnPoint {
  key: string;
  /** Tick under the column ("Jan", "Mon"). */
  tick: string;
  a: number | null;
  labelA?: string;
  b?: number | null;
  labelB?: string;
}

/**
 * Axis ticks drawn as plain SVG text. Recharts' default tick measures its text in an off-screen span appended to the
 * body, which stays in the page as a stray "Sep" at the screen edge; a plain tick needs no measuring.
 */
const PlainTick: React.FC<{ x?: number; y?: number; payload?: { value: string | number }; anchor: 'middle' | 'end'; format?: (value: number) => string; dy?: number }> = ({ x = 0, y = 0, payload, anchor, format, dy = 0 }) => (
  <text x={anchor === 'end' ? x - 6 : x} y={y} dy={dy} textAnchor={anchor} style={TICK_STYLE}>
    {format ? format(Number(payload?.value ?? 0)) : String(payload?.value ?? '')}
  </text>
);

/** The column chart's top margin: the headroom a value label above the tallest column needs. */
const COLUMN_PLOT_TOP = 22;

/** The plot's left edge in `valueAxis` mode: the chart's left margin plus the value axis. */
const COLUMN_MARGIN_LEFT = 4;
const VALUE_AXIS_WIDTH = 76;
const PLOT_LEFT = COLUMN_MARGIN_LEFT + VALUE_AXIS_WIDTH;
const LABEL_CHAR_WIDTH = LABEL_STYLE.fontSize * 0.62;

type LabelData = Array<{ a: number | null; b?: number | null; labelA?: string; labelB?: string }>;
type LabelProps = { x?: number | string; y?: number | string; width?: number | string; height?: number | string; index?: number; value?: unknown };

/**
 * Recharts numbers a series' labels among the columns it drew, and it draws none for a zero month, so after a zero
 * month its `index` runs one behind the month. The month is the n-th month with a value; the label text confirms it.
 */
function monthOf(data: LabelData, series: 'a' | 'b', drawnIndex: number, value: unknown) {
  const labelKey = series === 'a' ? 'labelA' : 'labelB';
  const drawn = data.flatMap((point, month) => (point[series] ? [month] : []));
  const month = drawn[drawnIndex];
  return month !== undefined && data[month][labelKey] === value ? month : drawnIndex;
}

/** Where a label sits horizontally: its anchor by month (edges keep it inside the plot) and the span its text covers. */
function labelSpan(columnX: number, columnWidth: number, month: number, count: number, text: string) {
  const anchor = month >= count - 2 ? 'end' : month === 0 ? 'start' : 'middle';
  const anchorX = anchor === 'end' ? columnX + columnWidth : anchor === 'start' ? columnX : columnX + columnWidth / 2;
  const textWidth = text.length * LABEL_CHAR_WIDTH;
  const left = anchor === 'end' ? anchorX - textWidth : anchor === 'middle' ? anchorX - textWidth / 2 : anchorX;
  return { anchor, anchorX, left, right: left + textWidth } as const;
}

/**
 * The columns' real geometry, from one drawn column: every month's group is centred on a pitch of
 * (centre - plot left) / (month + 1/2), and each column keeps the width Recharts gave this one (2px between a pair).
 */
function columnBox(data: LabelData, series: 'a' | 'b', bar: { x: number; width: number }, month: number) {
  const two = data.some((point) => point.b != null);
  const center = two ? (series === 'a' ? bar.x + bar.width + 1 : bar.x - 1) : bar.x + bar.width / 2;
  const pitch = (center - PLOT_LEFT) / (month + 0.5);
  const columnOf = (j: number, which: 'a' | 'b') => {
    const centre = PLOT_LEFT + (j + 0.5) * pitch;
    const start = two ? centre - bar.width - 1 : centre - bar.width / 2;
    const left = which === 'a' ? start : start + bar.width + 2;
    return { left, right: left + bar.width };
  };
  return { columnOf, two };
}

/**
 * `peak` mode: one label on the tallest column and one on the latest month's first series, nothing else. A label
 * wider than its column runs over the months beside it, so it sits above the tallest column (either series) under its
 * text and never on a column; the latest label gives way when it would touch the peak's.
 * ponytail: text width is estimated (0.62em per character at the 14px label), not measured.
 */
const peakLabel = (data: LabelData, series: 'a' | 'b') => (props: LabelProps) => {
  const { x = 0, y = 0, width = 0, height, index = 0, value } = props;
  const { peak, last } = peakLabelIndexes(data);
  const month = monthOf(data, series, index, value);
  const isPeak = peak?.index === month && peak.series === series;
  const isLast = series === 'a' && month === last && !(peak?.index === month && peak.series === 'b');
  if (value == null || value === '' || !(isPeak || isLast)) return null;
  const bar = { x: Number(x), y: Number(y), width: Number(width), height: Number(height ?? 0) };
  const text = String(value);
  const { columnOf, two } = columnBox(data, series, bar, month);
  const span = labelSpan(bar.x, bar.width, month, data.length, text);
  if (!isPeak && peak) {
    const peakColumn = columnOf(peak.index, peak.series);
    const peakText = (peak.series === 'a' ? data[peak.index].labelA : data[peak.index].labelB) ?? '';
    const peakSpan = labelSpan(peakColumn.left, bar.width, peak.index, data.length, peakText);
    if (span.left < peakSpan.right + 6 && span.right > peakSpan.left - 6) return null;
  }
  // A column drawn at its minimum size has no usable scale: keep the label on the column.
  const own = data[month][series] ?? 0;
  let tallest = own;
  if (bar.height > 2 && own) {
    for (let j = 0; j < data.length; j += 1) {
      for (const which of two ? (['a', 'b'] as const) : (['a'] as const)) {
        const column = columnOf(j, which);
        if (column.right >= span.left - 2 && column.left <= span.right + 2) tallest = Math.max(tallest, data[j][which] ?? 0);
      }
    }
  }
  const top = bar.height > 2 && own ? bar.y + bar.height - tallest * (bar.height / own) : bar.y;
  return <text x={span.anchorX} y={top - 5} textAnchor={span.anchor} style={LABEL_STYLE}>{text}</text>;
};

/** A value label above a column: every non-zero column, or only the latest (`lastOnly`). Zero columns carry no label. */
const columnLabel = (data: LabelData, series: 'a' | 'b', lastOnly: boolean, side: 'middle' | 'end' | 'start' = 'middle', paired = false, centerOnBar = false) => (props: { x?: number | string; y?: number | string; width?: number | string; index?: number; value?: unknown }) => {
  const { x = 0, y = 0, width = 0, index = 0, value } = props;
  const lastNonZero = data.reduce((last, point, pointIndex) => point[series] != null && point[series] !== 0 ? pointIndex : last, -1);
  const month = monthOf(data, series, index, value);
  if (value == null || value === '' || !data[month]?.[series] || (lastOnly && month !== lastNonZero)) return null;
  const barX = Number(x);
  const barWidth = Number(width);
  // Paired labels meet at the midpoint between the columns. Each series keeps its own half of the month,
  // so their values stay readable even when both amounts are non-zero.
  // The pair's midpoint is the 2px gap between the columns; each label keeps 3px off it so the two never touch.
  // Finance (`centerOnBar`) keeps each label over its own bar, on separate rows so close amounts stay legible.
  const pairedCenter = side === 'end' ? barX + barWidth - 2 : barX + 2;
  const anchorX = centerOnBar
    ? barX + barWidth / 2
    : paired ? pairedCenter : side === 'end' ? barX + barWidth : side === 'start' ? barX : barX + barWidth / 2;
  const labelY = Number(y) - (centerOnBar && series === 'b' ? 22 : 5);
  return <text x={anchorX} y={labelY} textAnchor={centerOnBar ? 'middle' : side} style={LABEL_STYLE}>{String(value)}</text>;
};

/**
 * Columns over time or over days. The first series is the accent; a second series (a comparison) is grey. With
 * `labelAll` every non-zero column carries its value, otherwise only the latest. Beyond six months a second series
 * is not labelled on the bars (its values are in the tooltip and the accessible name).
 */
/** Thin marks: a column never grows past this, however few months there are. */
const COLUMN_MAX = 14;

export const MonthColumns: React.FC<{
  points: ColumnPoint[];
  ariaLabel: string;
  seriesNames?: [string, string?];
  labelAll?: boolean;
  height?: number;
  /** Center each paired series value over its own bar when both direct labels need to stay visible. */
  pairedLabelsOnBars?: boolean;
  /** Keep paired value labels legible on narrow screens; the chart can scroll horizontally. */
  minWidth?: number;
  tickInterval?: number;
  /** Fill the parent's remaining height (a flex column) instead of a fixed height; `height` is then the minimum. */
  fill?: boolean;
  /** Draw a value axis with a few faint horizontal lines (values on the left), and label only the tallest and latest columns. */
  valueAxis?: (value: number) => string;
}> = ({ points, ariaLabel, seriesNames, labelAll = false, height = 168, pairedLabelsOnBars = false, minWidth, tickInterval = 0, fill = false, valueAxis }) => {
  const reduced = usePrefersReducedMotion();
  const two = points.some((point) => point.b !== undefined);
  const data = points.map((point) => ({ ...point }));
  const legendItems = two && seriesNames?.[0] && seriesNames[1]
    ? [
      { label: seriesNames[0], tone: 'accent' as const },
      { label: seriesNames[1], tone: 'second' as const },
    ]
    : null;
  return (
    <>
      {legendItems && <SeriesKey items={legendItems} />}
      <div className={[minWidth ? 'overflow-x-auto' : '', fill ? 'flex flex-1 flex-col' : ''].join(' ').trim() || undefined} role={minWidth ? 'region' : undefined} aria-label={minWidth ? ariaLabel : undefined} tabIndex={minWidth ? 0 : undefined}>
        <div role="img" className={fill ? 'flex-1' : undefined} aria-label={`${ariaLabel}. ${points.map((point) => `${point.tick}: ${[point.labelA && `${two && seriesNames?.[0] ? `${seriesNames[0]} ` : ''}${point.labelA}`, point.labelB && `${seriesNames?.[1] ? `${seriesNames[1]} ` : ''}${point.labelB}`].filter(Boolean).join(', ')}`).join('; ')}`} style={fill ? { minHeight: height, minWidth } : { height, minWidth }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: COLUMN_PLOT_TOP, right: two && !valueAxis ? 40 : 4, bottom: 0, left: COLUMN_MARGIN_LEFT }} barGap={2} barCategoryGap="14%">
              {valueAxis && <CartesianGrid vertical={false} stroke={chartTheme.grid} strokeOpacity={0.45} />}
              <XAxis dataKey="tick" tick={<PlainTick anchor="middle" dy={14} />} tickLine={false} stroke={chartTheme.grid} interval={tickInterval} />
              {valueAxis
                ? <YAxis width={VALUE_AXIS_WIDTH} tickCount={4} interval={0} axisLine={false} tickLine={false} domain={[0, 'auto']} tick={<PlainTick anchor="end" dy={4} format={valueAxis} />} />
                : <YAxis hide domain={[0, 'auto']} />}
              <Tooltip cursor={tooltipCursorFill} contentStyle={tooltipContentStyle} labelStyle={tooltipLabelStyle} formatter={(_value, key, item) => [(key === 'a' ? item.payload.labelA : item.payload.labelB) ?? '', key === 'a' ? seriesNames?.[0] ?? '' : seriesNames?.[1] ?? '']} />
              <Bar dataKey="a" fill={toneFill.accent} radius={[3, 3, 0, 0]} maxBarSize={COLUMN_MAX} isAnimationActive={!reduced} minPointSize={(value: number | null | undefined) => value == null || value === 0 ? 0 : 2}>
                <LabelList dataKey="labelA" content={valueAxis ? peakLabel(data, 'a') : columnLabel(data, 'a', !labelAll, two ? 'end' : 'middle', two, pairedLabelsOnBars && two)} />
              </Bar>
              {two && (
                <Bar dataKey="b" fill={toneFill.second} radius={[3, 3, 0, 0]} maxBarSize={COLUMN_MAX} isAnimationActive={!reduced} minPointSize={(value: number | null | undefined) => value == null || value === 0 ? 0 : 2}>
                  <LabelList dataKey="labelB" content={valueAxis ? peakLabel(data, 'b') : columnLabel(data, 'b', !labelAll || points.length > 6, 'start', true, pairedLabelsOnBars)} />
                </Bar>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </>
  );
};

export interface Part { key: string; label: string; value: number }

/** One-hue steps in order, darkest first: parts of a whole read as ordered, no rainbow. */
const STEPS = [
  { fill: 'hsl(var(--primary))' },
  { fill: 'hsl(var(--primary) / 0.62)' },
  { fill: 'hsl(var(--primary) / 0.4)' },
  { fill: 'hsl(var(--primary) / 0.25)' },
  { fill: 'hsl(var(--primary) / 0.14)' },
];

/**
 * Parts of a whole as ONE stacked bar, labelled on the bar itself: each segment wide enough carries its name and
 * count; a segment too narrow for its name carries the count and its name follows under the bar, next to its own
 * swatch. No separate legend. Parts with no value are left out.
 */
export const StackedBar: React.FC<{ parts: Part[]; ariaLabel: string }> = ({ parts, ariaLabel }) => {
  const shown = parts.filter((part) => part.value > 0);
  const total = shown.reduce((sum, part) => sum + part.value, 0);
  const step = (index: number) => STEPS[Math.min(index, STEPS.length - 1)];
  // The bar is the picture; every name and value is in the key under it, on the card's left edge and at full
  // contrast (a name inside a pale segment failed contrast in dark mode and sat off the card's text edge).
  return (
    <div>
      <svg role="img" aria-label={`${ariaLabel}. ${shown.map((part) => `${part.label} ${part.value}`).join(', ')}`} className="block h-11 w-full overflow-hidden rounded-md">
        {shown.map((part, index) => {
          const x = (shown.slice(0, index).reduce((sum, prior) => sum + prior.value, 0) / total) * 100;
          // A 2px card-coloured seam between parts; each part keeps its title for a pointer hover.
          return <rect key={part.key} x={`${x}%`} width={`${(part.value / total) * 100}%`} height="100%" style={{ fill: step(index).fill, stroke: 'hsl(var(--card))', strokeWidth: 2 }}><title>{`${part.label} ${part.value}`}</title></rect>;
        })}
      </svg>
      <ul className="mt-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-control text-muted-foreground">
        {shown.map((part, index) => (
          <li key={part.key} className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: step(index).fill }} />{part.label} <span className="tabular text-foreground">{part.value}</span></li>
        ))}
      </ul>
    </div>
  );
};

/**
 * The card around one chart. `known === false` draws nothing: the chart is left out and counted, with its reason,
 * in the page's one hidden-figures line.
 */
export const ChartCard: React.FC<{
  title: string;
  actions?: React.ReactNode;
  /** Whether the chart has data to draw. Undefined while loading. */
  known?: boolean;
  hiddenReason?: string;
  pending?: boolean;
  error?: { title: string; retry: () => void };
  className?: string;
  testId?: string;
  /** Inside another card: a titled section with no frame of its own. */
  embedded?: boolean;
  /** Height the filled chart takes, so its loading skeleton holds the same space. */
  pendingHeight?: number;
  /** The filled body's silhouette, drawn while loading (default: a column chart). */
  skeleton?: SkeletonSpec;
  children: React.ReactNode;
}> = ({ title, actions, known = true, hiddenReason, pending = false, error, className, testId, embedded = false, pendingHeight, skeleton, children }) => {
  const hide = !pending && !error && !known;
  useFigureReport(hide && hiddenReason ? [{ label: title, reason: hiddenReason }] : []);
  if (hide) return null;
  const shape: SkeletonSpec = { shape: 'chart', rows: 2, ...skeleton, minHeight: skeleton?.minHeight ?? pendingHeight };
  const loadingBody = <ListState variant="loading" shape={shape.shape} rows={shape.rows} minHeight={shape.minHeight} />;
  const errorBody = error ? <ListState variant="error" title={error.title} onRetry={error.retry} quiet /> : null;
  const body = pending ? loadingBody : error ? errorBody : children;
  if (embedded) {
    return (
      <section className={`${className ?? ''} flex flex-col`} data-testid={testId} aria-label={title}>
        <div className="mb-2 flex items-baseline justify-between gap-3"><h3 className="text-control font-semibold">{title}</h3>{actions}</div>
        {body}
      </section>
    );
  }
  return (
    <Card className={`flex flex-col ${className ?? ''}`} data-testid={testId} aria-label={title}>
      <CardHead level={2} actions={actions}>{title}</CardHead>
      {/* The body takes a stretched card's height, so a body built to fill (a figure grid) can. */}
      <div className="flex flex-1 flex-col px-[var(--panel-inset)] pb-4">
        {body}
      </div>
    </Card>
  );
};
