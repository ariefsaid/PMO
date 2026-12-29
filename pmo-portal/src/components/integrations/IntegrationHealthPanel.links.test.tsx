import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { IntegrationHealthPanel } from './IntegrationHealthPanel';

const Where = () => <span data-testid="where">{useLocation().pathname}</span>;
const t = (_key: string, def: string, options?: Record<string, string | number>) =>
  def.replace(/\{\{(\w+)\}\}/g, (_m, k) => String(options?.[k] ?? ''));

describe('AC-2077 integration health links are router links', () => {
  it('following Review connected records changes the route in place (no document reload)', () => {
    const state = { kind: 'available', health: { tier: 'erpnext', status: 'active', connected_by: 'u1', connected_at: '2026-01-01T00:00:00Z', last_sync: null, state_counts: { pending: 0, failed: 0, quarantined: 0, held: 0 } } } as never;
    render(
      <MemoryRouter initialEntries={['/administration/integrations']}>
        <IntegrationHealthPanel state={state} onRetry={vi.fn()} t={t} />
        <Where />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'Review connected records' });
    expect(link).toHaveAttribute('href', '/companies');
    const proceeded = fireEvent.click(link);
    // A router link cancels the browser's own navigation (a plain anchor would not).
    expect(proceeded).toBe(false);
    expect(screen.getByTestId('where')).toHaveTextContent('/companies');
  });
});

describe('#2087 the health read announces its result once', () => {
  const show = (state: unknown) => render(<MemoryRouter><IntegrationHealthPanel state={state as never} onRetry={vi.fn()} t={t} /></MemoryRouter>);

  it('stays quiet while it is checking', () => {
    show({ kind: 'loading' });
    expect(screen.getByText('Checking outbound work status…')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
  it('announces a failed read', () => {
    show({ kind: 'unavailable' });
    expect(screen.getByRole('status')).toHaveTextContent('Outbound work status unavailable');
  });
  it('announces the counts from one region, however many need attention', () => {
    show({ kind: 'available', health: { tier: 'erpnext', state_counts: { pending: 2, failed: 1, quarantined: 3, held: 4 } } });
    const region = screen.getByRole('status');
    for (const words of ['2 updates waiting to send', '1 failed update needs attention', '3 quarantined updates need attention', '4 held updates need attention']) {
      expect(region).toHaveTextContent(words);
    }
  });
});
