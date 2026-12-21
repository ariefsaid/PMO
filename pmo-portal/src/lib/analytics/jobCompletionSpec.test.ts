import { describe, expect, it } from 'vitest';
import { SPEC } from '../../../../scripts/posthog/dashboardSpec.mjs';

type Tile = { name: string; query: { source: { kind: string; query?: string; series?: { event: string }[]; breakdownFilter?: { breakdown: string } } } };
type Dashboard = { dashboard: string; description: string; insights: Tile[] };
const dashboards = SPEC as Dashboard[];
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
    expect(sql).toContain('100.0 * estimated_in_window_dones / nullIf(starts, 0)');
    expect(sql).toContain('starts > 0');
    expect(sql).toContain('estimated_in_window_dones <= starts');
    expect(sql).toContain('timed_dones = dones');
    expect(sql).toContain('estimated_completion_percent');
    expect(sql).not.toContain('job_run');
  });

  it('rejects missing, empty, non-numeric, negative and non-finite durations instead of coercing them to zero', () => {
    const sql = jobs?.insights.find((tile) => tile.query.source.kind === 'HogQLQuery')?.query.source.query;
    const durationText = "toString(coalesce(properties.duration_ms, ''))";
    const duration = `toFloatOrZero(${durationText})`;
    expect(sql).toContain(`${durationText} != ''`);
    expect(sql).toContain(`toString(${duration}) = ${durationText}`);
    expect(sql).toContain(`${duration} * 0 = 0`);
    expect(sql).toContain(`${duration} >= 0`);
    expect(sql).not.toContain("coalesce(properties.duration_ms, '-1')");
    expect(sql).not.toContain('properties.duration_ms IS NOT NULL');
    const median = sql?.split('\n').find(line => line.includes('AS median_ms'));
    expect(median).toContain(`${durationText} != ''`);
    expect(median).toContain(`${duration} * 0 = 0`);
  });

  it('excludes events without a non-empty job id and describes the rate without claiming exact pairing', () => {
    const sql = jobs?.insights.find((tile) => tile.query.source.kind === 'HogQLQuery')?.query.source.query;
    expect(sql).toContain("coalesce(properties.job_id, '') != ''");
    expect(sql).not.toContain('properties.job_id IS NOT NULL');
    expect(jobs?.description).toContain('estimate');
    expect(jobs?.description).toContain('no attempt identifier');
    expect(jobs?.description).toContain('does not pair');
  });

  it('states how a start without a done and a done without a start count in the rate', () => {
    expect(jobs?.description).toContain('A start with no done event counts as not done');
    expect(jobs?.description).toContain('still open, abandoned or overwritten');
    expect(jobs?.description).toContain('its done event may not have arrived');
    expect(jobs?.description).toContain('A done whose start was not delivered counts as a completion');
  });
});
