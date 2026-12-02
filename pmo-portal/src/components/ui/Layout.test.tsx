import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Cluster, DashboardGrid, GridCell, Stack } from './Layout';

describe('layout primitives', () => {
  it('a grid cell forwards its ref so a section can watch the viewport', () => {
    const ref = React.createRef<HTMLDivElement>();
    render(<DashboardGrid data-testid="grid"><GridCell ref={ref} span="half">cell</GridCell></DashboardGrid>);
    expect(ref.current).toBe(screen.getByText('cell'));
    expect(screen.getByTestId('grid')).toContainElement(ref.current);
  });

  it('stack and cluster keep their children in reading order and pass a label through', () => {
    render(<Stack as="section" aria-label="Figures"><Cluster><span>a</span><span>b</span></Cluster><span>c</span></Stack>);
    const region = screen.getByRole('region', { name: 'Figures' });
    expect(region.textContent).toBe('abc');
  });
});
