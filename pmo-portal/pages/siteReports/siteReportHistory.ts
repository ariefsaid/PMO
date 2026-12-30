import type { TFunction } from 'i18next';
import type { DsrEvent, DsrLineChange } from '@/src/lib/db/dailySiteReports';

/**
 * The history of a report, newest first (EXPERIENCE: "History"). Each entry has the person, the time and, for a change of lines, each earlier and new value.
 * The values come from `dsr_line_changes`, which holds no rate and no amount, so nothing here can show money.
 */
export interface HistoryEntry { key: string; at: string; title: string; lines: string[] }

export interface HistoryInput {
  events: DsrEvent[];
  changes: DsrLineChange[];
  nameOf: (lineId: string) => string;
  unitOf: (lineId: string) => string;
  personOf: (id: string | null, fallback?: string | null) => string;
  /** The quantities first reported on the lines, shown under the first send. */
  reported: string | null;
  /** The name of an organisation column by its id (an archived column keeps its name). */
  columnName?: (columnId: string) => string | null;
  /** The name a crew or a section id stands for, when the screen knows it. */
  valueName?: (field: 'crew' | 'section', id: string) => string | null;
  t: TFunction;
}

const qty = (v: unknown, unit: string): string => {
  if (v === null || v === undefined || v === '') return '—';
  return `${Number(v)}${unit ? ` ${unit}` : ''}`.trim();
};
const obj = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const text = (v: unknown): string => (typeof v === 'string' && v.trim() ? v.trim() : '');

const BY_DEFAULT: Record<string, string> = {
  created: '{{name}} started the report',
  submitted: '{{name}} sent the report',
  withdrawn: '{{name}} took the report back',
  returned: '{{name}} returned the report',
  returned_to_check: '{{name}} returned the report to the check',
  validated: '{{name}} validated the report',
  checked: '{{name}} checked the report',
  corrected: '{{name}} started a correction',
  superseded: 'Replaced by a correction',
  photo_removed: '{{name}} removed a paper form photo',
  moved_to_check: 'Moved to the check when the step was turned on',
  moved_to_validation: 'Moved to validation when the step was turned off',
};

const EXTRA = /^extra:([0-9a-f-]{36})$/;

function changeLine(c: DsrLineChange, { nameOf, unitOf, t, columnName, valueName }: Pick<HistoryInput, 'nameOf' | 'unitOf' | 't' | 'columnName' | 'valueName'>): string | null {
  const line = nameOf(c.line_id);
  const unit = unitOf(c.line_id);
  switch (c.field) {
    case 'quantity': return t('history.change.quantity', { defaultValue: '{{line}}: quantity {{from}} → {{to}}', line, from: qty(c.old_value, unit), to: qty(c.new_value, unit) });
    case 'item': return t('history.change.item', { defaultValue: '{{line}}: item chosen', line });
    case 'stage': return t('history.change.stage', { defaultValue: '{{line}}: stage {{from}} → {{to}}', line, from: text(c.old_value) || '—', to: text(c.new_value) || '—' });
    case 'added': return t('history.change.added', { defaultValue: '{{line}}: added, {{quantity}}', line, quantity: qty(obj(c.new_value).quantity, unit) });
    case 'removed': return t('history.change.removed', { defaultValue: '{{line}}: removed, {{from}} → {{to}}', line, from: qty(obj(c.old_value).quantity, unit), to: qty(obj(c.new_value).quantity ?? 0, unit) });
    case 'restored': return t('history.change.restored', { defaultValue: '{{line}}: restored, {{quantity}}', line, quantity: qty(obj(c.new_value).quantity, unit) });
    default: {
      // A text or number field of the line: the earlier and the new value, "empty" when the line held none.
      const empty = t('history.empty', 'empty');
      const show = (v: unknown, field?: 'crew' | 'section') => {
        const x = typeof v === 'number' ? String(v) : text(v);
        if (!x) return empty;
        return field && valueName ? (valueName(field, x) ?? x) : x;
      };
      const labelled = (key: string, fallback: string, label: string, field?: 'crew' | 'section') =>
        t(`history.change.${key}`, { defaultValue: `{{line}}: ${fallback} {{from}} → {{to}}`, line, label, from: show(c.old_value, field), to: show(c.new_value, field) });
      switch (c.field) {
        case 'unit': return labelled('unit', 'unit', '');
        case 'description': return labelled('description', 'work', '');
        case 'crew': return labelled('crew', 'crew', '', 'crew');
        case 'section': return labelled('section', 'section', '', 'section');
        case 'sub_area': return labelled('subArea', 'sub area', '');
        case 'scope_of_work': return labelled('scopeOfWork', 'scope of work', '');
        case 'remark': return labelled('remark', 'line note', '');
        default: {
          const id = EXTRA.exec(c.field)?.[1];
          if (!id) return null;
          return t('history.change.extra', { defaultValue: '{{line}}: {{label}} {{from}} → {{to}}', line, label: columnName?.(id) ?? t('history.change.column', 'column'), from: show(c.old_value), to: show(c.new_value) });
        }
      }
    }
  }
}

export function buildHistory(input: HistoryInput): HistoryEntry[] {
  const { events, changes, t, personOf } = input;
  const out: HistoryEntry[] = [];
  const firstSend = events.find((e) => e.action === 'submitted')?.id;
  for (const e of events) {
    const name = personOf(e.actor_id, e.actor?.full_name);
    const lines = [
      // The reason of a removed paper-form photo is the file name.
      ...(e.reason ? [e.action === 'photo_removed' ? t('history.fileLine', { defaultValue: 'File: {{name}}', name: e.reason }) : t('history.reasonLine', { defaultValue: 'Reason: {{reason}}', reason: e.reason })] : []),
      ...(e.id === firstSend && input.reported ? [t('history.reportedLine', { defaultValue: 'Reported: {{list}}', list: input.reported })] : []),
    ];
    out.push({ key: `e-${e.id}`, at: e.at, title: t(`history.by.${e.action}`, { defaultValue: BY_DEFAULT[e.action] ?? e.action, name }), lines });
  }
  // One entry for the changes of one person in one round and one minute: a save writes its rows together.
  const groups = new Map<string, DsrLineChange[]>();
  for (const c of changes) {
    const k = `${c.party}|${c.changed_by ?? ''}|${c.round}|${c.changed_at.slice(0, 16)}`;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  for (const [k, group] of groups) {
    const name = personOf(group[0].changed_by);
    const lineIds = [...new Set(group.map((c) => c.line_id))];
    const at = group.reduce((m, c) => (c.changed_at > m ? c.changed_at : m), group[0].changed_at);
    const title = group[0].party === 'checker' || lineIds.length > 1
      ? t('history.changedLines', { defaultValue: '{{name}} changed {{count}} lines', name, count: lineIds.length })
      : group.every((c) => c.field === 'removed')
        ? t('history.removedLine', { defaultValue: '{{name}} removed “{{line}}”', name, line: input.nameOf(lineIds[0]) })
        : t('history.changedLine', { defaultValue: '{{name}} changed “{{line}}”', name, line: input.nameOf(lineIds[0]) });
    out.push({ key: `c-${k}`, at, title, lines: group.map((c) => changeLine(c, input)).filter((l): l is string => l !== null) });
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
