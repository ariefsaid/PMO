import React from 'react';
import { expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { useFirstRows } from './useFirstRows';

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
