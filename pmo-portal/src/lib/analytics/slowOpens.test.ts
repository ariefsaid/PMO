/**
 * Unit coverage for the slow/failed-open read side (owner ask, 1 Dec 2026: "react promptly").
 * The SQL is the part that silently lies if it is wrong — a window parsed as days instead of
 * hours, or a broken WHERE clause, reads as "all quiet" on a bad morning.
 */
import { describe, it, expect } from 'vitest';
import {
  MIN_PERCENTILE_SAMPLES,
  buildSlowRowsQuery,
  buildSummaryQuery,
  formatReport,
  parseSince,
  releaseCoverage,
  summarizeOpens,
  summarizeReads,
  toObjects,
} from '../../../../scripts/posthog/slowOpens.mjs';
import slowOpensDashboard from '../../../../scripts/posthog/spec/slowOpens.mjs';

describe('parseSince — a wrong window must never pass silently', () => {
  it('accepts the documented shapes and defaults to two hours', () => {
    expect(parseSince('30m')).toBe('interval 30 minute');
    expect(parseSince('2h')).toBe('interval 2 hour');
    expect(parseSince('7d')).toBe('interval 7 day');
    expect(parseSince()).toBe('interval 2 hour');
  });

  it('rejects anything that is not <number><m|h|d> — including an injection attempt', () => {
    for (const bad of ['2 hour; drop table events', '2', 'h', '-1h', '0h', '', '2 hours']) {
      expect(() => parseSince(bad)).toThrow(/--since/);
    }
  });
});

