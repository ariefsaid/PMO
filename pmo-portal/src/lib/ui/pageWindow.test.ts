import { describe, expect, it } from 'vitest';
import { pageWindow } from './pageWindow';

describe('pageWindow', () => {
  it('lists every page when the range is short', () => {
    expect(pageWindow(2, 5)).toEqual([1, 2, 3, 4, 5]);
  });
  it('collapses long ranges with ellipses around the current page', () => {
    expect(pageWindow(1, 20)).toEqual([1, 2, 'gap', 20]);
    expect(pageWindow(10, 20)).toEqual([1, 'gap', 9, 10, 11, 'gap', 20]);
    expect(pageWindow(20, 20)).toEqual([1, 'gap', 19, 20]);
  });
  it('narrows to the current page alone on a phone', () => {
    expect(pageWindow(10, 20, 0)).toEqual([1, 'gap', 10, 'gap', 20]);
    expect(pageWindow(2, 5, 0)).toEqual([1, 2, 'gap', 5]);
  });
  it('fills a one-page gap instead of showing an ellipsis', () => {
    expect(pageWindow(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(4, 6, 1)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
