import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { KPITile } from '../KPITile';

const Where = () => <output data-testid="where">{useLocation().pathname}</output>;

describe('KPITile in-page target (#3585)', () => {
  it('a "#id" target moves focus to that part of the page and keeps the route', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <KPITile tone="amber" label="Left to bill" value="$20.6M" to="#left-to-bill" linkLabel="Left to bill, by project below" />
        <section id="left-to-bill" tabIndex={-1}>By project</section>
        <Where />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('link', { name: 'Left to bill, by project below' }));
    expect(document.activeElement).toBe(document.getElementById('left-to-bill'));
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/);
  });

  it('a route target is unchanged: it navigates', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <KPITile tone="green" label="Collected" value="$8.3M" to="/finance/receivables" />
        <Where />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('link', { name: 'Collected' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/finance/receivables');
  });
});
