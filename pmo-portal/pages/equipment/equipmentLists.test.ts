/**
 * The Equipment lists' floor (#3285). The one collection (Assets) keeps the map's baseline
 * (#3277 rule 3) including the #3268 importer; the line lists and tools state, control by
 * control, why the baseline does not apply; every label exists in the reader's bundle.
 */
import { describe, it, expect } from 'vitest';
import { BASELINE_CONTROLS, missingBaseline, type ListDefinition } from '@/src/lib/lists/listDefinition';
import { EQUIPMENT_LISTS, EQUIPMENT_PAGE_KINDS } from './equipmentLists';
import equipmentEn from '@/public/locales/en/equipment.json';
import equipmentPlansEn from '@/public/locales/en/equipmentPlans.json';
import type { EquipmentAssetRow } from '@/src/lib/db/equipment';

/** Every definition as one shape: none of the fields the floor checks mention the row type. */
const DEFINITIONS = Object.entries(EQUIPMENT_LISTS) as Array<[keyof typeof EQUIPMENT_LISTS, ListDefinition<never>]>;

const BUNDLES: Record<string, unknown> = { equipment: equipmentEn, equipmentPlans: equipmentPlansEn };
const resolve = (key: string): unknown => {
  const [namespace, path] = key.split(':');
  return path.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], BUNDLES[namespace]);
};

type AnyDefinition = {
  filters: ReadonlyArray<{ labelKey: string; options?: ReadonlyArray<{ labelKey: string }> }>;
  sorts: ReadonlyArray<{ labelKey: string }>;
  groups: ReadonlyArray<{ labelKey: string }>;
  presets: ReadonlyArray<{ labelKey: string }>;
  search: { placeholderKey: string } | null;
};
const labelKeys = (d: AnyDefinition): string[] => [
  ...d.filters.flatMap((f) => [f.labelKey, ...(f.options ?? []).map((o) => o.labelKey)]),
  ...d.sorts.map((s) => s.labelKey),
  ...d.groups.map((g) => g.labelKey),
  ...d.presets.map((p) => p.labelKey),
  ...(d.search ? [d.search.placeholderKey] : []),
];

const asset = (over: Partial<EquipmentAssetRow> = {}): EquipmentAssetRow => ({
  id: 'a1', code: 'EQ-9', name: 'Loader 1', ownership: 'owned', default_unit: 'hours',
  external_ref: null, archived_at: null, ...over,
} as unknown as EquipmentAssetRow);

describe('every Equipment page of #3285 is mapped', () => {
  it('defines each page with the rule-1 kind the ticket gave it', () => {
    for (const [id, kind] of Object.entries(EQUIPMENT_PAGE_KINDS)) {
      expect(EQUIPMENT_LISTS[id as keyof typeof EQUIPMENT_LISTS].kind, id).toBe(kind);
    }
  });

  it('hands the block the whole baseline on the collection, or a stated reason', () => {
    for (const [id, definition] of DEFINITIONS) {
      expect(missingBaseline(definition), id).toEqual([]);
    }
  });

  it('states every baseline control it does not offer, on each line list and tool', () => {
    for (const [id, definition] of DEFINITIONS) {
      if (definition.kind === 'collection') continue;
      const excepted = new Set(definition.exceptions.map((e) => e.control));
      for (const control of BASELINE_CONTROLS) {
        if (control === 'savedViews') continue;
        expect(excepted.has(control), `${id} → ${control}`).toBe(true);
        expect(definition.exceptions.find((e) => e.control === control)!.reason.length, `${id} → ${control}`).toBeGreaterThan(20);
      }
    }
  });

  it('names only labels that exist in the reader’s bundle', () => {
    for (const [id, definition] of DEFINITIONS) {
      for (const key of labelKeys(definition)) {
        expect(resolve(key), `${id} → ${key}`).toBeTypeOf('string');
      }
    }
  });
});

describe('the Assets collection keeps its floor and the #3268 importer', () => {
  const assets = EQUIPMENT_LISTS.assets;

  it('offers the importer the machines screen also carries', () => {
    expect(assets.importEntity).toBe('equipmentAsset');
  });

  it('opens on code order and offers a sort for every column', () => {
    expect(assets.defaultSort).toBe('code');
    for (const column of assets.columns) expect(assets.sorts.map((s) => s.key), column).toContain(column);
  });

  it('searches code, name and the ERP reference', () => {
    expect(assets.search!.text(asset({ external_ref: 'ERP-77' }))).toBe('eq-9 loader 1 erp-77 hours');
  });

  it('filters owned from rented, and by default unit', () => {
    const [ownership, unit] = assets.filters;
    expect(ownership!.matches!(asset(), 'owned')).toBe(true);
    expect(ownership!.matches!(asset({ ownership: 'rented' }), 'owned')).toBe(false);
    expect(unit!.matches!(asset({ default_unit: 'days' }), 'days')).toBe(true);
  });

  it('groups by ownership, owned first', () => {
    const group = assets.groups[0]!;
    expect(group.of(asset({ ownership: 'rented' }))).toBe('rented');
    expect(group.order).toEqual(['owned', 'rented']);
  });
});
