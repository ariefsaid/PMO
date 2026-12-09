import { describe, it, expect } from 'vitest';
import { allocateReturnLines, exceedsQuantity, returnableQuantity, type ReturnableSource } from './stockReturn';

const source = (sourceLineId: string, itemId: string, warehouseId: string, remainingQty: string): ReturnableSource =>
  ({ sourceLineId, itemId, warehouseId, remainingQty });

describe('returnableQuantity', () => {
  it('sums the remaining issue lines of one item at one location, exact at three decimals', () => {
    const sources = [
      source('i1', 'item', 'wh', '4'),
      source('i2', 'item', 'wh', '2.5'),
      source('i3', 'item', 'other', '9'),
    ];
    expect(returnableQuantity('item', 'wh', sources)).toBe('6.5');
  });

  it('never offers more than the balance row says is still issued', () => {
    const sources = [source('i1', 'item', 'wh', '6')];
    expect(returnableQuantity('item', 'wh', sources, '4.000')).toBe('4');
  });

  it('is zero when the item has no issue line at that location', () => {
    expect(returnableQuantity('item', 'wh', [source('i1', 'item', 'other', '4')])).toBe('0');
  });
});

describe('exceedsQuantity', () => {
  it('compares exact decimals, not floats', () => {
    expect(exceedsQuantity('0.3', '0.1')).toBe(true);
    expect(exceedsQuantity('0.1', '0.3')).toBe(false);
    expect(exceedsQuantity('2.000', '2')).toBe(false);
  });

  it('treats an empty ask as within the limit', () => {
    expect(exceedsQuantity('', '0')).toBe(false);
  });
});

describe('allocateReturnLines', () => {
  it('cites the one issue line that covers the quantity', () => {
    const sources = [source('i1', 'item', 'wh', '4')];
    expect(allocateReturnLines(sources, [{ itemId: 'item', warehouseId: 'wh', quantity: '2' }]))
      .toEqual({ lines: [{ itemId: 'item', sourceLineId: 'i1', quantity: '2' }] });
  });

  it('splits one quantity across the issue lines of that item, oldest first', () => {
    const sources = [source('i1', 'item', 'wh', '2'), source('i2', 'item', 'wh', '3')];
    expect(allocateReturnLines(sources, [{ itemId: 'item', warehouseId: 'wh', quantity: '4' }])).toEqual({
      lines: [
        { itemId: 'item', sourceLineId: 'i1', quantity: '2' },
        { itemId: 'item', sourceLineId: 'i2', quantity: '2' },
      ],
    });
  });

  it('refuses a quantity beyond what the cited issue lines can give back', () => {
    const sources = [source('i1', 'item', 'wh', '2')];
    expect(allocateReturnLines(sources, [{ itemId: 'item', warehouseId: 'wh', quantity: '3' }]))
      .toEqual({ short: { itemId: 'item', warehouseId: 'wh', quantity: '3', available: '2' } });
  });

  it('keeps items and locations apart', () => {
    const sources = [
      source('i1', 'one', 'wh', '5'),
      source('i2', 'two', 'wh', '5'),
      source('i3', 'one', 'other', '5'),
    ];
    expect(allocateReturnLines(sources, [
      { itemId: 'one', warehouseId: 'wh', quantity: '1' },
      { itemId: 'two', warehouseId: 'wh', quantity: '2' },
      { itemId: 'one', warehouseId: 'other', quantity: '3' },
    ])).toEqual({
      lines: [
        { itemId: 'one', sourceLineId: 'i1', quantity: '1' },
        { itemId: 'two', sourceLineId: 'i2', quantity: '2' },
        { itemId: 'one', sourceLineId: 'i3', quantity: '3' },
      ],
    });
  });

  it('does not spend one issue line twice across two picks', () => {
    const sources = [source('i1', 'item', 'wh', '3')];
    expect(allocateReturnLines(sources, [
      { itemId: 'item', warehouseId: 'wh', quantity: '2' },
      { itemId: 'item', warehouseId: 'wh', quantity: '2' },
    ])).toEqual({ short: { itemId: 'item', warehouseId: 'wh', quantity: '2', available: '1' } });
  });
});
