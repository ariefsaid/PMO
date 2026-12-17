import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProcurementStageBand } from './ProcurementBlock';

describe('ProcurementStageBand', () => {
  it('lays six figures out 3 and 3, never 5 and 1 beside an empty cell', () => {
    render(<ProcurementStageBand label="Summary">{['Request', 'Order', 'Receive', 'Pay', 'Unpaid', 'Ordered'].map((name) => <div key={name}>{name}</div>)}</ProcurementStageBand>);
    const band = screen.getByLabelText('Summary').querySelector('[data-figure-band]') as HTMLElement;
    expect(band.style.getPropertyValue('--band-cols')).toBe('3');
    expect(band.className).not.toContain('auto-fit');
  });
  it('lets the last of five figures take the two columns left on its row', () => {
    render(<ProcurementStageBand label="Summary">{['Request', 'Order', 'Receive', 'Pay', 'Ordered'].map((name) => <div key={name}>{name}</div>)}</ProcurementStageBand>);
    const band = screen.getByLabelText('Summary').querySelector('[data-figure-band]') as HTMLElement;
    expect(band.style.getPropertyValue('--band-cols')).toBe('3');
    expect(band.style.getPropertyValue('--band-last')).toBe('2');
  });
});
