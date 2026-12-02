import { assertEquals } from 'jsr:@std/assert@1';
import { encodeOtlpMetrics, encodedAttributes, encodedMetricNames } from './otlpMetrics.ts';
import { OPS_METRICS_ALLOWLIST } from './allowlist.ts';

const values = new Map<string, { value: number; timestampMs?: number }>([
  ['pg_up', { value: 1, timestampMs: 1733070000000 }],
  ['node_load1', { value: 0.42 }],
  ['pg_stat_database_xact_commit_total', { value: 1000 }],
]);

const encoded = () => encodeOtlpMetrics(values, { serviceName: 'supabase', scrapedAtMs: 1733070060000 });

interface OtlpMetric {
  name?: string;
  gauge?: { dataPoints: Record<string, unknown>[] };
  sum?: { dataPoints: Record<string, unknown>[]; aggregationTemporality: number; isMonotonic: boolean };
}
interface OtlpBody {
  resourceMetrics: { scopeMetrics: { metrics: OtlpMetric[] }[] }[];
}
const parsedBody = (): OtlpBody => JSON.parse(encoded()) as OtlpBody;
const findMetric = (name: string): OtlpMetric =>
  parsedBody().resourceMetrics[0].scopeMetrics[0].metrics.find((m) => m.name === name)!;

Deno.test('AC-OMR-011 resource attributes carry ONLY service.name (no ref/host/user values)', () => {
  const attrs = encodedAttributes(encoded());
  assertEquals(attrs.length, 1);
  assertEquals(attrs[0].key, 'service.name');
  assertEquals(attrs[0].value, 'supabase');
});

Deno.test('AC-OMR-011 gauges encode as gauge data points', () => {
  const m = findMetric('pg_up');
  assertEquals(m.name, 'pg_up');
  assertEquals(m.gauge!.dataPoints.length, 1);
  assertEquals(m.gauge!.dataPoints[0].asDouble, 1);
  assertEquals(m.gauge!.dataPoints[0].timeUnixNano, '1733070000000000000');
  assertEquals(m.gauge!.dataPoints[0].attributes, undefined);
});

Deno.test('AC-OMR-011 counters encode as cumulative monotonic sums (Prometheus _total relayed verbatim, spec R5)', () => {
  const m = findMetric('pg_stat_database_xact_commit_total');
  assertEquals(m.name, 'pg_stat_database_xact_commit_total');
  assertEquals(m.sum!.aggregationTemporality, 2); // CUMULATIVE
  assertEquals(m.sum!.isMonotonic, true);
  const dp = m.sum!.dataPoints[0];
  assertEquals(dp.asDouble, 1000);
  assertEquals(typeof dp.timeUnixNano, 'string');
});

Deno.test('AC-OMR-011 a point without an exporter timestamp uses the scrape time', () => {
  const load1 = findMetric('node_load1');
  assertEquals(load1.gauge!.dataPoints[0].timeUnixNano, '1733070060000000000');
});

Deno.test('AC-OMR-011 one metric per resolved series; the allowlist is the cardinality ceiling', () => {
  const all = new Map(OPS_METRICS_ALLOWLIST.map((r) => [r.name, { value: 1 }]));
  const body = encodeOtlpMetrics(all, { serviceName: 'supabase', scrapedAtMs: 0 });
  const names = encodedMetricNames(body);
  assertEquals(names.length, OPS_METRICS_ALLOWLIST.length);
  assertEquals(new Set(names).size, names.length);
  for (const n of names) assertEquals(OPS_METRICS_ALLOWLIST.some((r) => r.name === n), true);
});
