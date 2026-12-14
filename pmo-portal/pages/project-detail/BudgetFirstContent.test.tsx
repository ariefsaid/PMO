import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { BudgetFirstContentProvider } from './BudgetFirstContent';
import { useBudgetFirstContent } from './BudgetFirstContentContext';

function Page() {
  const { ready, markReady } = useBudgetFirstContent();
  return <button onClick={markReady}>{ready ? 'Secondary ready' : 'Budget first'}</button>;
}

it('gates each Budget visit and each project without remounting its children', () => {
  const view = (budget: boolean, projectId: string) => <BudgetFirstContentProvider budget={budget} projectId={projectId}><Page /></BudgetFirstContentProvider>;
  const { rerender } = render(view(false, 'p1'));
  const button = screen.getByRole('button');
  rerender(view(true, 'p1'));
  expect(screen.getByRole('button', { name: 'Budget first' })).toBe(button);
  fireEvent.click(button);
  expect(button).toHaveTextContent('Secondary ready');
  rerender(view(true, 'p2'));
  expect(button).toHaveTextContent('Budget first');
  fireEvent.click(button);
  rerender(view(false, 'p2'));
  rerender(view(true, 'p2'));
  expect(button).toHaveTextContent('Budget first');
});
