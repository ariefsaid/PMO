import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { KPITile } from '../KPITile';

describe('KPITile compact (the approved dashboard card)', () => {
  it('puts the trend beside the value and drops the footer rule, so the card keeps the picture height', () => {
    const { container } = render(<KPITile compact tone="violet" label="Invoiced" value="$96M" caption="This quarter" trend={[1, 2, 3]} />);
    const figure = container.querySelector('[data-kpi-figure]') as HTMLElement;
    const svg = figure.querySelector('svg') as SVGElement;
    expect(svg.getAttribute('class')).toContain('w-16');
    expect(svg.parentElement).toHaveClass('flex');
    expect(svg.parentElement).toContainElement(figure.querySelector('div') as HTMLElement);
    expect(container.querySelector('[data-kpi-footer]')?.className).not.toContain('border-t');
  });

  it('keeps the stacked trend and the footer rule by default', () => {
    const { container } = render(<KPITile tone="violet" label="Invoiced" value="$96M" caption="This quarter" trend={[1, 2, 3]} />);
    expect(container.querySelector('[data-kpi-figure] svg')?.getAttribute('class')).toContain('w-full');
    expect(container.querySelector('[data-kpi-footer]')?.className).toContain('border-t');
  });
});
