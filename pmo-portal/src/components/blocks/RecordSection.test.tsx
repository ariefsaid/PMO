import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RecordSection } from './RecordSection';

describe('RecordSection', () => {
  it('shows its title as an h2 heading', () => {
    render(<RecordSection title="Lines">body</RecordSection>);
    expect(screen.getByRole('heading', { level: 2, name: 'Lines' })).toBeInTheDocument();
  });

  it('puts the actions beside the heading without changing its accessible name', () => {
    render(<RecordSection title="Receipts" actions={<button>Attach</button>}>body</RecordSection>);
    expect(screen.getByRole('heading', { name: 'Receipts' })).toBeInTheDocument();
    expect(screen.getByTestId('record-section-actions')).toContainElement(screen.getByRole('button', { name: 'Attach' }));
  });

  it('renders no action slot when none is given', () => {
    render(<RecordSection title="Plain">x</RecordSection>);
    expect(screen.queryByTestId('record-section-actions')).toBeNull();
  });
});
