import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ListFigureBand } from '../ListFigureBand';

const LONG = 'IDR 9,876,543,210';
const wholeRow = (id: string) => screen.getByTestId(id).classList.contains('max-sm:col-span-2');
const band = (values: string[], phoneRows = false) => render(<ListFigureBand phoneRows={phoneRows} items={values.map((value, index) => ({ key: index, testId: `cell-${index}`, label: `Figure ${index}`, value }))} />);

describe('ListFigureBand on a phone (#2494)', () => {
  it('gives a long amount the whole row, and the cell left alone before it too', () => {
    band(['3', LONG, '4', '5']);
    expect([0, 1, 2, 3].map((index) => wholeRow(`cell-${index}`))).toEqual([true, true, false, false]);
  });

  it('keeps short figures two on a row, and an odd last cell spans both columns', () => {
    band(['3', '$1.2M', '4']);
    expect([0, 1, 2].map((index) => wholeRow(`cell-${index}`))).toEqual([false, false, true]);
  });

  it('lets the label give way to the amount when each figure has its own line', () => {
    band([LONG], true);
    expect(screen.getByText('Figure 0')).toHaveClass('max-sm:min-w-0', 'max-sm:break-words');
    expect(screen.getByText(LONG).parentElement).toHaveClass('max-sm:min-w-min');
  });
});
