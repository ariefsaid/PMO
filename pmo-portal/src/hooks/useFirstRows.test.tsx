import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { firstTableRows, useFirstRows } from './useFirstRows';
import { LIST_ENTRY_SCROLL_STATE_KEY, LIST_SCROLL_RESTORE_STATE_KEY } from '@/src/lib/listReturnContext';
import { rowReturn } from '@/src/lib/rowReturnPlace';

vi.unmock('@/src/hooks/useFirstRows');

function setup(first: number, whole?: boolean) {
  const drawn: number[] = [];
  const List = ({ total }: { total: number }) => { drawn.push(useFirstRows(total, first, whole)); return null; };
  const view = render(<List total={0} />);
  return { drawn, show: (total: number) => { drawn.length = 0; view.rerender(<List total={total} />); } };
}

it('(P) a long list draws its first rows, then all of them, and stays whole after that', () => {
  const { drawn, show } = setup(16);
  show(50);
  expect(drawn).toEqual([16, 50]);
  show(60);
  expect(drawn).toEqual([60]);
});
it('(P) a short list, and a list that a link points into, are drawn whole at once', () => {
  const short = setup(16);
  short.show(10);
  expect(short.drawn).toEqual([10]);
  const target = setup(16, true);
  target.show(50);
  expect(target.drawn[0]).toBe(50);
});
it('a short list draws once when it opens, not twice', () => {
  const drawn: number[] = [];
  const List = () => { drawn.push(useFirstRows(3, 16)); return null; };
  render(<List />);
  expect(drawn).toEqual([3]);
});
it('a list that a person goes back to is drawn whole at once, so its remembered place exists', () => {
  const drawn: number[] = [];
  const List = () => { drawn.push(useFirstRows(50, 16)); return null; };
  window.history.replaceState({ usr: null, key: 'k1', [LIST_ENTRY_SCROLL_STATE_KEY]: { scrollTop: 1934 } }, '');
  render(<List />);
  expect(drawn[0]).toBe(50);
  drawn.length = 0;
  window.history.replaceState({ usr: { [LIST_SCROLL_RESTORE_STATE_KEY]: { scrollTop: 1934 } }, key: 'k2' }, '');
  render(<List />);
  expect(drawn[0]).toBe(50);
  drawn.length = 0;
  window.history.replaceState({ usr: null, key: 'k3' }, '');
  rowReturn.place = { scope: 's', key: 'k3', organisation: 'o', userId: 'u', realRole: null, effectiveRole: null, rowId: 'r', opener: 'x', at: 0 };
  render(<List />);
  expect(drawn[0]).toBe(50);
  rowReturn.place = undefined;
  drawn.length = 0;
  render(<List />);
  expect(drawn).toEqual([16, 50]);
});

describe('firstTableRows', () => {
  it('draws fewer first rows when the rows have a second line', () => {
    expect(firstTableRows([{}, { secondaryCell: () => null }])).toBeLessThan(firstTableRows([{}]));
  });
});
