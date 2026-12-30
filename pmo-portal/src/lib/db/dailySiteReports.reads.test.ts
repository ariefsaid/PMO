import { expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ from: vi.fn(), selects: [] as string[], orders: [] as unknown[] }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));
import { getReport } from './dailySiteReports';
it('reads the report, its project and its five child lists in one request', async () => {
  const project = { id: 'p', name: 'Project', project_manager_id: 'pm', pm: { full_name: 'Manager' } };
  const progress = [{ id: 'l1', position: 1 }];
  h.from.mockImplementation((table: string) => {
    const builder = {
      select: (columns: string) => { h.selects.push(columns); return builder; },
      eq: () => builder, order: (...a: unknown[]) => { h.orders.push(a); return builder; },
      maybeSingle: () => Promise.resolve({ data: { id: 'report', project_id: 'p', project, work_orders: null, progress, idle: [], consumables: null, photos: [], events: [] }, error: null }),
    };
    expect(table).toBe('daily_site_reports');
    return builder;
  });
  const result = await getReport('report');
  expect(h.from).toHaveBeenCalledTimes(1);
  expect(h.from).toHaveBeenCalledWith('daily_site_reports');
  expect(h.selects[0]).toContain('project:projects!daily_site_reports_project_id_fkey');
  for (const field of ['sub_area', 'scope_of_work', 'remark', 'extra']) expect(h.selects[0]).toContain(field);
  for (const child of ['progress:dsr_progress_lines', 'idle:dsr_idle_periods', 'consumables:dsr_consumables', 'photos:dsr_photos', 'events:dsr_events']) expect(h.selects[0]).toContain(child);
  expect(h.orders).toContainEqual(['at', { referencedTable: 'events' }]);
  expect(result?.project).toEqual(project);
  expect(result?.progress).toEqual(progress);
  expect(result?.consumables).toEqual([]);
  expect(result?.report).not.toHaveProperty('project');
  expect(result?.report).not.toHaveProperty('progress');
});
