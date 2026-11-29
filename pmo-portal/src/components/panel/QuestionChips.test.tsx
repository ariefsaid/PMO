/** Ask-user form tests for the radio, free-text, skip and continue journey. */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { QuestionChips } from './QuestionChips';

const OPTIONS = [{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta' }];

it('AC-ATC-007 renders accessible radio rows, a stepper and a disabled Continue action', () => {
  render(<QuestionChips prompt="Which project?" options={OPTIONS} onAnswer={vi.fn()} stepNumber={2} stepCount={3} />);
  expect(screen.getByRole('region', { name: 'Which project?' })).toHaveAttribute('aria-live', 'polite');
  expect(screen.getByRole('radio', { name: 'Alpha' })).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Beta' })).toBeInTheDocument();
  expect(screen.getByText('2/3')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});

it('omits a one-question stepper and shows the server-provided total for a multi-question flow', () => {
  const { rerender } = render(<QuestionChips prompt="Which project?" options={OPTIONS} onAnswer={vi.fn()} />);
  expect(screen.queryByText(/Question 1 of 1/)).not.toBeInTheDocument();

  rerender(<QuestionChips prompt="Which project?" options={OPTIONS} onAnswer={vi.fn()} stepNumber={1} stepCount={3} />);
  expect(screen.getByText('1/3')).toBeInTheDocument();
});

it('AC-ATC-008 sends the selected answer only when Continue is activated', () => {
  const onAnswer = vi.fn();
  render(<QuestionChips prompt="Which project?" options={OPTIONS} onAnswer={onAnswer} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Alpha' }));
  expect(onAnswer).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(onAnswer).toHaveBeenCalledOnce();
  expect(onAnswer).toHaveBeenCalledWith({ optionId: 'a' });
});

it('lets a user skip the question with an explicit answer', () => {
  const onAnswer = vi.fn();
  render(<QuestionChips prompt="Which project?" options={OPTIONS} onAnswer={onAnswer} />);
  fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
  expect(onAnswer).toHaveBeenCalledWith({ freeText: 'Skip' });
});

it('allowFreeText creates a radio choice and Continue sends its text', () => {
  const onAnswer = vi.fn();
  render(<QuestionChips prompt="Anything else?" options={[]} allowFreeText onAnswer={onAnswer} />);
  const input = screen.getByLabelText(/your answer/i);
  fireEvent.change(input, { target: { value: 'Something specific' } });
  expect(screen.getByRole('radio', { name: 'Something else…' })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(onAnswer).toHaveBeenCalledWith({ freeText: 'Something specific' });
});

it('disabled and resolved states cannot submit an answer', () => {
  const onAnswer = vi.fn();
  const { rerender } = render(<QuestionChips prompt="Which project?" options={OPTIONS} allowFreeText onAnswer={onAnswer} disabled />);
  expect(screen.getByRole('radio', { name: 'Alpha' })).toBeDisabled();
  expect(screen.getByLabelText(/your answer/i)).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Skip' })).toBeDisabled();
  fireEvent.click(screen.getByRole('radio', { name: 'Alpha' }));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
  expect(onAnswer).not.toHaveBeenCalled();

  rerender(<QuestionChips prompt="Which project?" options={OPTIONS} onAnswer={onAnswer} selectedOptionId="b" />);
  expect(screen.getByText(/You answered:/)).toBeInTheDocument();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(screen.getByText('Beta')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument();
});

it('renders a resolved free-text answer without interactive controls', () => {
  render(<QuestionChips prompt="Anything else?" options={[]} allowFreeText onAnswer={vi.fn()} resolvedText="Something specific" />);
  expect(screen.getByText(/something specific/i)).toBeInTheDocument();
  expect(screen.queryByLabelText(/your answer/i)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument();
});
