/**
 * The Equipment module's lists as data (#3285 Phase A): the one collection (Assets) with its full
 * floor, and the pages that are line lists or tools, each with the reason a baseline control does
 * not apply. `docs/plans/2026-12-01-3285-stock-equipment-floor.md` is the prose floor this mirrors;
 * `equipmentLists.test.ts` walks it and `missingBaseline` fails a silent drop.
 */
import {
  compareCode, compareText, searchText,
  type ListDefinition,
} from '@/src/lib/lists/listDefinition';
import type { EquipmentAssetRow } from '@/src/lib/db/equipment';

/** Rule 1's three-way split, per page of this ticket (Expiring documents is #3275's, not here). */
export const EQUIPMENT_PAGE_KINDS = {
  machines: 'line-list',
  assets: 'collection',
  availability: 'tool',
  usage: 'line-list',
  plans: 'tool',
} as const;

const OWNERSHIP = [
  { value: 'owned', labelKey: 'equipment:assets.owned' },
  { value: 'rented', labelKey: 'equipment:assets.rented' },
] as const;

/** `/equipment/assets` — the asset reference every machine is one of: the module's collection. */
const ASSETS: ListDefinition<EquipmentAssetRow> = {
  id: 'equipment-assets',
  route: '/equipment/assets',
  titleKey: 'equipment:assets.title',
  kind: 'collection',
  search: {
    placeholderKey: 'equipment:assets.search',
    // The register reads through one cursor per page; the loaded rows are searched here.
    serverSide: false,
    text: (r) => searchText(r.code, r.name, r.external_ref, r.default_unit),
  },
  filters: [
    {
      key: 'ownership', urlKey: 'ownership', labelKey: 'equipment:assets.ownership', kind: 'select',
      options: OWNERSHIP,
      matches: (r, value) => r.ownership === value,
    },
    {
      key: 'unit', urlKey: 'unit', labelKey: 'equipment:assets.unit', kind: 'select', optionsFromData: true,
      matches: (r, value) => r.default_unit === value,
    },
  ],
  presets: [],
  sorts: [
    { key: 'code', labelKey: 'equipment:assets.code', compare: (a, b) => compareCode(a.code, b.code) },
    { key: 'name', labelKey: 'equipment:assets.name', compare: (a, b) => compareText(a.name, b.name) },
    { key: 'ownership', labelKey: 'equipment:assets.ownership', compare: (a, b) => compareText(a.ownership ?? '', b.ownership ?? '') },
    { key: 'unit', labelKey: 'equipment:assets.unit', compare: (a, b) => compareText(a.default_unit, b.default_unit) },
    { key: 'ref', labelKey: 'equipment:assets.externalRef', compare: (a, b) => compareCode(a.external_ref ?? '', b.external_ref ?? '') },
  ],
  defaultSort: 'code',
  groups: [
    { key: 'ownership', labelKey: 'equipment:assets.ownership', of: (r) => r.ownership ?? '', order: ['owned', 'rented'] },
  ],
  columns: ['code', 'name', 'ownership', 'unit', 'ref'],
  layouts: ['table'],
  exportEntity: 'Equipment assets',
  // #3268: the same importer the machines screen carries; one template, one preview, one permission.
  importEntity: 'equipmentAsset',
  exceptions: [
    {
      control: 'search',
      reason: 'The register pages through a cursor with no text argument; search reads the loaded rows and the block says "showing n of N". A text argument on the read is the follow-up.',
    },
  ],
};

/**
 * `/equipment` — the machines and today's status. A status grid keyed by machine for one day:
 * a line list, so it gets the table only. Its header keeps the count, Import (#3268) and New
 * equipment, and the register with the full baseline is Assets.
 */
const MACHINES: ListDefinition<never> = {
  id: 'equipment-machines',
  route: '/equipment',
  titleKey: 'equipment:usage.title',
  kind: 'line-list',
  search: null,
  filters: [],
  presets: [],
  sorts: [],
  defaultSort: '',
  groups: [],
  columns: [],
  layouts: ['table'],
  // The register is exported from Assets, where it has the full baseline; the grid is today's editor.
  exportEntity: null,
  importEntity: 'equipmentAsset',
  exceptions: [
    { control: 'search', reason: 'The rows are every machine with today’s status; the machine register is the Assets collection, which carries search.' },
    { control: 'filter', reason: 'A status grid shows every machine for one day; narrowing it would hide a machine whose status is still blank.' },
    { control: 'sort', reason: 'Machines read in register order so a person finds the same machine in the same place each morning; the register sorts under Assets.' },
    { control: 'group', reason: 'One row per machine; grouping would only repeat the register’s ownership grouping on an edit grid.' },
    { control: 'columns', reason: 'The grid’s columns are the status, the note and the proof; hiding one would hide part of the write.' },
    { control: 'savedViews', reason: 'The grid has one shape: every machine, today.' },
    { control: 'export', reason: 'The register exports from Assets (full baseline); this page is today’s status editor.' },
  ],
};

