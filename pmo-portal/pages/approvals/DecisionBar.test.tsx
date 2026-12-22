import React, { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DecisionBar, DecisionBarProvider } from '@/src/components/blocks/DecisionBar';

it('places the selected item actions in the shared target and replaces them on selection', () => {
  const Harness = ({ name }: { name: string }) => {
    const [target, setTarget] = useState<HTMLDivElement | null>(null);
    return <DecisionBarProvider target={target}>
      <section aria-label="Evidence"><DecisionBar><button>{name}</button></DecisionBar></section>
      <div ref={setTarget} role="region" aria-label="Decision bar" />
    </DecisionBarProvider>;
  };
  const view = render(<Harness name="Approve first" />);
  const bar = screen.getByRole('region', { name: 'Decision bar' });
  expect(within(bar).getByRole('button', { name: 'Approve first' })).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: 'Evidence' })).queryByRole('button')).toBeNull();
  view.rerender(<Harness name="Approve second" />);
  expect(within(bar).getByRole('button', { name: 'Approve second' })).toBeInTheDocument();
  expect(within(bar).queryByRole('button', { name: 'Approve first' })).toBeNull();
});

it('keeps its actions in place when there is no queue provider', () => {
  render(<DecisionBar><button>Approve</button></DecisionBar>);
  expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
});

it('disables existing actions while their source evidence is unavailable', () => {
  const Harness = () => {
    const [target, setTarget] = useState<HTMLDivElement | null>(null);
    return <DecisionBarProvider target={target} blocked><DecisionBar><button>Approve</button></DecisionBar><div ref={setTarget} /></DecisionBarProvider>;
  };
  render(<Harness />);
  expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
});

it('shares the full width between the actions on a phone', () => {
  render(<DecisionBarProvider target={document.body}><DecisionBar><button>A</button></DecisionBar></DecisionBarProvider>);
  expect(screen.getByRole('button', { name: 'A' }).closest('fieldset')?.className).toMatch(/max-sm:\[&_button\]:flex-1/);
});
