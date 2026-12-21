import { assertEquals, assert } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import { buildPayload } from './catalog/actRunner.ts';
import { validateArgs } from './catalog/validateArgs.ts';
import type { CatalogAction } from './catalog/types.ts';

const entry = (name: string) => CATALOG.actions.find((a) => a.name === name) as CatalogAction;
const P = '11111111-1111-4111-8111-111111111111';
const U = '22222222-2222-4222-8222-222222222222';

// AC-ACG-030: fixture args -> the payload the DAL wrapper sends today.
const golden: [string, Record<string, unknown>, Record<string, unknown>][] = [
  ['create_task', { project: P, name: 'Pour slab', endDate: '2026-12-01' }, { project_id: P, name: 'Pour slab', end_date: '2026-12-01' }],
  ['submit_timesheet', { timesheet: U }, { p_timesheet_id: U, p_to: 'Submitted' }],
  ['submit_leave_request', { person: P, leaveType: U, start: '2026-12-01', end: '2026-12-02', reason: 'rest' }, { p_person_id: P, p_type_id: U, p_start: '2026-12-01', p_end: '2026-12-02', p_reason: 'rest' }],
  ['report_absence', { reason: 'sick', note: 'flu' }, { p_reason: 'sick', p_note: 'flu' }],
  ['save_timesheet_week', { weekStart: '2026-11-23', entries: [{ project_id: P, entry_date: '2026-11-23', hours: 8 }] }, { p_timesheet_id: null, p_week_start_date: '2026-11-23', p_upserts: [{ project_id: P, entry_date: '2026-11-23', hours: 8 }] }],
  ['create_meeting', { title: 'Kickoff', project: P }, { title: 'Kickoff', project_id: P }],
  ['create_phase', { project: P, name: 'Design', sortOrder: 0, weight: 1 }, { project_id: P, name: 'Design', sort_order: 0, weight: 1 }],
];
for (const [name, args, expected] of golden) {
  Deno.test(`AC-ACG-030 ${name} builds the DAL payload`, () => {
    const a = entry(name);
    const v = validateArgs(a.args, args);
    assert(v.ok, JSON.stringify(v));
    assertEquals(buildPayload(a, args, 'rid'), expected);
  });
}

Deno.test('AC-ACG-030 save_timesheet_week carries an explicit work order on a new cell', () => {
  const a = entry('save_timesheet_week');
  const input = { weekStart: '2026-11-23', entries: [{ project_id: P, entry_date: '2026-11-23', hours: 8, work_order_id: U }] };
  assert(validateArgs(a.args, input).ok);
  assertEquals(buildPayload(a, input, 'rid'), {
    p_timesheet_id: null, p_week_start_date: '2026-11-23',
    p_upserts: [{ project_id: P, entry_date: '2026-11-23', hours: 8, work_order_id: U }],
  });
});

Deno.test('AC-ACG-030 submit_timesheet: the model cannot choose the target state', () => {
  assertEquals(validateArgs(entry('submit_timesheet').args, { timesheet: U, p_to: 'Approved' }).ok, false);
  assertEquals(buildPayload(entry('submit_timesheet'), { timesheet: U }, 'rid').p_to, 'Submitted');
});

Deno.test('AC-ACG-030 purchase request draft: header and lines are JSON payload groups, id is the approval id', () => {
  const a = entry('create_purchase_request_draft') as CatalogAction & { payload: { param: string; from: string[] }[] };
  assertEquals(a.clientRequestParam, 'p_id');
  assertEquals(a.payload, [{ param: 'p_header', from: ['title', 'project', 'vendor', 'budgetCategory'] }, { param: 'p_items', from: ['items'] }]);
  assertEquals(a.fixed, {});
  const item = { id: U, name: 'Cement', quantity: 10, rate: 0 };
  assert(validateArgs(a.args, { title: 'Cement', items: [item] }).ok);
  assertEquals(validateArgs(a.args, { title: 'Cement', items: [{ ...item, stock: 1 }] }).ok, false);
  assertEquals(
    buildPayload(a, { title: 'Cement', project: P, items: [item] }, U),
    { p_id: U, p_header: { title: 'Cement', project_id: P }, p_items: [item] },
  );
});

Deno.test('AC-ACG-028 entries stay drafts and submits: no transition target other than Submitted', () => {
  for (const name of ['submit_timesheet']) assertEquals(entry(name).fixed, { p_to: 'Submitted' });
  for (const name of ['create_task', 'save_timesheet_week', 'submit_leave_request', 'report_absence', 'create_meeting', 'create_phase', 'create_purchase_request_draft']) {
    assertEquals(Object.keys(entry(name).fixed).filter((k) => k === 'p_to'), []);
  }
});
