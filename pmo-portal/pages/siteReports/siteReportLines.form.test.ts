import { describe, expect, it } from 'vitest';
import type { DsrLineChange, DsrReportDetail } from '@/src/lib/db/dailySiteReports';
import { attachLineIds, sameSiteReportContent, siteReportDraftInput, siteReportFormFromDetail, validateSiteReportForm, EMPTY_SITE_REPORT_FORM, type SiteReportForm } from './siteReportForm';
import { lineLabel } from './lineLabel';

/** Second story of the daily sales epic, part (a): lines with ids, activity lines, removed lines and the old offline draft rule. */
const base: DsrReportDetail = {
  report: {
    id: 'r1', org_id: 'o1', project_id: 'p1', work_order_id: 'w1', work_date: '2026-03-10', status: 'returned', version: 1, updated_at: '2026-03-10T10:00:00Z',
    supersedes_id: null, superseded_at: null, correction_reason: null, author_id: 'u1', submitted_at: null, validated_by: null,
    validated_at: null, returned_reason: null, variant_id: null, start_time: null, end_time: null, total_minutes: null,
    weather_id: null, weather_note: null, note: null, crew_id: null, person_id: null, area_id: null,
  },
  workOrder: { label: 'WO-1', currency: 'IDR', orderValue: 1000 },
  progress: [
    { id: 'a', position: 1, work_order_line_id: 'l1', sub_stage: null, quantity: 34, unit: 'm', description: null, reported_quantity: 36, reported_unit: 'm', reported_at: '2026-03-10T08:00:00Z', origin: 'author', removed: false },
    { id: 'b', position: 2, work_order_line_id: null, sub_stage: null, quantity: null, unit: null, description: 'Help unload material', reported_quantity: null, reported_unit: null, reported_at: '2026-03-10T08:00:00Z', origin: 'author', removed: false },
    { id: 'c', position: 3, work_order_line_id: 'l2', sub_stage: null, quantity: 0, unit: 'm', description: null, reported_quantity: 8, reported_unit: 'm', reported_at: '2026-03-10T08:00:00Z', origin: 'author', removed: true },
  ],
  idle: [], consumables: [], photos: [], events: [],
};

describe('lines in the form', () => {
  it('L1 a line keeps its id, its reported quantity and its removed mark when the report is read', () => {
    const form = siteReportFormFromDetail(base);
    expect(form.progress[0]).toMatchObject({ id: 'a', workOrderLineId: 'l1', quantity: '34', reportedQuantity: '36', reportedUnit: 'm' });
    expect(form.progress[2]).toMatchObject({ id: 'c', removed: true, quantity: '0', reportedQuantity: '8' });
  });

  it('REQ-07 an activity line reads back with its description and no quantity', () => {
    const form = siteReportFormFromDetail(base);
    expect(form.progress[1]).toMatchObject({ id: 'b', workOrderLineId: '', quantity: '', description: 'Help unload material', reportedQuantity: null });
  });

  it('L1 the save sends the ids, leaves out a removed line, and sends an activity line with its words and no quantity', () => {
    const input = siteReportDraftInput(siteReportFormFromDetail(base), { id: 'r1', workOrderId: 'w1', workDate: '2026-03-10' });
    expect(input.progress).toEqual([
      { id: 'a', workOrderLineId: 'l1', subStage: null, quantity: '34', description: null },
      { id: 'b', subStage: null, description: 'Help unload material' },
    ]);
  });

  it('L1 no reported key, origin or removed mark is ever sent', () => {
    const sent = JSON.stringify(siteReportDraftInput(siteReportFormFromDetail(base), { id: 'r1', workOrderId: 'w1', workDate: '2026-03-10' }));
    expect(sent).not.toMatch(/reported|origin|removed/i);
  });

  it('L1 a restored line goes back into the save with its new quantity', () => {
    const form = siteReportFormFromDetail(base);
    const restored: SiteReportForm = { ...form, progress: form.progress.map((l) => (l.id === 'c' ? { ...l, removed: false, quantity: '96' } : l)) };
    expect(siteReportDraftInput(restored, { id: 'r1', workOrderId: 'w1', workDate: '2026-03-10' }).progress?.at(-1)).toEqual({ id: 'c', workOrderLineId: 'l2', subStage: null, quantity: '96', description: null });
  });

  it('an empty description is sent as null so that it can be cleared', () => {
    const form = siteReportFormFromDetail(base);
    const cleared: SiteReportForm = { ...form, progress: form.progress.map((l) => (l.id === 'b' ? { ...l, description: '  ' } : l)) };
    expect(siteReportDraftInput(cleared, { id: 'r1', workOrderId: 'w1', workDate: '2026-03-10' }).progress?.[1]).toEqual({ id: 'b', subStage: null, description: null });
  });

  it('L1 removing and restoring is a content change, so a save that landed is recognised', () => {
    const form = siteReportFormFromDetail(base);
    expect(sameSiteReportContent(form, { ...form, progress: form.progress.map((l) => (l.id === 'a' ? { ...l, removed: true, quantity: '0' } : l)) })).toBe(false);
    expect(sameSiteReportContent(form, siteReportFormFromDetail(base))).toBe(true);
  });
});

