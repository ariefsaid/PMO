import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TableFrame } from '../TableFrame';

describe('TableFrame', () => {
  it('retains the content, accessible attributes and ref of a seamed list frame', () => {
    const ref = React.createRef<HTMLDivElement>();
    render(<TableFrame ref={ref} data-testid="document-rows" clip><button>Open record</button></TableFrame>);
    expect(ref.current).toBe(screen.getByTestId('document-rows'));
    expect(screen.getByTestId('document-rows')).toContainElement(screen.getByRole('button', { name: 'Open record' }));
    expect(screen.getByTestId('document-rows')).toHaveClass('rounded-b-lg', 'border', 'overflow-hidden');
  });
});
