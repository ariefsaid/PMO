import type { SupabaseClient } from '@supabase/supabase-js';
import { ORG_ID, need, ok, runId, serviceClient } from './jobFixtures';
import { orgToday } from './jobJourney';
import { roleJobUser } from './roleJobUser';

type SafetyCrew = {
  svc: SupabaseClient;
  run: string;
  today: string;
  workOrderId: string;
  /** The two people rostered on the work order and present today. */
  workers: string[];
  /** The pre-work questions this run added to the organisation's list, as the day shows them. */
  questions: string[];
  safetyOfficer: Awaited<ReturnType<typeof roleJobUser>>;
};

/**
 * A safety officer and an issued work order with two rostered workers present today, for one daily safety journey.
 * Switches the organisation's safety records on for the run, so only a `serial` spec may use it. The switch goes back to
 * its prior value and every row the run made is deleted afterwards, whether or not the journey or this set-up failed.
 */
export async function withSafetyCrew(
  who: string,
  prefix: string,
  journey: (crew: SafetyCrew) => Promise<void>,
  opts: { questions?: string[] } = {},
): Promise<void> {
  const svc = serviceClient(who);
  const run = runId(prefix);
  const safetyOfficer = await roleJobUser(svc, 'safety_officer', runId(`${prefix}-so`));
  const today = orgToday();
  const workers = [`${run} Worker A`, `${run} Worker B`];
  const questions = (opts.questions ?? []).map((question) => `${run} ${question}`);
  let switchBefore = false;
  let switchTouched = false;
  let projectId = '';
  let workOrderId = '';
  let crewId = '';
  let personIds: string[] = [];
  let questionIds: string[] = [];
  try {
    const org = need('org switch read', await svc.from('organizations').select('safety_records_enabled').eq('id', ORG_ID).single());
    switchBefore = Boolean(org.safety_records_enabled);
    ok('org switch on', await svc.from('organizations').update({ safety_records_enabled: true }).eq('id', ORG_ID));
    switchTouched = true;

    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
    workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} pipe run`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single()).id;
    crewId = need('crew', await svc.from('crews').insert({ org_id: ORG_ID, code: `${prefix.toUpperCase()}-${run.slice(-8)}`, name: `${run} crew` }).select('id').single()).id;
    const people = need('people', await svc.from('people').insert([
      { org_id: ORG_ID, code: `${run}-A`, name: workers[0] },
      { org_id: ORG_ID, code: `${run}-B`, name: workers[1] },
    ]).select('id'));
    personIds = (people as { id: string }[]).map((p) => p.id);
    ok('members', await svc.from('crew_members').insert(personIds.map((worker_id) => ({ org_id: ORG_ID, crew_id: crewId, worker_id, valid_from: '2020-01-01' }))));
    ok('roster', await svc.from('work_order_crews').insert({ org_id: ORG_ID, work_order_id: workOrderId, crew_id: crewId, valid_from: '2020-01-01' }));
    ok('attendance', await svc.from('attendance_days').insert(personIds.map((worker_id) => ({
      org_id: ORG_ID, worker_id, work_order_id: workOrderId, project_id: projectId, work_date: today, status: 'present', hours: 8, source: 'manual_correction',
    }))));
    if (questions.length) {
      // Added before the day starts: the organisation's active questions are copied onto each new day.
      const items = need('checklist questions', await svc.from('safety_list_items').insert(
        questions.map((label, i) => ({ org_id: ORG_ID, kind: 'checklist_item', label, position: i + 1 })),
      ).select('id'));
      questionIds = (items as { id: string }[]).map((item) => item.id);
    }

    await journey({ svc, run, today, workOrderId, workers, questions, safetyOfficer });
  } finally {
    if (workOrderId) {
      ok('safety days cleanup', await svc.from('safety_days').delete().eq('work_order_id', workOrderId));
      ok('attendance cleanup', await svc.from('attendance_days').delete().eq('work_order_id', workOrderId));
      ok('roster cleanup', await svc.from('work_order_crews').delete().eq('work_order_id', workOrderId));
    }
    if (questionIds.length) ok('checklist questions cleanup', await svc.from('safety_list_items').delete().in('id', questionIds));
    if (crewId) {
      ok('members cleanup', await svc.from('crew_members').delete().eq('crew_id', crewId));
      ok('crew cleanup', await svc.from('crews').delete().eq('id', crewId));
    }
    if (personIds.length) ok('people cleanup', await svc.from('people').delete().in('id', personIds));
    if (workOrderId) ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    if (switchTouched) ok('org switch restore', await svc.from('organizations').update({ safety_records_enabled: switchBefore }).eq('id', ORG_ID));
    await safetyOfficer.cleanup();
  }
}
