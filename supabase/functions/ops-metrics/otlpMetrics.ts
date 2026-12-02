/**
 * otlpMetrics — encode resolved series into an OTLP/HTTP **JSON** ExportMetricsServiceRequest
 * (#3304, T-3304-3; AC-OMR-011). PostHog Application Metrics ingests OTLP at `POST /i/v1/metrics`
 * (https://posthog.com/docs/metrics, fetched 2026-12-01); the JSON encoding is the OTLP spec's
 * canonical JSON mapping — ASSUMED accepted (the docs point any standard OTel client at the
 * endpoint); acceptance is the stored-sample check, never a 200 (FR-OMR-016).
 *
 * Shape guarantees the tests pin (spec §5 AC-OMR-011):
 * - resource.attributes carries ONLY `service.name` (no ref/host/user — FR-OMR-002);
 * - gauges encode as `gauge.dataPoints[]`, counters as `sum` with `isMonotonic: true` and
 *   `aggregationTemporality: 2` (CUMULATIVE, spec §4-R5);
 * - data points carry no attributes and integer-nanosecond timestamps;
 * - one metric per allowlisted series — the cardinality ceiling is the allowlist itself.
 */
import type { ResolvedValue } from './promText.ts';
import { ruleFor } from './allowlist.ts';

export const SCOPE_NAME = 'ops-metrics-relay';
const AGGREGATION_TEMPORALITY_CUMULATIVE = 2;

export interface EncodeOptions {
  serviceName: string;
  /** ms epoch the samples were scraped at; sample timestamps win when the exporter supplied one. */
  scrapedAtMs: number;
}

export function encodeOtlpMetrics(
  values: Map<string, ResolvedValue>,
  opts: EncodeOptions,
): string {
  const metrics: Record<string, unknown>[] = [];
  for (const [name, resolved] of values) {
    const rule = ruleFor(name);
    if (!rule) continue; // never export a series the allowlist does not name (defensive)
    const timeUnixNano = String(BigInt(Math.round(resolved.timestampMs ?? opts.scrapedAtMs)) * 1_000_000n);
    const dataPoint: Record<string, unknown> = { asDouble: resolved.value, timeUnixNano, startTimeUnixNano: timeUnixNano };
    if (rule.kind === 'counter') {
      metrics.push({
        name,
        ...(rule.description ? { description: rule.description } : {}),
        ...(rule.unit ? { unit: rule.unit } : {}),
        sum: { dataPoints: [dataPoint], aggregationTemporality: AGGREGATION_TEMPORALITY_CUMULATIVE, isMonotonic: true },
      });
    } else {
      metrics.push({
        name,
        ...(rule.description ? { description: rule.description } : {}),
        ...(rule.unit ? { unit: rule.unit } : {}),
        gauge: { dataPoints: [dataPoint] },
      });
    }
  }
  const body = {
    resourceMetrics: [
      {
        resource: { attributes: [{ key: 'service.name', value: { stringValue: opts.serviceName } }] },
        scopeMetrics: [
          { scope: { name: SCOPE_NAME }, metrics },
        ],
      },
    ],
  };
  return JSON.stringify(body);
}

/** Every metric name present in an encoded OTLP JSON body (test/acceptance helper). */
export function encodedMetricNames(body: string): string[] {
  const parsed = JSON.parse(body) as {
    resourceMetrics?: { scopeMetrics?: { metrics?: { name?: string }[] }[] }[];
  };
  const names: string[] = [];
  for (const rm of parsed.resourceMetrics ?? []) {
    for (const sm of rm.scopeMetrics ?? []) {
      for (const m of sm.metrics ?? []) if (m.name) names.push(m.name);
    }
  }
  return names;
}

/** Collect every attribute key/value pair in an encoded body (test helper for AC-OMR-009). */
export function encodedAttributes(body: string): { key: string; value: string }[] {
  const parsed = JSON.parse(body) as {
    resourceMetrics?: { resource?: { attributes?: { key: string; value: Record<string, string> }[] } }[];
  };
  const out: { key: string; value: string }[] = [];
  for (const rm of parsed.resourceMetrics ?? []) {
    for (const a of rm.resource?.attributes ?? []) {
      out.push({ key: a.key, value: Object.values(a.value ?? {}).join('') });
    }
  }
  return out;
}
