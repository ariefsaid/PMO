import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { ParseError, parsePrometheusText, resolveSeries, type ParsedSample } from './promText.ts';
import { OPS_METRICS_ALLOWLIST } from './allowlist.ts';

const SAMPLE_TEXT = [
  '# HELP pg_up Database is up',
  '# TYPE pg_up gauge',
  'pg_up 1',
  '# TYPE node_load1 gauge',
  'node_load1 0.42 1733070000000',
  'node_load5 0.31',
  'node_memory_MemAvailable_bytes 1.234e+09',
  'pg_stat_database_num_backends{datid="16384",datname="postgres"} 7',
  'pg_stat_database_num_backends{datid="1",datname="template1"} 0',
  'pgbouncer_pools_client_waiting_connections{pool="a"} 2',
  'pgbouncer_pools_client_waiting_connections{pool="b"} 3',
  'node_filesystem_avail_bytes{device="sda1",mountpoint="/"} 5.5e10',
  'node_filesystem_avail_bytes{device="tmpfs",mountpoint="/dev/shm"} 1.0e7',
  'node_disk_io_time_seconds_total{device="sda"} 123.5',
  'pg_stat_database_xact_commit_total{datname="postgres"} 1000',
  'pg_stat_database_xact_rollback_total{datname="postgres"} 10',
  'pg_stat_statements_total_time_seconds 456.7',
  'pg_database_size_mb{datname="postgres"} 512',
].join('\n');

Deno.test('AC-OMR-010 parses a captured-style payload: comments, escapes, exponent values, timestamps', () => {
  const parsed = parsePrometheusText(SAMPLE_TEXT);
  const load1 = parsed.find((s) => s.name === 'node_load1')!;
  assertEquals(load1.value, 0.42);
  assertEquals(load1.timestampMs, 1733070000000);
  const escaped = parsePrometheusText('x{a="b\\"c\\\\d\\n"} 1');
  assertEquals(escaped[0].labels.a, 'b"c\\d\n');
});

Deno.test('AC-OMR-010 selector picks the app database and drops other datname rows', () => {
  const r = resolveSeries(parsePrometheusText(SAMPLE_TEXT));
  assertEquals(r.values.get('pg_stat_database_num_backends')?.value, 7);
  assertEquals(r.values.get('pg_database_size_mb')?.value, 512);
  assertEquals(r.missing, []);
  assertEquals(r.ambiguous, []);
});

Deno.test('AC-OMR-010 pick reducers collapse multi-sample series deterministically (sum waiting, min free bytes)', () => {
  const r = resolveSeries(parsePrometheusText(SAMPLE_TEXT));
  assertEquals(r.values.get('pgbouncer_pools_client_waiting_connections')?.value, 5);
  assertEquals(r.values.get('node_filesystem_avail_bytes')?.value, 1.0e7);
});

Deno.test('AC-OMR-010 a series absent from the payload is missing (fail loud, never zero)', () => {
  const text = SAMPLE_TEXT.split('\n').filter((l) => !l.startsWith('pg_up')).join('\n');
  const r = resolveSeries(parsePrometheusText(text));
  assertEquals(r.missing, ['pg_up']);
});

Deno.test('AC-OMR-010 multiple matching samples without select/pick are ambiguous (never silently picked)', () => {
  const rules = [{ name: 'multi', kind: 'gauge', concern: 'cpu' }] as const;
  const r = resolveSeries([{ name: 'multi', value: 1, labels: {} }, { name: 'multi', value: 2, labels: {} }] as ParsedSample[], rules as unknown as typeof OPS_METRICS_ALLOWLIST);
  assertEquals(r.ambiguous, ['multi']);
});

Deno.test('AC-OMR-010 malformed input is a ParseError (never a silently wrong value)', () => {
  assertThrows(() => parsePrometheusText('no_value_here'), ParseError);
  assertThrows(() => parsePrometheusText('x{a="unterminated} 1'), ParseError);
  assertThrows(() => parsePrometheusText('x NaN'), ParseError);
  assertThrows(() => parsePrometheusText('x +Inf'), ParseError);
  assertThrows(() => parsePrometheusText('x 1 notanumber'), ParseError);
});

Deno.test('AC-OMR-010 the parse bound refuses oversized sample counts (bounded CPU)', () => {
  const lines = Array.from({ length: 5010 }, (_, i) => `m_${i} 1`).join('\n');
  assertThrows(() => parsePrometheusText(lines, 5000), ParseError);
});
