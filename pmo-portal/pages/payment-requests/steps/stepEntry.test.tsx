import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StepEntryProvider, useStepEntry, useStepReason } from './stepEntry';

function Panel() {
  useStepEntry('step', 'panel', { reason: 'waiting' });
  return null;
}
function Reader() {
  return <span>{useStepReason('step') ?? 'ready'}</span>;
}
describe('step entry provider', () => {
  it('keeps registrations isolated between providers', () => {
    render(<><StepEntryProvider><Panel /><Reader /></StepEntryProvider><StepEntryProvider><Reader /></StepEntryProvider></>);
    expect(screen.getByText('waiting')).toBeTruthy();
    expect(screen.getByText('ready')).toBeTruthy();
  });
});

it('collects the latest panel values in registration order', async () => {
  const order: string[] = [];
  let store: ReturnType<typeof import('./stepEntry').useStepStore>;
  const { useStepStore } = await import('./stepEntry');
  function Controls() { store = useStepStore(); return null; }
  function Entry({ id, value }: { id: string; value: string }) {
    useStepEntry('step', id, { reason: null, before: async () => { order.push(value); }, input: () => ({ comment: value }) });
    return null;
  }
  const view = render(<StepEntryProvider><Controls /><Entry id="a" value="old" /><Entry id="b" value="second" /></StepEntryProvider>);
  view.rerender(<StepEntryProvider><Controls /><Entry id="a" value="new" /><Entry id="b" value="second" /></StepEntryProvider>);
  expect(await store!.collectStepEntries('step')).toEqual({ comment: 'second' });
  expect(order).toEqual(['new', 'second']);
});
