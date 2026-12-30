import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { KPIRow, KPITile } from '../KPITile';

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

describe('#2431 dashboard tiles side by side on a phone', () => {
  const LINES = ['max-[639px]:row-span-3', 'max-[639px]:grid', 'max-[639px]:grid-rows-subgrid'];
  const row = (count: number) => render(
    <MemoryRouter>
      <KPIRow panelInset dashboardCount={count} className="max-[639px]:grid-cols-2">
        <KPITile testId="wraps" tone="blue" icon="doc" label="Contract on hand" sublabel="excl. tax" value="$33.1M" caption="7 contracts" to="/projects" />
        {count > 1 && <KPITile testId="plain" tone="violet" icon="invoices" label="Invoiced" value="$9.49M" caption="Year to date" />}
        {count > 1 && <KPITile testId="failed" tone="green" icon="payments" label="Collected" value={null} caption="Year to date" error onRetry={() => undefined} />}
      </KPIRow>
    </MemoryRouter>,
  );

  it('label, figure and caption sit on lines the row shares, so a wrapped label never drops its figure', () => {
    const { getByTestId, container } = row(3);
    for (const id of ['wraps', 'plain', 'failed']) expect(getByTestId(id)).toHaveClass(...LINES);
    // The drillable tile draws its content in one wrapper, which passes the shared lines on.
    expect(container.querySelector('[data-testid="wraps"] [data-kpi-figure]')?.parentElement).toHaveClass(...LINES);
  });

  it('a tile alone in its row keeps its own column', () => {
    const { getByTestId } = row(1);
    expect(getByTestId('wraps').className).not.toContain('subgrid');
  });
});
