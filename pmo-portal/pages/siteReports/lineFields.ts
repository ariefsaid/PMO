import type { LineColumn } from '@/src/lib/db/dsrLineColumns';
import type { FormLine, SiteReportForm } from './siteReportForm';

/**
 * The standard line fields and the organisation's columns on a report line (migration 3187), shown as one short summary
 * ("Las 60% · Bengkel B · Diameter las 6 inci") and as table columns in the read view.
 */
const UNIT = /^(.*?)\s*\(([^()]+)\)\s*$/;

/** A column whose label ends in a unit reads "Label value unit": "Diameter las (inci)" with 6 gives "Diameter las 6 inci". */
export function extraText(column: Pick<LineColumn, 'label'>, value: string): string {
  const m = UNIT.exec(column.label);
  return m && m[1] ? `${m[1]} ${value} ${m[2]}` : `${column.label} ${value}`;
}

/** The value a line holds for a column, or an empty text. */
export const extraValue = (line: FormLine, column: Pick<LineColumn, 'id'>): string => (line.extra?.[column.id] ?? '').trim();

/** The columns a line shows in its summary: every column, live or archived, in the organisation's order, that the line holds a value for. */
export function extraSummary(line: FormLine, columns: LineColumn[]): string[] {
  return columns.map((c) => ({ c, v: extraValue(line, c) })).filter((x) => x.v !== '').map((x) => extraText(x.c, x.v));
}

/** Stage, section, sub area, scope of work, then the organisation's columns, as the row of a line shows them. Empty parts are left out. */
export function lineSummary(line: FormLine, columns: LineColumn[], sectionLabel: string | null): string {
  return [line.subStage.trim() || null, sectionLabel, (line.subArea ?? '').trim() || null, (line.scopeOfWork ?? '').trim() || null, ...extraSummary(line, columns)].filter(Boolean).join(' · ');
}

const sameValue = (a: string, b: string): boolean => {
  const x = a.trim(); const y = b.trim();
  return x === y || (x !== '' && y !== '' && Number.isFinite(Number(x.replace(',', '.'))) && Number(x.replace(',', '.')) === Number(y.replace(',', '.')));
};

/**
 * A column that an Admin archived after the person began typing cannot take a new value: the database keeps the value it holds and refuses any other.
 * This takes out of the form the values of archived columns that differ from the stored ones (a value typed and never stored, or a stored value cleared),
 * keeps every other typed value, and names the columns it touched. A value that is already stored stays, because the line is sent with it unchanged.
 */
export function dropUnstoredArchived(
  form: SiteReportForm, stored: { id: string; extra?: Record<string, string | number | null> | null }[], columns: LineColumn[],
): { form: SiteReportForm; dropped: LineColumn[] } {
  const archived = columns.filter((c) => c.archived_at);
  const dropped = new Map<string, LineColumn>();
  const progress = form.progress.map((line) => {
    if (!line.extra) return line;
    const saved = line.id ? stored.find((l) => l.id === line.id)?.extra ?? {} : {};
    let extra = line.extra;
    for (const c of archived) {
      if (!(c.id in extra)) continue;
      const was = saved[c.id];
      if (sameValue(extra[c.id], was === null || was === undefined ? '' : String(was))) continue;
      dropped.set(c.id, c);
      const { [c.id]: _gone, ...rest } = extra;
      extra = rest;
    }
    return extra === line.extra ? line : { ...line, extra };
  });
  return dropped.size === 0 ? { form, dropped: [] } : { form: { ...form, progress }, dropped: [...dropped.values()] };
}
