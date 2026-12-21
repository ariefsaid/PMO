import { describe, it, expect } from 'vitest';
import { previewDsrStock, type StockPreviewInput } from './stockPreview';

const base = (overrides: Partial<StockPreviewInput> = {}): StockPreviewInput => ({
  settings: { enabled: true, items: 'all' },
  project: { status: 'Ongoing Project', archived_at: null },
  siteLocation: { id: 'wh1', name: 'Site one', archivedAt: null },
  workOrderLines: [{ id: 'l1', boqItemId: 'b1' }],
  items: [{ id: 'i1', code: 'ROD', name: 'Welding rod', consumable: true }],
  onHand: [{ itemId: 'i1', qtyOnHand: '10' }],
  consumables: [{ id: 'c1', position: 1, stock_item_id: 'i1', quantity: 5, unit: 'pc', work_order_line_id: null }],
  progress: [],
  ...overrides,
});

const line = (overrides: Partial<StockPreviewInput['consumables'][number]> = {}) => ({
  id: 'c1', position: 1, stock_item_id: 'i1', quantity: 5, unit: 'pc', work_order_line_id: null, ...overrides,
});

describe('previewDsrStock', () => {
  it('a line with a site location and a single work-order BOQ line will post', () => {
    const result = previewDsrStock(base());
    expect(result.blocked).toEqual([]);
    expect(result.readyCount).toBe(1);
    expect(result.location).toBe('Site one');
  });

  it('flags a line with no linked BOQ line when the work order has several and none can be inferred', () => {
    const result = previewDsrStock(base({
      workOrderLines: [{ id: 'l1', boqItemId: 'b1' }, { id: 'l2', boqItemId: 'b2' }],
    }));
    expect(result.readyCount).toBe(0);
    expect(result.blocked).toEqual([expect.objectContaining({
      consumableId: 'c1', itemCode: 'ROD', itemName: 'Welding rod', quantity: '5', unit: 'pc', reason: 'no_work_item',
    })]);
  });

  it('an explicit contract-item link resolves the BOQ line even with several work-order lines', () => {
    const result = previewDsrStock(base({
      workOrderLines: [{ id: 'l1', boqItemId: 'b1' }, { id: 'l2', boqItemId: 'b2' }],
      consumables: [line({ work_order_line_id: 'l2' })],
    }));
    expect(result.blocked).toEqual([]);
    expect(result.readyCount).toBe(1);
  });

  it('a link naming a line outside the work order does not fall back to the single work-order line', () => {
    const result = previewDsrStock(base({ consumables: [line({ work_order_line_id: 'other-wo-line' })] }));
    expect(result.blocked[0]?.reason).toBe('no_work_item');
  });

  it('a named progress line resolves one BOQ line when the material link is empty', () => {
    const result = previewDsrStock(base({
      workOrderLines: [{ id: 'l1', boqItemId: 'b1' }, { id: 'l2', boqItemId: 'b2' }],
      progress: [{ work_order_line_id: 'l2' }],
    }));
    expect(result.blocked).toEqual([]);
    expect(result.readyCount).toBe(1);
  });

  it('progress lines naming two BOQ lines leave the material unlinked', () => {
    const result = previewDsrStock(base({
      workOrderLines: [{ id: 'l1', boqItemId: 'b1' }, { id: 'l2', boqItemId: 'b2' }],
      progress: [{ work_order_line_id: 'l1' }, { work_order_line_id: 'l2' }],
    }));
    expect(result.blocked[0]?.reason).toBe('no_work_item');
  });

  it('flags a work order without a site location, or whose location is archived', () => {
    expect(previewDsrStock(base({ siteLocation: null })).blocked[0]).toMatchObject({ reason: 'no_location' });
    expect(previewDsrStock(base({ siteLocation: { id: 'wh1', name: 'Site one', archivedAt: '2026-01-01T00:00:00Z' } })).blocked[0])
      .toMatchObject({ reason: 'no_location' });
  });

  it('flags a project that is not Ongoing or is archived', () => {
    expect(previewDsrStock(base({ project: { status: 'On Hold', archived_at: null } })).blocked[0]).toMatchObject({ reason: 'project_not_ongoing' });
    expect(previewDsrStock(base({ project: { status: 'Ongoing Project', archived_at: '2026-01-01T00:00:00Z' } })).blocked[0])
      .toMatchObject({ reason: 'project_not_ongoing' });
    expect(previewDsrStock(base()).projectNotActive).toBe(false);
    expect(previewDsrStock(base({ project: { status: 'On Hold', archived_at: null }, siteLocation: null })).projectNotActive).toBe(true);
  });

  it('follows the database order: scope, location and BOQ line before the project status and short stock', () => {
    const notStocked = previewDsrStock(base({
      settings: { enabled: true, items: 'consumables' },
      items: [{ id: 'i1', code: 'ROD', name: 'Welding rod', consumable: false }],
      siteLocation: null, project: { status: 'On Hold', archived_at: null },
    }));
    expect(notStocked.blocked[0]?.reason).toBe('not_stocked');

    const noLocation = previewDsrStock(base({
      siteLocation: null, project: { status: 'On Hold', archived_at: null },
    }));
    expect(noLocation.blocked[0]?.reason).toBe('no_location');

    const noBoq = previewDsrStock(base({
      workOrderLines: [{ id: 'l1', boqItemId: 'b1' }, { id: 'l2', boqItemId: 'b2' }],
      project: { status: 'On Hold', archived_at: null },
    }));
    expect(noBoq.blocked[0]?.reason).toBe('no_work_item');
  });

  it('flags a line short at the site location, with an exact decimal short-by', () => {
    const result = previewDsrStock(base({
      onHand: [{ itemId: 'i1', qtyOnHand: '2.5' }],
      consumables: [line({ quantity: 3.125 })],
    }));
    expect(result.blocked[0]).toMatchObject({ reason: 'short', shortBy: '0.625' });
    expect(result.location).toBe('Site one');
  });

  it('allocates stock in position order and only deducts lines that passed the earlier checks', () => {
    const result = previewDsrStock(base({
      onHand: [{ itemId: 'i1', qtyOnHand: '5' }],
      consumables: [
        line({ id: 'short-first', position: 1, quantity: 10 }),
        line({ id: 'fits-next', position: 2, quantity: 3 }),
        line({ id: 'now-short', position: 3, quantity: 3 }),
      ],
    }));
    expect(result.blocked.map((l) => [l.consumableId, l.reason, l.shortBy])).toEqual([
      ['short-first', 'short', '5'],
      ['now-short', 'short', '1'],
    ]);
    expect(result.readyCount).toBe(1);
  });

  it('a line in the consumables-only scope whose item is not consumable will not post', () => {
    const result = previewDsrStock(base({
      settings: { enabled: true, items: 'consumables' },
      items: [{ id: 'i1', code: 'FLG', name: 'Flange', consumable: false }],
    }));
    expect(result.blocked[0]).toMatchObject({ reason: 'not_stocked' });
  });

  it('the setting off produces no preview lines', () => {
    const result = previewDsrStock(base({ settings: { enabled: false, items: 'all' } }));
    expect(result.blocked).toEqual([]);
    expect(result.readyCount).toBe(0);
  });
});
