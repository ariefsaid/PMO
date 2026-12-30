import type { Column } from '@/src/components/templates/table/DataTable';
import type { LineColumn } from '@/src/lib/db/dsrLineColumns';

/** What a report line carries for the file of the progress table: each field is a column of its own there and never on the screen. */
export interface FieldRow { stage: string; section: string; subArea: string; scope: string; remark: string; extra: Record<string, string> }
export interface FieldLabels { stage: string; section: string; subArea: string; scope: string; remark: string }

/** A column for each standard field, and for each organisation column, that at least one line holds a value for. Never rendered: the screen shows them in the small line under the name. */
export function fieldExportColumns<R extends FieldRow>(rows: R[], columns: LineColumn[], label: FieldLabels): Column<R>[] {
  const standard: [string, string, (r: R) => string][] = [
    ['stage', label.stage, (r) => r.stage], ['section', label.section, (r) => r.section], ['subArea', label.subArea, (r) => r.subArea],
    ['scope', label.scope, (r) => r.scope], ['remark', label.remark, (r) => r.remark],
  ];
  return [
    ...standard.filter(([, , get]) => rows.some((r) => get(r) !== ''))
      .map(([key, header, get]): Column<R> => ({ key, header, exportOnly: true, cell: (r) => get(r) || '—', exportValue: (r) => get(r) })),
    ...columns.filter((c) => rows.some((r) => (r.extra[c.id] ?? '').trim() !== ''))
      .map((c): Column<R> => ({
        key: `extra-${c.id}`, header: c.label, exportOnly: true, kind: c.kind === 'number' ? 'number' : undefined,
        cell: (r) => (r.extra[c.id] ?? '').trim() || '—', exportValue: (r) => (r.extra[c.id] ?? '').trim(),
      })),
  ];
}