describe('the two HogQL statements', () => {
  it('rolls up per release, page hierarchy, and cohort axes with completed-only duration stats', () => {
    const sql = buildSummaryQuery('2h');
    expect(sql).toContain("event = 'route_first_data'");
    expect(sql).toContain('now() - interval 2 hour');
    expect(sql).toContain('>= 10000');
    expect(sql).toContain('properties.timed_out');
    expect(sql).toContain('properties.abandoned');
    expect(sql).toContain('properties.nav_group');
    expect(sql).toContain('properties.module');
    expect(sql).toContain('properties.page_type');
    expect(sql).toContain('properties.temperature');
    expect(sql).toContain('properties.tab_hidden');
    expect(sql).toContain('properties.network');
    expect(sql).toContain('group by release, nav_group, module, page_type, route, temperature, tab_hidden, network');
    expect(sql).toContain('as completed');
    expect(sql).toContain('avgIf(');
    expect(sql).toContain('quantileIf(0.9)');
    // Duration stats must never mix timed_out or abandoned opens with completed loads.
    expect(sql).not.toMatch(/round\(avg\(/);
    expect(sql).not.toMatch(/round\(quantile\(0\.9\)\(/);
  });

  it('pulls slow, timed-out, and fast failed rows, bounded, with the attribution fields', () => {
    const sql = buildSlowRowsQuery('30m');
    expect(sql).toContain('interval 30 minute');
    expect(sql).toContain('properties.module');
    expect(sql).toContain('properties.page_type');
    expect(sql).toContain('properties.section');
    expect(sql).toContain('properties.pending_reads');
    expect(sql).toContain('properties.slow_reads');
    expect(sql).toContain('properties.failed_reads');
    expect(sql).toContain('limit 500');
    // The slow/failed-row filter must be parenthesised and include fast failed reads.
    expect(sql).toMatch(/and \(\s*.*timed_out.* or .*>= 10000 or .*failed_reads.* != ''\s*\)/s);
  });

  it('never interpolates a caller string that parseSince rejected', () => {
    expect(() => buildSummaryQuery('2h; drop')).toThrow();
  });
});

describe('dashboard spec tiles — completed-only timings + sample counts (AC-MC-009)', () => {
  const insights = slowOpensDashboard[0].insights;

  it('Tile 2 separates completed, timed-out, and abandoned opens and computes p90 over completed only', () => {
    const tile2 = insights.find((i: { name: string }) => i.name.includes('Slow opens by release'));
    if (!tile2) throw new Error('expected Tile 2 insight');
    const sql = tile2.query.source.query;
    expect(sql).toContain('as completed');
    expect(sql).toContain('as timeouts');
    expect(sql).toContain('as abandoned');
    expect(sql).toContain('quantileIf(0.9)');
    expect(sql).not.toMatch(/round\(quantile\(0\.9\)\(/);
  });

  it('Tile 5 computes network duration over completed opens only with sample counts', () => {
    const tile5 = insights.find((i: { name: string }) => i.name.includes('by network'));
    if (!tile5) throw new Error('expected Tile 5 insight');
    expect(tile5.query.source.kind).toBe('HogQLQuery');
    const sql = tile5.query.source.query;
    expect(sql).toContain('as completed');
    expect(sql).toContain('as timeouts');
    expect(sql).toContain('as abandoned');
    expect(sql).toContain('avgIf(');
    expect(sql).toContain('quantileIf(0.9)');
  });
});

describe('summarizeOpens — the number an operator reacts to', () => {
  const rows = [
    { release: 'abc1234', module: 'projects', page_type: 'record', route: '/projects/:projectId/:tab', opens: 20, over_10s: 4, timeouts: 2, abandoned: 1, hidden: 0, avg_ms: 3200, p90_ms: 9000 },
    { release: '', nav_group: 'delivery', module: 'work-orders', page_type: 'record', route: '/work-orders/:id', opens: 10, over_10s: 6, timeouts: 5, abandoned: 0, hidden: 1, avg_ms: 8000, p90_ms: 15000 },
    { release: 'def5678', module: 'stock', page_type: 'list', route: '/stock', opens: 0, over_10s: 0, timeouts: 0, abandoned: 0, hidden: 0, avg_ms: 0, p90_ms: 0 },
  ];

  it('adds over-10 s and timeout percentages, guarding a zero denominator', () => {
    const [worst, second, empty] = summarizeOpens(rows);
    expect(worst.over_10s_pct).toBe(60);
    expect(worst.timeout_pct).toBe(50);
    expect(second.over_10s_pct).toBe(20);
    expect(empty.over_10s_pct).toBe(0);
  });

  it('keeps the agreed names on every row (nav group, module, page type)', () => {
    const worst = summarizeOpens(rows)[0];
    expect(worst).toMatchObject({ nav_group: 'delivery', module: 'work-orders', page_type: 'record' });
    // A map that has not published a nav group yet yields an empty value, never a guess.
    expect(summarizeOpens(rows).find((row: { module: string }) => row.module === 'projects')?.nav_group).toBe('');
  });

  it('sorts the worst page first, so the top line is the one to open', () => {
    expect(summarizeOpens(rows)[0].route).toBe('/work-orders/:id');
  });

  it('accepts the /query {columns, results} payload as well as row objects', () => {
    const payload = {
      columns: ['release', 'route', 'opens', 'over_10s'],
      results: [['abc1234', '/home', 5, 1]],
    };
    expect(summarizeOpens(payload)).toEqual([expect.objectContaining({ release: 'abc1234', route: '/home', over_10s_pct: 20 })]);
  });

  it('coerces PostHog string numbers instead of concatenating them', () => {
    const [row] = summarizeOpens([{ release: 'x', route: '/home', opens: '10', over_10s: '5' }]);
    expect(row.opens).toBe(10);
    expect(row.over_10s_pct).toBe(50);
  });

  it('suppresses p90_ms when completed opens < MIN_PERCENTILE_SAMPLES (30) and preserves it at >= 30', () => {
    expect(MIN_PERCENTILE_SAMPLES).toBe(30);
    const [low, high, zeroCompleted] = summarizeOpens([
      { release: 'abc1234', route: '/a', opens: 35, completed: 29, timeouts: 4, abandoned: 2, avg_ms: 1500, p90_ms: 4200, temperature: 'cold', tab_hidden: false, network: '4g' },
      { release: 'abc1234', route: '/b', opens: 35, completed: 30, timeouts: 3, abandoned: 2, avg_ms: 1400, p90_ms: 3900, temperature: 'warm', tab_hidden: true, network: '3g' },
      { release: 'abc1234', route: '/c', opens: 5, completed: 0, timeouts: 5, abandoned: 0, avg_ms: 15000, p90_ms: 15000 },
    ]);
    const byRoute = Object.fromEntries([low, high, zeroCompleted].map((r) => [r.route, r]));
    expect(byRoute['/a'].low_volume).toBe(true);
    expect(byRoute['/a'].p90_ms).toBeNull();
    expect(byRoute['/a'].avg_ms).toBe(1500);
    expect(byRoute['/b'].low_volume).toBe(false);
    expect(byRoute['/b'].p90_ms).toBe(3900);
    expect(byRoute['/b'].temperature).toBe('warm');
    expect(byRoute['/b'].tab_hidden).toBe(true);
    expect(byRoute['/b'].network).toBe('3g');
    expect(byRoute['/c'].avg_ms).toBeNull();
    expect(byRoute['/c'].p90_ms).toBeNull();
  });
});

describe('releaseCoverage — CP-5 / RS-4 release-claim gate', () => {
  it('computes attributed vs missing release share and >= 90% gate', () => {
    const cov = releaseCoverage(summarizeOpens([
      { release: 'abc1234', route: '/a', opens: 90, completed: 90 },
      { release: '', route: '/a', opens: 10, completed: 10 },
    ]));
    expect(cov).toEqual({
      total_opens: 100,
      with_release_opens: 90,
      missing_release_opens: 10,
      coverage_pct: 90,
      meets_claim_gate: true,
    });

    const lowCov = releaseCoverage(summarizeOpens([
      { release: 'abc1234', route: '/a', opens: 40, completed: 40 },
      { release: '', route: '/a', opens: 21, completed: 21 },
    ]));
    expect(lowCov.coverage_pct).toBe(65.6);
    expect(lowCov.meets_claim_gate).toBe(false);
  });
});

describe('summarizeReads — which read, not just which screen', () => {
  const rows = [
    {
      slow_reads: 'project-billing:4200:ok,work-order-sections:15000:pending',
      pending_reads: 'work-order-sections:15000',
      failed_reads: '',
    },
    {
      slow_reads: 'work-order-sections:14950:pending,project-billing:3800:ok',
      pending_reads: 'work-order-sections:14950',
      failed_reads: 'procurement-item-eligibility:rls',
    },
    { slow_reads: '', pending_reads: '', failed_reads: 'procurement-item-eligibility:rls,companies:network' },
  ];

  it('ranks the reads that were still pending at the cap', () => {
    const { pending } = summarizeReads(rows);
    expect(pending[0]).toEqual(expect.objectContaining({ read: 'work-order-sections', count: 2, max_ms: 15000 }));
  });

  it('ranks the slowest reads with their longest wait and outcome', () => {
    const { slow } = summarizeReads(rows);
    const sections = slow.find((row: { read: string }) => row.read === 'work-order-sections');
    expect(sections).toEqual(expect.objectContaining({ count: 2, max_ms: 15000 }));
    expect(slow.find((row: { read: string }) => row.read === 'project-billing')).toEqual(
      expect.objectContaining({ count: 2, max_ms: 4200, outcome: 'ok' }),
    );
  });

  it('keeps the error class on a failed read, so "hung" and "failed" stay apart', () => {
    const { failed } = summarizeReads(rows);
    expect(failed.map((row: { read: string; count: number }) => `${row.read}×${row.count}`)).toEqual([
      'procurement-item-eligibility:rls×2',
      'companies:network×1',
    ]);
  });

  it('survives empty, null and malformed entries without inventing a read', () => {
    const { slow, pending, failed } = summarizeReads([
      {},
      { slow_reads: null, pending_reads: undefined, failed_reads: '' },
      { slow_reads: ',:,:,junk', pending_reads: ',', failed_reads: ':' },
    ]);
    expect(readsNames(slow)).not.toContain('junk');
    expect(pending).toEqual([]);
    expect(readsNames(failed)).not.toContain(':');
  });
});

const readsNames = (rows: Array<{ read: string }>) => rows.map((row) => row.read);

describe('formatReport — the console answer', () => {
  const summary = summarizeOpens([
    { release: '', module: '', page_type: '', route: '/unknown', opens: 21, completed: 12, over_10s: 7, timeouts: 7, abandoned: 2, temperature: 'cold', tab_hidden: true, network: '3g', avg_ms: 9000, p90_ms: 15000 },
    { release: 'abc1234', nav_group: 'delivery', module: 'dashboard', page_type: 'dashboard', route: '/home', opens: 40, completed: 38, over_10s: 1, timeouts: 0, abandoned: 2, temperature: 'warm', tab_hidden: false, network: '4g', avg_ms: 1200, p90_ms: 3000 },
  ]);
  const reads = summarizeReads([
    { slow_reads: 'home-reads:9000:pending', pending_reads: 'home-reads:9000', failed_reads: 'companies:auth' },
  ]);

  it('prints release coverage, cohort axes, separate outcome buckets, and suppresses low-volume p90', () => {
    const text = formatReport({ summary, reads, since: '2h' });
    expect(text).toContain('release coverage: 65.6%');
    expect(text).toContain('release');
    expect(text).toContain('nav group');
    expect(text).toContain('page');
    expect(text).toContain('abnd');
    expect(text).toContain('hidden');
    expect(text).toContain('/unknown');
    expect(text).toContain('(none)'); // an unattributed release is itself the finding
    // Low-volume row (completed=12 < 30) suppresses p90_ms (15000) to '—'; high-volume row (completed=38) keeps 3000.
    expect(text).toContain('3000');
    expect(text).not.toContain('15000');
  });

  it('prints the agreed hierarchy names, and a dash where the map gave none', () => {
    const text = formatReport({ summary, reads, since: '2h' });
    expect(text).toContain('delivery');
    expect(text).toContain('dashboard');
    // The unnamed row must read as a gap, not as a guessed category.
    expect(text).toMatch(/\(none\)\s+—\s+—/);
  });

  it('names the pending read, the slow reads and the failed read', () => {
    const text = formatReport({ summary, reads, since: '2h' });
    expect(text).toContain('still pending at the cap');
    expect(text).toContain('home-reads');
    expect(text).toContain('failed reads');
    expect(text).toContain('companies:auth');
  });

  it('says so plainly when nothing happened in the window', () => {
    const text = formatReport({ summary: [], reads: { slow: [], pending: [], failed: [] }, since: '15m' });
    expect(text).toContain('no opens in the window');
  });
});

describe('toObjects', () => {
  it('zips PostHog columns to rows', () => {
    expect(toObjects({ columns: ['a', 'b'], results: [[1, 2]] })).toEqual([{ a: 1, b: 2 }]);
    expect(toObjects({})).toEqual([]);
  });
});
