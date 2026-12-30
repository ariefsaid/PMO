import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import { buildHistory } from './siteReportHistory';
import type { DsrEvent, DsrLineChange } from '@/src/lib/db/dailySiteReports';

const t = ((key: string, o?: string | Record<string, unknown>) => {
  const opts = typeof o === 'string' ? { defaultValue: o } : (o ?? {});
  return String(opts.defaultValue ?? key).replace(/{{(\w+)}}/g, (_, k) => String(opts[k] ?? ''));
}) as unknown as TFunction;

const names: Record<string, string> = { wati: 'Wati Suryani', sari: 'Sari Wulandari' };
const base = {
  nameOf: (id: string) => ({ a: 'Fabrikasi pipa baja', b: 'Cat primer', c: 'Las sambungan' } as Record<string, string>)[id] ?? id,
  unitOf: (id: string) => ({ a: 'm', b: 'm²', c: 'titik' } as Record<string, string>)[id] ?? '',
  personOf: (id: string | null, fallback?: string | null) => (id ? names[id] : null) ?? fallback ?? 'Someone',
  reported: '36 m, 96 m²',
  t,
};
const ev = (id: string, action: string, at: string, actor_id: string, reason: string | null = null): DsrEvent => ({ id, action, actor_id, reason, at });
const ch = (id: string, line_id: string, field: string, at: string, party: 'author' | 'checker', by: string, old_value: unknown, new_value: unknown): DsrLineChange =>
  ({ id, line_id, field, party, round: 1, old_value, new_value, changed_by: by, changed_at: at });

describe('the history of a report (REQ-17)', () => {
  it('lists newest first with the person, the time and each earlier and new value', () => {
    const rows = buildHistory({
      ...base,
      events: [ev('1', 'submitted', '2026-11-02T16:30:00Z', 'wati'), ev('2', 'returned', '2026-11-03T09:40:00Z', 'sari', 'Photo is cut off')],
      changes: [
        ch('c1', 'a', 'quantity', '2026-11-03T09:12:01Z', 'checker', 'sari', 36, 34),
        ch('c2', 'c', 'added', '2026-11-03T09:12:02Z', 'checker', 'sari', null, { quantity: 4 }),
        ch('c3', 'b', 'removed', '2026-11-03T10:05:00Z', 'author', 'wati', { removed: false, quantity: 96 }, { removed: true, quantity: 0 }),
      ],
    });
    expect(rows.map((r) => r.title)).toEqual([
      'Wati Suryani removed “Cat primer”',
      'Sari Wulandari returned the report',
      'Sari Wulandari changed 2 lines',
      'Wati Suryani sent the report',
    ]);
    expect(rows[0].lines).toEqual(['Cat primer: removed, 96 m² → 0 m²']);
    expect(rows[1].lines).toEqual(['Reason: Photo is cut off']);
    expect(rows[2].lines).toEqual(['Fabrikasi pipa baja: quantity 36 m → 34 m', 'Las sambungan: added, 4 titik']);
    expect(rows[3].lines).toEqual(['Reported: 36 m, 96 m²']);
  });

  it('shows the item chosen and the stage without any money', () => {
    const rows = buildHistory({
      ...base, events: [],
      changes: [ch('c1', 'a', 'item', '2026-11-03T09:12:00Z', 'author', 'wati', { id: 'x', label: 'old' }, { id: 'y', label: 'new' }), ch('c2', 'a', 'stage', '2026-11-03T09:12:00Z', 'author', 'wati', null, 'Las 60%')],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Wati Suryani changed “Fabrikasi pipa baja”');
    expect(rows[0].lines).toEqual(['Fabrikasi pipa baja: item chosen', 'Fabrikasi pipa baja: stage — → Las 60%']);
    expect(JSON.stringify(rows)).not.toMatch(/Rp|rate|amount/i);
  });
});

describe('every field of a line has its detail in the history', () => {
  const rows = (field: string, from: unknown, to: unknown, extra: Partial<Parameters<typeof buildHistory>[0]> = {}) =>
    buildHistory({ ...base, events: [], changes: [ch('c', 'a', field, '2026-11-03T10:20:00Z', 'author', 'wati', from, to)], ...extra })[0];
  it.each([
    ['quantity', 36, 34, 'Fabrikasi pipa baja: quantity 36 m → 34 m'],
    ['item', null, 'x', 'Fabrikasi pipa baja: item chosen'],
    ['stage', 'Las 60%', 'Las 100%', 'Fabrikasi pipa baja: stage Las 60% → Las 100%'],
    ['unit', 'm', 'ft', 'Fabrikasi pipa baja: unit m → ft'],
    ['description', 'Pasang klem', 'Pasang klem jalur 3', 'Fabrikasi pipa baja: work Pasang klem → Pasang klem jalur 3'],
    ['sub_area', null, 'Bengkel B', 'Fabrikasi pipa baja: sub area empty → Bengkel B'],
    ['scope_of_work', 'Pemasangan', null, 'Fabrikasi pipa baja: scope of work Pemasangan → empty'],
    ['remark', null, 'Hujan', 'Fabrikasi pipa baja: line note empty → Hujan'],
  ])('%s', (field, from, to, expected) => {
    expect(rows(field, from, to).lines).toEqual([expected]);
  });
  it('removed, restored and added keep their quantities', () => {
    expect(rows('removed', { quantity: 8 }, { quantity: 0 }).lines).toEqual(['Fabrikasi pipa baja: removed, 8 m → 0 m']);
    expect(rows('restored', null, { quantity: 8 }).lines).toEqual(['Fabrikasi pipa baja: restored, 8 m']);
    expect(rows('added', null, { quantity: 4 }).lines).toEqual(['Fabrikasi pipa baja: added, 4 m']);
  });
  it('an organisation column shows its name, not its id', () => {
    const id = '0f6a4e0e-1111-4222-8333-444455556666';
    expect(rows(`extra:${id}`, 5, 6, { columnName: (c) => (c === id ? 'Diameter las (inci)' : null) }).lines).toEqual(['Fabrikasi pipa baja: Diameter las (inci) 5 → 6']);
  });
  it('a crew and a section show the name the screen knows', () => {
    expect(rows('section', null, 's1', { valueName: (f, v) => (f === 'section' && v === 's1' ? 'Bagian A' : null) }).lines).toEqual(['Fabrikasi pipa baja: section empty → Bagian A']);
  });
  it('every counted line has its detail: a save that changes a sub area and a removal lists both', () => {
    const entry = buildHistory({ ...base, events: [], changes: [
      ch('c1', 'a', 'sub_area', '2026-11-03T10:20:01Z', 'author', 'wati', null, 'Bengkel B'),
      ch('c2', 'b', 'removed', '2026-11-03T10:20:02Z', 'author', 'wati', { quantity: 96 }, { quantity: 0 }),
    ] })[0];
    expect(entry.title).toBe('Wati Suryani changed 2 lines');
    expect(entry.lines).toHaveLength(2);
  });
});
