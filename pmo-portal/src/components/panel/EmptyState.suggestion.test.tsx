import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgentContextContext } from '@/src/lib/agent/context/agentContextInternal';
import { EXAMPLE_QUESTIONS } from './emptyState.constants';
import { EmptyState } from './EmptyState';
import { SUGGESTION_CHIPS } from './suggestionChips.constants';
import { BahasaProvider } from '@/test/bahasa';

function renderWithEntity(entity?: { type: string; id: string; label: string }, onPick = vi.fn()) {
  return {
    onPick,
    ...render(
      <AgentContextContext.Provider
        value={{
          getContext: () => (entity ? { entity, route: '/test' } : { route: '/test' }),
          setEntity: vi.fn(),
          setSelection: vi.fn(),
        }}
      >
        <EmptyState onPick={onPick} />
      </AgentContextContext.Provider>,
    ),
  };
}

describe('EmptyState route-aware suggestions', () => {
  it('AC-ACG-039 entity route suggestions invoke the send callback when selected', async () => {
    const { onPick } = renderWithEntity({ type: 'project', id: 'p-1', label: 'Alpha' });

    const prompt = SUGGESTION_CHIPS.project[0];
    expect(screen.getByRole('button', { name: prompt })).toBeInTheDocument();
    for (const label of SUGGESTION_CHIPS.project) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: prompt }));
    expect(onPick).toHaveBeenCalledWith(prompt);
    expect(screen.getByText('I can find and read your data, draft requests, and submit them after you confirm.')).toBeInTheDocument();
    expect(screen.queryByText('Answers are read-only for now.')).not.toBeInTheDocument();
  });

  it('AC-AT2-009 falls back to generic examples when no entity is present', () => {
    renderWithEntity(undefined);

    expect(screen.getByRole('button', { name: EXAMPLE_QUESTIONS[0] })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SUGGESTION_CHIPS.project[0] })).not.toBeInTheDocument();
  });

  it('AC-AT2-010 suggestion chip text is static, no model call', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    renderWithEntity({ type: 'company', id: 'c-1', label: 'Acme' });

    for (const label of SUGGESTION_CHIPS.company) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe('EmptyState Bahasa copy (D-037)', () => {
  it('localizes the empty-state explanation and suggestion chips while keeping chip selection functional', () => {
    const onPick = vi.fn();
    render(
      <BahasaProvider>
        <AgentContextContext.Provider
          value={{
            getContext: () => ({ entity: { type: 'project', id: 'p-1', label: 'Alpha' }, route: '/test' }),
            setEntity: vi.fn(),
            setSelection: vi.fn(),
          }}
        >
          <EmptyState onPick={onPick} />
        </AgentContextContext.Provider>
      </BahasaProvider>,
    );

    expect(screen.queryByRole('heading', { name: 'Tanya asisten Anda' })).not.toBeInTheDocument();
    expect(screen.getByText('Saya hanya dapat melihat data yang dapat Anda lihat.')).toBeInTheDocument();
    expect(screen.getByText('Saya dapat mencari dan membaca data, menyiapkan draf permintaan, dan mengirimkannya setelah Anda menyetujui.')).toBeInTheDocument();
    expect(screen.queryByText('Untuk saat ini, jawaban hanya dapat dibaca.')).not.toBeInTheDocument();
    const prompt = 'Ringkas status proyek ini.';
    fireEvent.click(screen.getByRole('button', { name: prompt }));
    expect(onPick).toHaveBeenCalledWith(prompt);
  });
});