/** `/equipment/availability` — a status editor with a date, the rental invoice check and the period’s metrics report. */
const AVAILABILITY: ListDefinition<never> = {
  id: 'equipment-availability',
  route: '/equipment/availability',
  titleKey: 'equipment:availability.title',
  kind: 'tool',
  search: null,
  filters: [],
  presets: [],
  sorts: [],
  defaultSort: '',
  groups: [],
  columns: [],
  layouts: ['table'],
  exportEntity: null,
  importEntity: null,
  exceptions: [
    { control: 'search', reason: 'The page is scoped to the equipment page being read and the period chosen; the register itself is Assets.' },
    { control: 'filter', reason: 'The period (from/to, interval) and the machines included in the metrics are the page’s own controls; they are not chips over a list.' },
    { control: 'sort', reason: 'The metrics read worst availability first, which is the order the page exists to show.' },
    { control: 'group', reason: 'The metrics table is one row per machine and period; the period is the grouping.' },
    { control: 'columns', reason: 'The metric columns are the figures with their targets; removing one removes the comparison.' },
    { control: 'savedViews', reason: 'The page is a tool with two fixed views (Equipment status, Rental invoice check).' },
    { control: 'export', reason: 'Nothing here is a collection; the figures are read for a chosen period on screen.' },
  ],
};

/** `/equipment?view=hours` — the week grid and, under Approvals, per-machine submitted entries. */
const USAGE: ListDefinition<never> = {
  id: 'equipment-usage',
  route: '/equipment?view=hours',
  titleKey: 'equipment:home.hoursLog',
  kind: 'line-list',
  search: null,
  filters: [],
  presets: [],
  sorts: [],
  defaultSort: '',
  groups: [],
  columns: [],
  layouts: ['table'],
  exportEntity: null,
  importEntity: null,
  exceptions: [
    { control: 'search', reason: 'The grid is one week of the person’s own entries, filtered by the equipment picker; the week IS the scope.' },
    { control: 'filter', reason: 'The week stepper and the equipment picker scope the grid; a chip set would narrow a seven-day grid that is already one screen.' },
    { control: 'sort', reason: 'Rows read by machine then project so a person’s week is in the same order each time.' },
    { control: 'group', reason: 'The grid is grouped by machine and project already; the Approvals tab groups by machine, the unit of "Approve week".' },
    { control: 'columns', reason: 'The columns are the seven days of the chosen week plus totals; a column chooser would break the grid.' },
    { control: 'savedViews', reason: 'A week grid has one shape; the week and the equipment are its state.' },
    { control: 'export', reason: 'Not a collection: the week is edited in place and submitted for approval.' },
  ],
};

/** `/equipment-plans` — one month’s plan for one project, edited as a line table. */
const PLANS: ListDefinition<never> = {
  id: 'equipment-plans',
  route: '/equipment-plans',
  titleKey: 'equipmentPlans:title',
  kind: 'tool',
  search: null,
  filters: [],
  presets: [],
  sorts: [],
  defaultSort: '',
  groups: [],
  columns: [],
  layouts: ['table'],
  exportEntity: null,
  importEntity: null,
  exceptions: [
    { control: 'search', reason: 'The page edits one plan, chosen by the project and month pickers; there is no set of records.' },
    { control: 'filter', reason: 'Project and month choose the record being edited, not which rows a list shows.' },
    { control: 'sort', reason: 'Lines read in the order the author added them, which is the order they were planned.' },
    { control: 'group', reason: 'One plan with one set of lines.' },
    { control: 'columns', reason: 'A line’s fields are the plan’s fields, in the order the month total needs them.' },
    { control: 'savedViews', reason: 'The page is a tool, not a collection.' },
    { control: 'export', reason: 'Nothing is a list here; approving the plan creates the rental orders, which are exported from procurement.' },
  ],
};

/** Every Equipment page this ticket owns, by id. Expiring documents is #3275’s (HR), not listed. */
export const EQUIPMENT_LISTS = {
  machines: MACHINES,
  assets: ASSETS,
  availability: AVAILABILITY,
  usage: USAGE,
  plans: PLANS,
} as const;
