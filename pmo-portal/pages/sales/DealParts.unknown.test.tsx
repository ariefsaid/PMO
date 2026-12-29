import { describe, expect, it, vi } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { DealActionsZone, DealFigures } from './DealParts';
import type { DealActions } from './useDealActions';

const deal = () => ({
  project: { id: 'p1', status: 'Leads', currency: 'USD', contract_value: null, pm: null },
  cached: { contract_value: null, go_probability: null, win_probability: null, get_probability: 0.25 },
  pipelinePending: false, pipelineError: false, canEditProbability: false, canSeeMoney: true,
  isTerminal: false, canTransition: true, showWonPanel: true, canWin: true,
  probError: {}, headingRef: { current: null }, today: '2026-11-12',
} as unknown as DealActions);

const figure = (name: string) => within(screen.getByText(name).parentElement as HTMLElement);

describe('unrecorded deal figures', () => {
  it('F10 shows an unknown value rather than zero', () => {
    render(<DealFigures d={deal()} />);
    expect(figure('Estimated value').getByText('—')).toBeInTheDocument();
  });
  it('QA PMO-012 offers to enter or edit the estimate only to a person who may change it', () => {
    const edit = vi.fn();
    const { rerender } = render(<DealFigures d={deal()} onEditValue={edit} />);
    expect(figure('Estimated value').getByText('Not entered')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enter estimate' }));
    expect(edit).toHaveBeenCalledTimes(1);
    const filled = deal();
    rerender(<DealFigures d={{ ...filled, project: { ...filled.project, contract_value: 900 } } as DealActions} onEditValue={edit} />);
    expect(screen.getByRole('button', { name: 'Edit value' })).toBeInTheDocument();
    rerender(<DealFigures d={{ ...filled, project: { ...filled.project, contract_value: 900 } } as DealActions} />);
    expect(screen.queryByRole('button', { name: 'Edit value' })).not.toBeInTheDocument();
  });
  it('F11 shows an unknown booking amount rather than zero', () => {
    render(<DealActionsZone d={deal()} />);
    expect(screen.getByText(/Booking/)).toHaveTextContent('—');
  });
  it('keeps the contract reference error associated and clears it when edited', () => {
    const setContractRef = vi.fn();
    const setRefError = vi.fn();
    render(<DealActionsZone d={{ ...deal(), contractRef: 'old', refError: 'Enter a reference', setContractRef, setRefError } as DealActions} />);
    const input = screen.getByLabelText('Customer contract reference');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter a reference');
    fireEvent.change(input, { target: { value: 'new' } });
    expect(setContractRef).toHaveBeenCalledWith('new');
    expect(setRefError).toHaveBeenCalledWith(null);
  });
  it('F13 shows an unknown go probability rather than zero', () => {
    render(<DealFigures d={deal()} />);
    expect(figure('% Go').getByText('—')).toBeInTheDocument();
  });

  it('F14 keeps both probability estimates editable and saves each on blur', () => {
    const saveProbability = vi.fn(async (event: { preventDefault(): void }) => { event.preventDefault(); });
    const d = {
      ...deal(),
      canEditProbability: true,
      goInput: '80',
      getInput: '40',
      saveProbability,
      setGoInput: () => {},
      setGetInput: () => {},
      saving: null,
    } as DealActions;
    render(<DealFigures d={d} />);
    const goInput = screen.getByLabelText('Chance the project proceeds (%)');
    const getInput = screen.getByLabelText('Chance we win if the client proceeds (%)');
    expect(goInput).toBeEnabled();
    expect(getInput).toBeEnabled();
    fireEvent.blur(goInput);
    expect(saveProbability).toHaveBeenCalledWith(expect.anything(), 'go', true);
    fireEvent.blur(getInput);
    expect(saveProbability).toHaveBeenCalledWith(expect.anything(), 'get', true);
    expect(saveProbability).toHaveBeenCalledTimes(2);
  });

  it('checks an emptied chance on blur even when the saved chance is 0', () => {
    const saveProbability = vi.fn(async (event: { preventDefault(): void }) => { event.preventDefault(); });
    const d = { ...deal(), cached: { go_probability: 0, get_probability: 0.25 }, canEditProbability: true, goInput: '', getInput: '25', saveProbability, setGoInput: () => {}, setGetInput: () => {}, saving: null } as unknown as DealActions;
    render(<DealFigures d={d} />);
    fireEvent.blur(screen.getByLabelText('Chance the project proceeds (%)'));
    expect(saveProbability).toHaveBeenCalledWith(expect.anything(), 'go', true);
  });

  it('shows a value and a weighted value under one unit exactly, never as zero (#2199)', () => {
    const base = deal();
    const d = {
      ...base,
      project: { ...base.project, contract_value: 0.5 },
      cached: { contract_value: 0.5, go_probability: 0.5, get_probability: 1 },
    } as unknown as DealActions;
    render(<><DealFigures d={d} /><DealActionsZone d={d} /></>);
    expect(figure('Estimated value').getByText('$0.50')).toBeInTheDocument();
    expect(figure('Weighted').getByText('$0.25')).toBeInTheDocument();
    expect(screen.getByText(/Booking/)).toHaveTextContent('$0.50');
  });
});
