import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FramedList } from './FramedList';

describe('FramedList', () => {
  it('retains the list name, rows, responsive classes and ref', () => {
    const ref = React.createRef<HTMLUListElement>();
    render(<FramedList ref={ref} surface aria-label="Budget categories" className="sm:hidden"><li>Materials</li></FramedList>);
    const list = screen.getByRole('list', { name: 'Budget categories' });
    expect(ref.current).toBe(list);
    expect(list).toHaveClass('divide-y', 'border', 'bg-card', 'sm:hidden');
    expect(list).toContainElement(screen.getByRole('listitem'));
  });
});
