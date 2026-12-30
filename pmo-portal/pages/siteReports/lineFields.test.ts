import { describe, expect, it } from 'vitest';
import type { LineColumn } from '@/src/lib/db/dsrLineColumns';
import { dropUnstoredArchived, extraSummary, extraText, lineSummary } from './lineFields';
import type { FormLine } from './siteReportForm';

/** #3952 (REQ-10, REQ-11): the one-line summary of a progress line (picture sr-entry: "Las 60% · Bengkel B · Diameter las 6 inci"). */
const col = (id: string, label: string, kind: LineColumn['kind'], extra: Partial<LineColumn> = {}): LineColumn =>
  ({ id, label, kind, options: kind === 'choice' ? ['Butt'] : null, sort_order: 0, archived_at: null, ...extra });
const diameter = col('c1', 'Diameter las (inci)', 'number');
const joint = col('c2', 'Joint type', 'choice');
const line = (over: Partial<FormLine>): FormLine => ({ workOrderLineId: 'l1', subStage: 'Las 60%', quantity: '36', ...over });

describe('line summary', () => {
  it('a column whose label ends in a unit reads label, value, unit', () => {
    expect(extraText(diameter, '6')).toBe('Diameter las 6 inci');
  });
  it('a column without a unit reads label then value', () => {
    expect(extraText(joint, 'Butt')).toBe('Joint type Butt');
    expect(extraText(col('c3', '(only a unit)', 'text'), 'x')).toBe('(only a unit) x');
  });
  it('REQ-10 REQ-11 the row names the stage, the sub area and each column value, in that order', () => {
    expect(lineSummary(line({ subArea: 'Bengkel B', extra: { c1: '6' } }), [diameter, joint], null)).toBe('Las 60% · Bengkel B · Diameter las 6 inci');
  });
  it('the scope of work follows the sub area, before the column values', () => {
    expect(lineSummary(line({ subArea: 'Bengkel B', scopeOfWork: 'Pemasangan', extra: { c1: '6' } }), [diameter], null)).toBe('Las 60% · Bengkel B · Pemasangan · Diameter las 6 inci');
  });
  it('the section stays between the stage and the sub area', () => {
    expect(lineSummary(line({ subArea: 'Bengkel B' }), [], 'S1 · Shop')).toBe('Las 60% · S1 · Shop · Bengkel B');
  });
  it('empty values are left out, so a line with none shows nothing extra', () => {
    expect(lineSummary(line({ subStage: '', extra: { c1: ' ', c2: '' } }), [diameter, joint], null)).toBe('');
  });
  it('an archived column still shows the value its line holds', () => {
    expect(extraSummary(line({ extra: { c1: '6' } }), [{ ...diameter, archived_at: '2026-03-01T00:00:00Z' }])).toEqual(['Diameter las 6 inci']);
  });
  it('a value for a column that is not listed is not shown', () => {
    expect(extraSummary(line({ extra: { gone: '6' } }), [diameter])).toEqual([]);
  });
});

describe('M1 dropUnstoredArchived', () => {
  const arch = { id: 'c1', label: 'Weld', kind: 'number', options: null, sort_order: 1, archived_at: '2026-03-01T00:00:00Z' } as never;
  const live = { id: 'c2', label: 'Heat', kind: 'text', options: null, sort_order: 2, archived_at: null } as never;
  const form = (extra: Record<string, string>) => ({ progress: [{ id: 'a', workOrderLineId: 'l', subStage: '', quantity: '1', extra }] }) as never as import('./siteReportForm').SiteReportForm;
  it('removes only a typed value of an archived column that is not stored, and names the column', () => {
    const out = dropUnstoredArchived(form({ c1: '6', c2: 'H1' }), [{ id: 'a', extra: {} }], [arch, live]);
    expect(out.dropped.map((c) => c.label)).toEqual(['Weld']);
    expect(out.form.progress[0].extra).toEqual({ c2: 'H1' });
  });
  it('keeps a value that is already stored, and a value of a live column', () => {
    const out = dropUnstoredArchived(form({ c1: '6', c2: 'H1' }), [{ id: 'a', extra: { c1: 6 } }], [arch, live]);
    expect(out.dropped).toEqual([]);
    expect(out.form.progress[0].extra).toEqual({ c1: '6', c2: 'H1' });
  });
});
