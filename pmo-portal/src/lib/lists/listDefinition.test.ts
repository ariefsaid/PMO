/**
 * The shared list definition's own rules (#3277 rule 3, #3285): a page that drops a baseline
 * control without stating why fails here, and the helpers every page's search and sort use are
 * pinned so two lists cannot answer the same question differently.
 */
import { describe, it, expect } from 'vitest';
import {
  BASELINE_CONTROLS, compareCode, compareNumbers, compareText, missingBaseline, searchText,
  type ListDefinition,
} from './listDefinition';

const def = (over: Partial<ListDefinition<string>> = {}): ListDefinition<string> => ({
  id: 'x', route: '/x', titleKey: 'x:title', kind: 'collection',
  search: { placeholderKey: 'x:search', serverSide: false, text: (r) => r },
  filters: [{ key: 'f', urlKey: 'f', labelKey: 'x:f', kind: 'select', matches: () => true }],
  presets: [],
  sorts: [{ key: 'a', labelKey: 'x:a', compare: compareText }],
  defaultSort: 'a',
  groups: [{ key: 'g', labelKey: 'x:g', of: () => 'all' }],
  columns: ['a'],
  layouts: ['table'],
  exportEntity: 'X',
  importEntity: null,
  exceptions: [],
  ...over,
});

describe('missingBaseline', () => {
  it('a collection that offers every baseline control is complete', () => {
    expect(missingBaseline(def())).toEqual([]);
  });

  it('names each control a collection dropped and did not state', () => {
    const missing = missingBaseline(def({ search: null, exportEntity: null }));
    expect(missing).toEqual(['search', 'export']);
  });

  it('accepts a stated exception in place of the control', () => {
    const missing = missingBaseline(def({
      search: null,
      exceptions: [{ control: 'search', reason: 'one file is previewed' }],
    }));
    expect(missing).toEqual([]);
  });

  it('never asks a line list or a tool for saved views', () => {
    for (const kind of ['line-list', 'tool'] as const) {
      const exceptions = BASELINE_CONTROLS
        .filter((control) => control !== 'savedViews')
        .map((control) => ({ control, reason: 'not a list of records' }));
      expect(missingBaseline(def({ kind, search: null, filters: [], sorts: [], groups: [], columns: [], exportEntity: null, exceptions }))).toEqual([]);
      expect(missingBaseline(def({ kind, search: null, filters: [], sorts: [], groups: [], columns: [], exportEntity: null, exceptions }))).not.toContain('savedViews');
    }
  });
});

describe('search and sort helpers', () => {
  it('searchText joins the fields it is given and lowercases the result', () => {
    expect(searchText('CEM-9', null, 'Cement 50kg', undefined)).toBe('cem-9 cement 50kg');
  });

  it('compares codes numerically, so ITEM-9 reads before ITEM-10', () => {
    expect(['ITEM-10', 'ITEM-9'].sort(compareCode)).toEqual(['ITEM-9', 'ITEM-10']);
  });

  it('sorts an unknown figure last instead of first', () => {
    const rows = [{ v: '5' }, { v: null }, { v: '1' }];
    expect([...rows].sort((a, b) => compareNumbers(a.v, b.v)).map((r) => r.v)).toEqual(['1', '5', null]);
  });
});
