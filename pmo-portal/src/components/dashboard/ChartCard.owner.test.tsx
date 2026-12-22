import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChartCard } from './charts';

describe('ChartCard: a failed read is recovered where it failed', () => {
  it('the failed cell says what failed once and Retry re-runs its read', () => {
    const retry = vi.fn();
    render(
      <ChartCard title="Owed by clients, by age" error={{ title: 'Overdue invoices could not be loaded.', retry }} skeleton={{ shape: 'bars', rows: 4 }}>
        <div>chart</div>
      </ChartCard>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Overdue invoices could not be loaded.');
    expect(screen.queryByText('chart')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('the owning cell keeps the one error with its Retry', () => {
    render(
      <ChartCard title="Invoiced" error={{ title: 'The invoiced trend could not be loaded.', retry: vi.fn() }}>
        <div>chart</div>
      </ChartCard>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('The invoiced trend could not be loaded.');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
