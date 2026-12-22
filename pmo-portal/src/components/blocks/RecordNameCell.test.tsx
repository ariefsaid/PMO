import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { RecordNameCell } from './RecordNameCell';

afterEach(cleanup);

describe('RecordNameCell', () => {
  it('puts the record name before the muted code', () => {
    const { container } = render(<RecordNameCell name="PT Pertamina Hulu Rokan (PHR)" code="RCV-2611270140" />);
    const lines = container.querySelectorAll('span > span');
    expect(lines[0].textContent).toBe('PT Pertamina Hulu Rokan (PHR)');
    expect(lines[1].textContent).toBe('RCV-2611270140');
    expect(screen.getByText('RCV-2611270140').className).toContain('text-muted-foreground');
    expect(screen.getByText('RCV-2611270140').className).toContain('record-id');
  });
  it('shows a dash when the record has no code', () => {
    render(<RecordNameCell name="Klien" code={null} />);
    expect(screen.getByText('—')).toBeTruthy();
  });
  it('keeps the whole name and code in the title for a long value', () => {
    render(<RecordNameCell name="Long client" code="X-1" />);
    expect(screen.getByTitle('Long client')).toBeTruthy();
    expect(screen.getByTitle('X-1')).toBeTruthy();
  });
});
