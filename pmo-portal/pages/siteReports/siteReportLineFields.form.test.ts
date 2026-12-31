import { describe, expect, it } from 'vitest';
import type { DsrReportDetail } from '@/src/lib/db/dailySiteReports';
import type { LineColumn } from '@/src/lib/db/dsrLineColumns';
import { attachLineIds, sameSiteReportContent, siteReportDiff, siteReportDraftInput, siteReportFormFromDetail, validateSiteReportForm } from './siteReportForm';

/** #3952 (REQ-10, REQ-11): the standard line fields and the organisation's column values in the form, the save and the offline copy. */
const detail = (progress: DsrReportDetail['progress']): DsrReportDetail => ({
  report: {
    id: 'r1', org_id: 'o1', project_id: 'p1', work_order_id: 'w1', work_date: '2026-03-10', status: 'draft', version: 1, updated_at: '2026-03-10T10:00:00Z',
    supersedes_id: null, superseded_at: null, correction_reason: null, author_id: 'u1', submitted_at: null, validated_by: null,
    validated_at: null, returned_reason: null, variant_id: null, start_time: null, end_time: null, total_minutes: null,
    weather_id: null, weather_note: null, note: null, crew_id: null, person_id: null, area_id: null,
  },
  workOrder: { label: 'WO-1', currency: 'IDR', orderValue: 1000 },
  progress, idle: [], consumables: [], photos: [], events: [],
});
const line = (over: Partial<DsrReportDetail['progress'][number]> = {}): DsrReportDetail['progress'][number] =>
  ({ id: 'a', position: 1, work_order_line_id: 'l1', sub_stage: null, quantity: 36, unit: 'm', ...over });
const base = { workOrderId: 'w1', workDate: '2026-03-10' };
const col = (id: string, kind: LineColumn['kind'], extra: Partial<LineColumn> = {}): LineColumn =>
  ({ id, label: `Column ${id}`, kind, options: kind === 'choice' ? ['Butt', 'Socket'] : null, sort_order: 0, archived_at: null, ...extra });

describe('line fields in the form', () => {
  it('REQ-10 REQ-11 a line read from the server carries its sub area, scope, remark and column values as text', () => {
    const f = siteReportFormFromDetail(detail([line({ sub_area: 'Bengkel B', scope_of_work: 'Pemasangan', remark: 'Hujan', extra: { c1: 6, c2: 'Butt', c3: null } })]));
    expect(f.progress[0]).toMatchObject({ subArea: 'Bengkel B', scopeOfWork: 'Pemasangan', remark: 'Hujan', extra: { c1: '6', c2: 'Butt' } });
    expect(f.progress[0].extra).not.toHaveProperty('c3');
  });
  it('Empty values: a line with none reads back with no new key, so it has the signature it had before the release', () => {
    const f = siteReportFormFromDetail(detail([line({ sub_area: null, scope_of_work: '', remark: null, extra: {} })]));
    expect(Object.keys(f.progress[0]).sort()).toEqual(['id', 'quantity', 'subStage', 'workOrderLineId']);
  });
  it('the save sends each field, an empty one as null, so a value can be cleared', () => {
    const f = siteReportFormFromDetail(detail([line({ sub_area: 'Bengkel B', extra: { c1: 6 } })]));
    f.progress[0] = { ...f.progress[0], subArea: '  ', remark: ' Hujan ', extra: { c1: '', c2: ' Butt ' } };
    expect(siteReportDraftInput(f, base).progress[0]).toMatchObject({ subArea: null, remark: 'Hujan', extra: { c1: null, c2: 'Butt' } });
  });
  it('a line that never carried a field leaves its key out, so the stored value stays', () => {
    const f = siteReportFormFromDetail(detail([line()]));
    const sent = siteReportDraftInput(f, base).progress[0];
    for (const k of ['subArea', 'scopeOfWork', 'remark', 'extra']) expect(sent).not.toHaveProperty(k);
  });
  it('a line stored on the device before the release has no field and sends none', () => {
    const stored = { ...siteReportFormFromDetail(detail([line()])), progress: [{ workOrderLineId: 'l1', subStage: '', quantity: '5' }] };
    expect(siteReportDraftInput(stored, base).progress[0]).not.toHaveProperty('extra');
  });
  it('Offline draft: the values survive a round trip through the device copy and the ids are attached', () => {
    const server = siteReportFormFromDetail(detail([line({ sub_area: 'Bengkel B', extra: { c1: 6 } })]));
    const typed = { ...server, progress: [{ ...server.progress[0], id: undefined, extra: { c1: '8' }, subArea: 'Bengkel C' }] };
    const restored = JSON.parse(JSON.stringify(typed)) as typeof typed;
    const attached = attachLineIds(restored, server);
    expect(attached.progress[0]).toMatchObject({ id: 'a', subArea: 'Bengkel C', extra: { c1: '8' } });
    expect(siteReportDraftInput(attached, base).progress[0]).toMatchObject({ id: 'a', subArea: 'Bengkel C', extra: { c1: '8' } });
  });
  it('the new fields count in the comparison of two copies, and 6.0 equals the stored 6', () => {
    const a = siteReportFormFromDetail(detail([line({ extra: { c1: 6 } })]));
    const b = { ...a, progress: [{ ...a.progress[0], extra: { c1: '6.0' } }] };
    expect(sameSiteReportContent(a, b)).toBe(true);
    const c = { ...a, progress: [{ ...a.progress[0], subArea: 'X' }] };
    expect(sameSiteReportContent(a, c)).toBe(false);
    expect(siteReportDiff(a, c)).toEqual(['progress']);
  });
  it('an empty value and a missing one compare as the same', () => {
    const a = siteReportFormFromDetail(detail([line()]));
    const b = { ...a, progress: [{ ...a.progress[0], subArea: '', extra: { c1: ' ' } }] };
    expect(sameSiteReportContent(a, b)).toBe(true);
  });
});

