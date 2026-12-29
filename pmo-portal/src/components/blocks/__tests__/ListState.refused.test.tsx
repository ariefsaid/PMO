import { render, screen } from '@testing-library/react';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { BahasaProvider } from '@/test/bahasa';
import { ListState, type ListStateProps } from '../ListState';

describe('ListState refused (#3845)', () => {
  it('says the role does not see the section, with no Retry and no alert', () => {
    render(<ListState variant="refused" section="Cost and plan" />);
    expect(screen.getByRole('status')).toHaveTextContent('Your role does not see cost and plan. Ask an admin for access.');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says it in Indonesian and keeps an abbreviation as written', () => {
    render(<BahasaProvider><ListState variant="refused" section="BAST" /></BahasaProvider>);
    expect(screen.getByRole('status')).toHaveTextContent('Peran Anda tidak melihat BAST. Minta akses ke admin.');
  });

  it('a fault keeps its Retry', () => {
    render(<ListState variant="error" section="Costs" onRetry={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('a refusal cannot be given a Retry', () => {
    expectTypeOf<{ variant: 'refused'; section: string; onRetry: () => void }>().not.toExtend<ListStateProps>();
    expectTypeOf<{ variant: 'refused'; section: string }>().toExtend<ListStateProps>();
    // @ts-expect-error a refused read has nothing to retry
    const refused: ListStateProps = { variant: 'refused', section: 'Costs', onRetry: () => {} };
    expect(refused.variant).toBe('refused');
  });
});
