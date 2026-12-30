import { describe, expect, it } from 'vitest';
import { moveItem } from './moveItem';

describe('moveItem (#2989)', () => {
  const list = ['a', 'b', 'c'];

  it('moves one item one place up or down in a new list', () => {
    expect(moveItem(list, 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(list, 0, 1)).toEqual(['b', 'a', 'c']);
    expect(list).toEqual(['a', 'b', 'c']);
  });

  it('gives the same list back when there is no place or no item to move', () => {
    expect(moveItem(list, 0, -1)).toBe(list);
    expect(moveItem(list, 2, 1)).toBe(list);
    expect(moveItem(list, -1, 1)).toBe(list);
    expect(moveItem(list, 3, -1)).toBe(list);
  });
});