describe('checks before the save', () => {
  const form = (progress: SiteReportForm['progress']): SiteReportForm => ({ ...EMPTY_SITE_REPORT_FORM, progress });
  it('REQ-07 a line with no item needs its description, and may have no quantity', () => {
    expect(validateSiteReportForm(form([{ workOrderLineId: '', subStage: '', quantity: '', description: '' }]))['progress.0.description']).toBe('required');
    expect(validateSiteReportForm(form([{ workOrderLineId: '', subStage: '', quantity: '', description: 'Help unload' }]))).toEqual({});
  });
  it('REQ-08 a quantity without a contract item is named while the check step is off', () => {
    expect(validateSiteReportForm(form([{ workOrderLineId: '', subStage: '', quantity: '12', description: 'Pasang klem' }]))['progress.0.item']).toBe('required');
  });
  it('a line with an item still needs a positive quantity', () => {
    expect(validateSiteReportForm(form([{ workOrderLineId: 'l1', subStage: '', quantity: '' }]))['progress.0.quantity']).toBe('positive');
    expect(validateSiteReportForm(form([{ workOrderLineId: 'l1', subStage: '', quantity: '0' }]))['progress.0.quantity']).toBe('positive');
  });
  it('a removed line is not checked, and a description over 500 characters is refused', () => {
    expect(validateSiteReportForm(form([{ id: 'c', workOrderLineId: 'l2', subStage: '', quantity: '0', removed: true, reportedQuantity: '8' }]))).toEqual({});
    expect(validateSiteReportForm(form([{ workOrderLineId: '', subStage: '', quantity: '', description: 'x'.repeat(501) }]))['progress.0.description']).toBe('long');
  });
});

describe('a draft stored before line ids existed', () => {
  const server = siteReportFormFromDetail({ ...base, progress: base.progress.filter((l) => l.id !== 'c') });
  const strip = (f: SiteReportForm, keep: number[]): SiteReportForm => ({ ...f, progress: keep.map((k) => { const { id: _id, ...rest } = f.progress[k]; return rest; }) });
  const ids = (f: SiteReportForm) => f.progress.map((l) => l.id);

  it('L1 each stored line takes the id of the line with the same item and stage', () => {
    expect(ids(attachLineIds(strip(server, [0, 1]), server))).toEqual(['a', 'b']);
  });
  it('L1 a line removed on the device: the others keep their own ids, none takes the id of the removed line', () => {
    const three = siteReportFormFromDetail({ ...base, progress: [base.progress[0], { ...base.progress[2], quantity: 5, removed: false }, base.progress[1]].map((l, i) => ({ ...l, position: i + 1 })) });
    const out = attachLineIds(strip(three, [0, 2]), three);
    expect(ids(out)).toEqual([three.progress[0].id, three.progress[2].id]);
    expect(out.progress[1].description).toBe('Help unload material');
  });
  it('L1 lines reordered on the device still take their own ids', () => {
    expect(ids(attachLineIds(strip(server, [1, 0]), server))).toEqual(['b', 'a']);
  });
  it('L1 an activity line without an item matches on its description', () => {
    const edited = strip(server, [1]);
    expect(ids(attachLineIds({ ...edited, progress: [{ ...edited.progress[0], description: 'Something else' }] }, server))).toEqual([undefined]);
  });
  it('L1 two lines with the same item and stage take ids in order when both sides hold two, and none when the counts differ', () => {
    const twins = { ...server, progress: [{ id: 'a', workOrderLineId: 'l1', subStage: 'S', quantity: '1' }, { id: 'a2', workOrderLineId: 'l1', subStage: 'S', quantity: '2' }] };
    expect(ids(attachLineIds(strip(twins, [0, 1]), twins))).toEqual(['a', 'a2']);
    expect(ids(attachLineIds(strip(twins, [1]), twins))).toEqual([undefined]);
    expect(ids(attachLineIds({ ...strip(twins, [0, 1]), progress: [...strip(twins, [0, 1]).progress, { workOrderLineId: 'l1', subStage: 'S', quantity: '3' }] }, twins))).toEqual([undefined, undefined, undefined]);
  });
  it('L1 nothing matches: no line gets an id, so the save is refused by the database and the draft stays on the device', () => {
    const stranger = { ...server, progress: [{ workOrderLineId: 'l9', subStage: '', quantity: '3' }] };
    const out = attachLineIds(stranger, server);
    expect(ids(out)).toEqual([undefined]);
    expect(out).toEqual(stranger);
  });
  it('L1 a line added on the device after the last save has no id and stays a new line', () => {
    const old = strip(server, [0, 1]);
    expect(ids(attachLineIds({ ...old, progress: [...old.progress, { workOrderLineId: 'l9', subStage: '', quantity: '3' }] }, server))).toEqual(['a', 'b', undefined]);
  });
  it('L1 the removed lines of the server do not take part, and an id already present is kept', () => {
    const withRemoved = siteReportFormFromDetail(base);
    const old = strip(server, [0, 1]);
    expect(ids(attachLineIds(old, withRemoved))).toEqual(['a', 'b']);
    const partly = { ...old, progress: [{ ...old.progress[0], id: 'a' }, old.progress[1]] };
    expect(ids(attachLineIds(partly, server))).toEqual(['a', 'b']);
  });
  it('L1 a stored draft that already has ids is returned as it is', () => {
    expect(attachLineIds(server, server)).toBe(server);
  });
  it('L1 the draft then saves with the ids, so the save is not refused for missing ids', () => {
    const input = siteReportDraftInput(attachLineIds(strip(server, [0, 1]), server), { id: 'r1', workOrderId: 'w1', workDate: '2026-03-10' });
    expect(input.progress?.every((l) => typeof l.id === 'string')).toBe(true);
  });
});

