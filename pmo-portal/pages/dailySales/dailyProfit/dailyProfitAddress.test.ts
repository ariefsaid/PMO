import { describe, expect, it } from 'vitest';
import { SAMPLE_PROFIT_PAGE, SAMPLE_PROFIT_PROJECTS } from '@/src/lib/dailyProfit/sampleAnswers';
import { daysOfView, projectsOfView, readAddress } from './dailyProfitAddress';

const read = (query: string) => readAddress(new URLSearchParams(query), '2026-10-15');

describe('daily profit address', () => {
  it('opens on the current month, all projects and no panel', () => {
    expect(read('')).toEqual({ from: '2026-10-01', to: '2026-10-31', projectId: '', view: '', day: '', leftOut: false });
  });
  it('reads the period, the project, the view, the opened day and the panel', () => {
    expect(read('from=2026-09-03&to=2026-09-20&project=p-a&view=loss&day=2026-09-14&panel=leftOut'))
      .toEqual({ from: '2026-09-03', to: '2026-09-20', projectId: 'p-a', view: 'loss', day: '2026-09-14', leftOut: true });
  });
  it('drops a period that ends before it starts, a view of the other list and a day without a project', () => {
    expect(read('from=2026-10-20&to=2026-10-01&view=loss&day=2026-10-14')).toMatchObject({ from: '2026-10-01', to: '2026-10-31', view: '', day: '' });
    expect(read('project=p-a&view=negative&day=soon')).toMatchObject({ view: '', day: '' });
  });
  it('keeps the days and the projects of a view', () => {
    expect(daysOfView(SAMPLE_PROFIT_PAGE.days, 'loss').map((d) => d.date)).toEqual(['2026-10-14']);
    expect(daysOfView(SAMPLE_PROFIT_PAGE.days, 'not_complete').map((d) => d.date)).toEqual(['2026-10-30', '2026-10-31']);
    expect(daysOfView(SAMPLE_PROFIT_PAGE.days, '')).toHaveLength(31);
    expect(projectsOfView(SAMPLE_PROFIT_PROJECTS.rows, 'negative').map((p) => p.projectId)).toEqual(['p-b']);
  });
});
