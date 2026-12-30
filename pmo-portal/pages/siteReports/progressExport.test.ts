import { describe, expect, it } from 'vitest';
import type { LineColumn } from '@/src/lib/db/dsrLineColumns';
import { fieldExportColumns, type FieldRow } from './progressExport';

/** #3952: the file of the progress table keeps each field as its own column, with the values the screen's small line shows. */
const label = { stage: 'Sub-stage', section: 'Section', subArea: 'Sub area', scope: 'Scope of work', remark: 'Line note' };
const row = (over: Partial<FieldRow> = {}): FieldRow => ({ stage: '', section: '', subArea: '', scope: '', remark: '', extra: {}, ...over });
const col = (id: string, name: string, kind: LineColumn['kind'], extra: Partial<LineColumn> = {}): LineColumn => ({ id, label: name, kind, options: null, sort_order: 0, archived_at: null, ...extra });

describe('export columns of the report line fields', () => {
  it('each field that a line holds is its own column, with the same values as the screen', () => {
    const rows = [row({ stage: 'Welding', subArea: 'Bengkel B', scope: 'Pemasangan', remark: 'Hujan', extra: { c1: '6', c2: 'Butt' } }), row()];
    const cols = fieldExportColumns(rows, [col('c1', 'Weld diameter (inch)', 'number'), col('c2', 'Joint type', 'choice', { archived_at: '2026-03-01T00:00:00Z' }), col('c3', 'Heat', 'text')], label);
    expect(cols.map((c) => c.header)).toEqual(['Sub-stage', 'Sub area', 'Scope of work', 'Line note', 'Weld diameter (inch)', 'Joint type']);
    expect(cols.map((c) => c.exportValue?.(rows[0]))).toEqual(['Welding', 'Bengkel B', 'Pemasangan', 'Hujan', '6', 'Butt']);
    expect(cols.map((c) => c.exportValue?.(rows[1]))).toEqual(['', '', '', '', '', '']);
  });
  it('none of them is drawn on the screen', () => {
    expect(fieldExportColumns([row({ subArea: 'x' })], [], label).every((c) => c.exportOnly === true)).toBe(true);
  });
  it('a report without values has no such column', () => {
    expect(fieldExportColumns([row()], [col('c1', 'Weld', 'number')], label)).toEqual([]);
  });
});
