import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RecordEmptyState } from './RecordEmptyState';

describe('RecordEmptyState', () => {
  it('keeps the explanation and available action together', () => {
    render(<RecordEmptyState title="Nothing here" description="No records have been reported." action={<button>Open records</button>} />);
    const state = screen.getByTestId('record-empty-state');
    expect(state).toHaveTextContent('Nothing here');
    expect(state).toHaveTextContent('No records have been reported.');
    expect(state).toContainElement(screen.getByRole('button', { name: 'Open records' }));
  });
});
