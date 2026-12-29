import { describe, expect, it } from 'vitest';
import { projectHealth, type HealthItem, type HealthSources } from './projectHealth';

const known: HealthSources = {
  spending: { read: 'known', missing: 'spending' },
  phases: { read: 'known', missing: 'phases' },
  receivables: { read: 'known', missing: 'receivables' },
};
const budget: HealthItem = { key: 'budget', what: 'Project over on spending' };
const phases: HealthItem = { key: 'phases', what: 'Structure is late' };
const ar: HealthItem = { key: 'ar', what: 'Customer invoice overdue', size: '9 days past due' };

describe('projectHealth (#2133)', () => {
  it.each([[budget, 'over'], [phases, 'behind'], [ar, 'invoice']] as const)('names the one proven fact %#', (item, verdict) => {
    expect(projectHealth([item], known)).toEqual({ verdict, more: 0, facts: [item], missing: [] });
  });

  it('shows the worst fact and counts the others, whatever the row order', () => {
    expect(projectHealth([ar, phases, budget], known)).toEqual({ verdict: 'over', more: 2, facts: [budget, phases, ar], missing: [] });
  });

  it('is on track only when all three checks ran and found nothing', () => {
    expect(projectHealth([], known)).toEqual({ verdict: 'onTrack', more: 0, facts: [], missing: [] });
  });

  it.each(['spending', 'phases', 'receivables'] as const)('never says on track when %s is unknown, failed or not read', (source) => {
    for (const read of ['unknown', 'failed', 'unread'] as const) {
      expect(projectHealth([], { ...known, [source]: { read, missing: source } })).toEqual({ verdict: 'unknown', more: 0, facts: [], missing: [source] });
    }
  });

  it('keeps a proven fact while another check is unknown, and still names what is missing', () => {
    expect(projectHealth([phases], { ...known, spending: { read: 'failed', missing: 'spending' } }))
      .toEqual({ verdict: 'behind', more: 0, facts: [phases], missing: ['spending'] });
  });

  it('does not claim over budget from a row whose spending is not known in full', () => {
    expect(projectHealth([budget], { ...known, spending: { read: 'unknown', missing: 'spending' } }).verdict).toBe('unknown');
  });

  it('names a shared missing fact once', () => {
    expect(projectHealth([], { ...known, phases: { read: 'unread', missing: 'today' }, receivables: { read: 'unread', missing: 'today' } }).missing).toEqual(['today']);
  });

  it('waits for every check before it says anything', () => {
    expect(projectHealth([budget], { ...known, receivables: { read: 'loading', missing: 'receivables' } }).verdict).toBe('loading');
  });

  it('leaves out rows that are not about the project health', () => {
    expect(projectHealth([{ key: 'approve', what: 'Procurement waiting for your approval' }], known).verdict).toBe('onTrack');
  });
});
