import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

const decide = vi.hoisted(() => vi.fn());
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-me', org_id: 'o' } }) }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  paymentRequestKeys: { all: () => ['payment-requests', 'o'] },
  usePaymentRequestMutations: () => ({ decide: { mutateAsync: decide } }),
}));
import { StepActions } from './StepActions';
import { StepEntryProvider, useStepEntry, useStepReason } from './stepEntry';
import { StepRefusal } from './StepRefusal';
import { detailOf, step } from './testDetail';
import { draw } from './testWrap';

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

it('keeps a refusal while the page loads again, and drops it when the decision buttons close', async () => {
  const refused = 'This request changed while you read it';
  const read = () => detailOf({ steps: [step('documents', 'waiting')], may: { decide_step_id: 's-documents' } });
  let load: (next: ReturnType<typeof read>) => void = () => {};
  let show: (open: boolean) => void = () => {};
  function Page() {
    const [detail, setDetail] = useState(read);
    const [buttons, setButtons] = useState(true);
    load = setDetail;
    show = setButtons;
    return <><StepRefusal detail={detail} />{buttons && <StepActions detail={detail} />}</>;
  }
  decide.mockRejectedValue(Object.assign(new Error('PR_CHANGED: refused'), { code: '23514' }));
  draw(<Page />);
  await userEvent.click(screen.getByRole('button', { name: 'Documents complete' }));
  expect(await screen.findByText(refused)).toBeInTheDocument();
  act(() => load(read()));
  expect(screen.getByText(refused)).toBeInTheDocument();
  act(() => show(false));
  expect(screen.queryByText(refused)).not.toBeInTheDocument();
  act(() => show(true));
  expect(screen.queryByText(refused)).not.toBeInTheDocument();
});
