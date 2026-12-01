/**
 * Unit coverage for the slow/failed-open read side (owner ask, 1 Dec 2026: "react promptly").
 * The SQL is the part that silently lies if it is wrong — a window parsed as days instead of
 * hours, or a broken WHERE clause, reads as "all quiet" on a bad morning.
 */
import { describe, it, expect } from 'vitest';
import {
  buildSlowRowsQuery,
  buildSummaryQuery,
  formatReport,
  parseSince,
  summarizeOpens,
  summarizeReads,
  toObjects,
} from '../../../../scripts/posthog/slowOpens.mjs';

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
  it('rolls up per release and page in the agreed hierarchy (nav group, module, page type, route)', () => {
    const sql = buildSummaryQuery('2h');
    expect(sql).toContain("event = 'route_first_data'");
    expect(sql).toContain('now() - interval 2 hour');
    expect(sql).toContain('>= 10000');
    expect(sql).toContain("properties.timed_out");
    expect(sql).toContain('properties.nav_group');
    expect(sql).toContain('properties.module');
    expect(sql).toContain('properties.page_type');
    expect(sql).toContain('group by release, nav_group, module, page_type, route');
    expect(sql).toContain('quantile(0.9)');
  });

  it('pulls only the slow rows, bounded, with the attribution fields', () => {
    const sql = buildSlowRowsQuery('30m');
    expect(sql).toContain('interval 30 minute');
    expect(sql).toContain('properties.module');
    expect(sql).toContain('properties.page_type');
    expect(sql).toContain('properties.section');
    expect(sql).toContain('properties.pending_reads');
    expect(sql).toContain('properties.slow_reads');
    expect(sql).toContain('properties.failed_reads');
    expect(sql).toContain('limit 500');
    // The slow-row filter must be parenthesised: a bare OR would drop the event/time filter.
    expect(sql).toMatch(/and \(\s*.*timed_out.* or .*>= 10000\s*\)/s);
  });

  it('never interpolates a caller string that parseSince rejected', () => {
    expect(() => buildSummaryQuery('2h; drop')).toThrow();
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
    { release: '', module: '', page_type: '', route: '/unknown', opens: 21, over_10s: 7, timeouts: 7, avg_ms: 9000, p90_ms: 15000 },
    { release: 'abc1234', nav_group: 'delivery', module: 'dashboard', page_type: 'dashboard', route: '/home', opens: 40, over_10s: 1, timeouts: 0, avg_ms: 1200, p90_ms: 3000 },
  ]);
  const reads = summarizeReads([
    { slow_reads: 'home-reads:9000:pending', pending_reads: 'home-reads:9000', failed_reads: 'companies:auth' },
  ]);

  it('prints opens, over-10 s and timeouts per release and page', () => {
    const text = formatReport({ summary, reads, since: '2h' });
    expect(text).toContain('release');
    expect(text).toContain('nav group');
    expect(text).toContain('page');
    expect(text).toContain('/unknown');
    expect(text).toContain('(none)'); // an unattributed release is itself the finding
    expect(text).toMatch(/21\s+7/);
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
