import { describe, expect, it } from 'vitest';
import { SPEC } from '../../../../scripts/posthog/dashboardSpec.mjs';

type Tile = { name: string; query: { source: { kind: string; query?: string; series?: { event: string }[]; breakdownFilter?: { breakdown: string } } } };
const dashboards = SPEC as { dashboard: string; insights: Tile[] }[];
const jobs = dashboards.find((dashboard) => dashboard.dashboard === '[PMO] User job completion');

describe('user job completion dashboard', () => {
  it('registers distinct provision keys and counts both user events by job', () => {
    expect(jobs).toBeDefined();
    const allNames = dashboards.flatMap((d) => d.insights.map((tile) => tile.name));
    for (const tile of jobs!.insights) {
      expect(tile.name).toMatch(/^\[PMO\] /);
      expect(allNames.filter((name) => name === tile.name)).toHaveLength(1);
    }
    const counts = jobs!.insights.find((tile) => tile.query.source.kind === 'TrendsQuery')!.query.source;
    expect(counts.series?.map(({ event }) => event)).toEqual(['user_job_started', 'user_job_done']);
    expect(counts.breakdownFilter?.breakdown).toBe('job_id');
  });

  it('counts all completions and measures duration independently of the start window', () => {
    const sql = jobs?.insights.find((tile) => tile.query.source.kind === 'HogQLQuery')?.query.source.query;
    expect(sql).toContain('GROUP BY properties.job_id');
    expect(sql).toContain("countIf(event = 'user_job_started') AS starts");
    expect(sql).toContain("countIf(event = 'user_job_done') AS dones");
    expect(sql).not.toContain('HAVING starts');
    expect(sql).toContain('if(timed_dones > 0, quantileIf(0.5)');
    const median = sql?.split('\n').find(line => line.includes('AS median_ms'));
    expect(median).toContain("event = 'user_job_done'");
    expect(median).not.toContain('dateDiff');
  });

  it('uses only estimated in-window starts for the rate and leaves inconsistent samples blank', () => {
    const sql = jobs?.insights.find((tile) => tile.query.source.kind === 'HogQLQuery')?.query.source.query;
    expect(sql).toContain('properties.duration_ms');
    expect(sql).toContain('dateDiff');
    expect(sql).toContain('INTERVAL 30 DAY');
    expect(sql).toContain('100.0 * cohort_dones / nullIf(starts, 0)');
    expect(sql).toContain('cohort_dones <= starts');
    expect(sql).toContain('estimated_completion_percent');
    expect(sql).not.toContain('job_run');
  });
});
