import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SheetLines } from '../FormLines';
import { sheetMinWidth, useSheetLayout } from '../sheetLayout';

const COLUMNS = '2rem minmax(0,1fr) 6.5rem 9rem 7.5rem 9rem 2.75rem';

const Probe: React.FC = () => {
  const layout = useSheetLayout(COLUMNS);
  return <SheetLines layout={layout} columns={COLUMNS} cardColumns="1fr" heads={[{ label: 'Item' }]}><p>line</p></SheetLines>;
};

describe('#3362 sheet layout follows the sheet\'s own width', () => {
  afterEach(() => vi.restoreAllMocks());

  it('needs room for an Item column of 240px plus the fixed columns, gaps and padding', () => {
    expect(sheetMinWidth(COLUMNS)).toBe(956);
  });

  it.each([[700, 'card'], [955, 'card'], [956, 'grid'], [1100, 'grid']])('a %ipx sheet is a %s', (width, mode) => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width);
    // Large text zooms the page: the drawn width is bigger than the room the columns have, and must not decide.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: width * 1.25 } as DOMRect);
    const { container } = render(<Probe />);
    expect(container.querySelector('[data-sheet]')).toHaveAttribute('data-sheet', mode);
    expect(screen.queryAllByText('Item').length).toBe(mode === 'grid' ? 1 : 0);
  });

  it('is a grid where nothing can be measured', () => {
    const { container } = render(<Probe />);
    expect(container.querySelector('[data-sheet]')).toHaveAttribute('data-sheet', 'grid');
  });
});