describe('line fields in the check before a save', () => {
  const f = (over: object) => ({ ...siteReportFormFromDetail(detail([line()])), progress: [{ ...siteReportFormFromDetail(detail([line()])).progress[0], ...over }] });
  it('REQ-11 a text in a number column is named by its column id', () => {
    expect(validateSiteReportForm(f({ extra: { c1: 'abc' } }), [col('c1', 'number')])).toEqual({ 'progress.0.extra.c1': 'number' });
  });
  it('a number with a decimal point or a minus sign is accepted, an exponent is not', () => {
    expect(validateSiteReportForm(f({ extra: { c1: '-6.25' } }), [col('c1', 'number')])).toEqual({});
    expect(validateSiteReportForm(f({ extra: { c1: '1e5' } }), [col('c1', 'number')])).toEqual({ 'progress.0.extra.c1': 'number' });
  });
  it('Limits: a text of 201 characters is refused and 200 passes', () => {
    expect(validateSiteReportForm(f({ extra: { c1: 'x'.repeat(201) } }), [col('c1', 'text')])).toEqual({ 'progress.0.extra.c1': 'long200' });
    expect(validateSiteReportForm(f({ extra: { c1: 'x'.repeat(200) } }), [col('c1', 'text')])).toEqual({});
  });
  it('Limits: the standard fields have their own limits', () => {
    expect(validateSiteReportForm(f({ subArea: 'x'.repeat(201), scopeOfWork: 'x'.repeat(201), remark: 'x'.repeat(501) }))).toEqual({
      'progress.0.subArea': 'long200', 'progress.0.scopeOfWork': 'long200', 'progress.0.remark': 'long',
    });
  });
  it('Empty values: no value is required, and an archived column is not checked', () => {
    expect(validateSiteReportForm(f({ extra: { c1: '', c2: 'bad' } }), [col('c1', 'number'), col('c2', 'number', { archived_at: '2026-03-01T00:00:00Z' })])).toEqual({});
  });
});

describe('M2 a decimal comma', () => {
  const f = () => { const x = siteReportFormFromDetail(detail([line()])); x.progress[0] = { ...x.progress[0], extra: { c1: '6,5' } }; return x; };
  it('is a valid number and is sent with a dot, as a number', () => {
    const cols = [col('c1', 'number')];
    expect(JSON.stringify(validateSiteReportForm(f(), cols))).not.toContain('c1');
    expect(siteReportDraftInput(f(), base, cols).progress[0]).toMatchObject({ extra: { c1: 6.5 } });
  });
  it('a negative number and a dot are accepted too, and text stays text', () => {
    const x = f(); x.progress[0] = { ...x.progress[0], extra: { c1: '-6.5', c2: ' Butt ' } };
    expect(siteReportDraftInput(x, base, [col('c1', 'number'), col('c2', 'choice')]).progress[0]).toMatchObject({ extra: { c1: -6.5, c2: 'Butt' } });
  });
});