describe('the label of a changed line', () => {
  const line = { id: 'a', workOrderLineId: 'l1', subStage: '', quantity: '34' };
  const change = (over: Partial<DsrLineChange>): DsrLineChange => ({ id: 'x', line_id: 'a', field: 'quantity', party: 'author', round: 1, old_value: 36, new_value: 34, changed_by: 'u', changed_at: '2026-03-10T09:00:00Z', ...over });
  it('REQ-17 the latest change decides who changed it last', () => {
    expect(lineLabel([change({ party: 'checker' }), change({ id: 'y', changed_at: '2026-03-10T10:00:00Z' })], line, true).key).toBe('changedByAuthor');
    expect(lineLabel([change({ party: 'author' }), change({ id: 'y', party: 'checker', changed_at: '2026-03-10T10:00:00Z' })], line, true).key).toBe('changedByChecker');
  });
  it('REQ-17 the kinds: item chosen, added, removed by the checker, removed by you or by the author', () => {
    expect(lineLabel([change({ party: 'checker', field: 'item' })], line, true).key).toBe('itemChosenByChecker');
    expect(lineLabel([change({ party: 'checker', field: 'added' })], line, true).key).toBe('addedByChecker');
    expect(lineLabel([change({ party: 'checker', field: 'removed' })], line, true)).toMatchObject({ key: 'removedByChecker', party: 'checker' });
    expect(lineLabel([change({ field: 'removed' })], line, true).key).toBe('removedByYou');
    expect(lineLabel([change({ field: 'removed' })], line, false).key).toBe('removedByAuthor');
  });
  it('a line nobody changed has no label, and the history of another line is not used', () => {
    expect(lineLabel([], line, true).key).toBeNull();
    expect(lineLabel([change({ line_id: 'other' })], line, true).key).toBeNull();
  });
});

describe('the check step lets a line carry a quantity without a contract item (REQ-08)', () => {
  const free = (over: Partial<import('./siteReportForm').FormLine>) => ({ ...EMPTY_SITE_REPORT_FORM, progress: [{ workOrderLineId: '', subStage: '', quantity: '4', description: 'Help unload', ...over }] });
  it('refuses the quantity while the step is off, and names the line', () => {
    expect(validateSiteReportForm(free({}))).toEqual({ 'progress.0.item': 'required' });
  });
  it('accepts a quantity with a unit while the step is on, and asks for the unit and a positive quantity', () => {
    expect(validateSiteReportForm(free({ unit: 'titik' }), [], { quantityWithoutItem: true })).toEqual({});
    expect(validateSiteReportForm(free({}), [], { quantityWithoutItem: true })).toEqual({ 'progress.0.unit': 'required' });
    expect(validateSiteReportForm(free({ quantity: '0', unit: 'titik' }), [], { quantityWithoutItem: true })).toEqual({ 'progress.0.quantity': 'positive' });
  });
  it('sends the unit of such a line, and no unit for a line with an item', () => {
    const f = { ...EMPTY_SITE_REPORT_FORM, progress: [
      { workOrderLineId: '', subStage: '', quantity: '4', description: 'Help unload', unit: 'titik' },
      { workOrderLineId: 'w1', subStage: '', quantity: '3', unit: 'x' },
    ] };
    const out = siteReportDraftInput(f, { workOrderId: 'w', workDate: '2026-12-30' }).progress;
    expect(out[0]).toMatchObject({ quantity: '4', unit: 'titik' });
    expect(out[1]).not.toHaveProperty('unit');
  });
});
