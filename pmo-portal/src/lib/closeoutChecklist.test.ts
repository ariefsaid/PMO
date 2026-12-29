import { describe, expect, it } from 'vitest';
import { closeoutItemActionable, closeoutItemAgeDays, closeoutItemBlocker, closeoutRemaining, type CloseoutItemLike, closeoutNextItem } from './closeoutChecklist';

describe('closeout checklist derivations', () => {
  it('AC-WCO-008 an open first item counts from the issue date to today', () => {
    expect(closeoutItemAgeDays({ startedOn: '2026-03-01', doneOn: null }, '2026-03-11')).toBe(10);
  });
  it('AC-WCO-008 every item counts from its started day, and a done item stops at its done date', () => {
    expect(closeoutItemAgeDays({ startedOn: '2026-03-05', doneOn: null }, '2026-03-11')).toBe(6);
    expect(closeoutItemAgeDays({ startedOn: '2026-03-05', doneOn: '2026-03-08' }, '2026-03-30')).toBe(3);
  });
  it('AC-WCO-008 an item that has not started has no age', () => {
    expect(closeoutItemAgeDays({ startedOn: null, doneOn: null }, '2026-03-11')).toBeNull();
  });
  it('AC-WCO-011 only required items not done stand between the work order and closing', () => {
    const items = [
      { required: true, doneOn: '2026-03-02' },
      { required: true, doneOn: null },
      { required: false, doneOn: null },
      { required: true, doneOn: null },
    ];
    expect(closeoutRemaining(items)).toBe(2);
    expect(closeoutRemaining([])).toBe(0);
  });
  it('AC-WCO-013 an item that records no dependency never waits, whatever its position', () => {
    const items = [
      { id: 'i1', required: true, startedOn: '2026-03-01', doneOn: null },
      { id: 'i2', required: true, startedOn: '2026-03-01', doneOn: null },
      { id: 'i3', required: false, startedOn: '2026-03-01', doneOn: null },
    ];
    expect(items.map((_, i) => closeoutItemActionable(items, i))).toEqual([true, true, true]);
    expect(closeoutItemActionable([{ required: true, startedOn: null, doneOn: '2026-03-02' }], 0)).toBe(false);
  });
  it('AC-WCO-013 an item waits only for the item it records a dependency on', () => {
    const items: CloseoutItemLike[] = [
      { id: 'i1', required: true, startedOn: '2026-03-01', doneOn: null },
      { id: 'i2', required: true, startedOn: '2026-03-01', doneOn: null, dependsOnId: 'i1' },
      { id: 'i3', required: true, startedOn: '2026-03-01', doneOn: null },
    ];
    expect(closeoutItemActionable(items, 1)).toBe(false);
    expect(closeoutItemBlocker(items, 1)).toBe('i1');
    expect(closeoutItemActionable(items, 2)).toBe(true);
    expect(closeoutItemBlocker(items, 2)).toBeNull();
    items[0].doneOn = '2026-03-02';
    expect(closeoutItemActionable(items, 1)).toBe(true);
    expect(closeoutItemBlocker(items, 1)).toBeNull();
  });
});

describe('closeoutNextItem', () => {
  const item = (id: string, over: Partial<{ required: boolean; doneOn: string | null; dependsOnId: string | null }> = {}) => ({ id, required: true, startedOn: null, doneOn: null, dependsOnId: null, ...over });
  it('is the first open required item, or the open item it waits for', () => {
    expect(closeoutNextItem([item('a', { doneOn: '2026-01-01' }), item('b', { required: false }), item('c'), item('d')])?.id).toBe('c');
    expect(closeoutNextItem([item('c', { dependsOnId: 'e' }), item('e', { required: false })])?.id).toBe('e');
  });
  it('is nothing when no required item is open', () => {
    expect(closeoutNextItem([item('a', { doneOn: '2026-01-01' }), item('b', { required: false })])).toBeNull();
    expect(closeoutNextItem([])).toBeNull();
  });
});
