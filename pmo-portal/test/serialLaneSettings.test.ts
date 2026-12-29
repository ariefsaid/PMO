// The ERP-bed serial specs name a missing setting, and share one bench address default (#3373, #2413).
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { laneIncomplete, servedPairHint } from '../e2e/serial/_laneSettings';

const FULL = {
  SUPABASE_URL: 'url-value', VITE_SUPABASE_ANON_KEY: 'anon-value', SUPABASE_SERVICE_ROLE_KEY: 'service-value',
  ERPNEXT_BENCH_API_KEY: 'bench-key-value', ERPNEXT_BENCH_API_SECRET: 'bench-secret-value',
};
const serialDir = resolve(__dirname, '../e2e/serial');
const sources = readdirSync(serialDir).filter((f) => f.endsWith('.ts')).sort()
  .map((name) => ({ name, source: readFileSync(resolve(serialDir, name), 'utf8') }));

describe('laneIncomplete', () => {
  it('names only the setting that is missing, and prints no value', () => {
    const text = laneIncomplete('AC-X-001', { ...FULL, ERPNEXT_BENCH_API_SECRET: '' });
    expect(text).toContain('AC-X-001');
    expect(text).toContain('missing: ERPNEXT_BENCH_API_SECRET.');
    expect(text).not.toContain('-value');
  });

  it('accepts either name of a setting that has two', () => {
    const { SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anon, ...rest } = FULL;
    const env = { ...rest, VITE_SUPABASE_URL: url, SUPABASE_ANON_KEY: anon, SUPABASE_SERVICE_ROLE_KEY: undefined };
    expect(laneIncomplete('AC-X-001', env)).toContain('missing: SUPABASE_SERVICE_ROLE_KEY.');
  });

  it('never reports a pair that only the served functions read', () => {
    expect(laneIncomplete('AC-X-001', {})).not.toMatch(/E2E_INLINE|LOCAL_BENCH/);
  });
});

describe('servedPairHint', () => {
  it('names the pair when the served function reports it unresolved', () => {
    const hint = servedPairHint('e2e-inline', '{"message":"ERPNext credentials unresolved for this org"}');
    expect(hint).toContain('E2E_INLINE_KEY');
    expect(hint).toContain('E2E_INLINE_SECRET');
  });

  it('stays silent for any other failure', () => {
    expect(servedPairHint('e2e-inline', '{"message":"ERPNext refused the document"}')).toBe('');
  });
});

describe('the serial ERP-bed specs', () => {
  it('every reader of ERPNEXT_BENCH_URL uses the default the runbook states', () => {
    const offenders = sources.filter(({ source }) => /process\.env\.ERPNEXT_BENCH_URL(?! \?\? 'http:\/\/localhost:8080')/.test(source));
    expect(offenders.map((o) => o.name)).toEqual([]);
  });

  it('every spec that refuses an incomplete lane names a setting', () => {
    const refusals = sources.flatMap(({ name, source }) =>
      [...source.matchAll(/if ?\(FUNCTIONS_(?:URL|TARGET) && !(?:LANE_)?READY\)[\s{]*throw new Error\(([\s\S]*?)\);/g)].map((m) => ({ name, text: m[1] })));
    expect(refusals.length).toBeGreaterThan(30);
    expect(refusals.filter(({ text }) => !/laneIncomplete\(|\b(?:SUPABASE|ERPNEXT)_[A-Z]/.test(text)).map((r) => r.name)).toEqual([]);
  });

  it('AC-ENA-040 names its key pair from the served answer, not from its own environment', () => {
    const source = sources.find(({ name }) => name.startsWith('AC-ENA-040'))?.source ?? '';
    expect(source.includes("servedPairHint('e2e-inline', rawBody)")).toBe(true);
    expect(source.includes('process.env.E2E_INLINE')).toBe(false);
  });
});
