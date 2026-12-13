import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChartFigureLabel } from '../ChartFigureLabel';

describe('ChartFigureLabel', () => {
  it('keeps a chart value visible and readable', () => {
    render(<ChartFigureLabel>78%</ChartFigureLabel>);
    expect(screen.getByText('78%')).toHaveClass('sticky', 'tabular', 'whitespace-nowrap');
  });
});
