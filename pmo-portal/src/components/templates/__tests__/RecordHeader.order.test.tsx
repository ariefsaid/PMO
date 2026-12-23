import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { RecordHeader } from '../RecordHeader';
import { RecordHolderLine } from '../RecordHolderLine';
import { StatusPill } from '@/src/components/blocks/StatusPill';

describe('RecordHeader key facts', () => {
  it('shows a basis caption under a value', () => {
    render(<RecordHeader name="WO" status="Draft" stats={[{ label: 'Complete', value: '62%', caption: 'By contract value' }]} />);
    const fact = screen.getByText('Complete').parentElement!;
    expect(within(fact).getByText('62%')).toBeInTheDocument();
    expect(within(fact).getByText('By contract value')).toBeInTheDocument();
  });

  it('keeps the value and its caption in one block, so the header grid rows hold two children per fact', () => {
    render(<RecordHeader name="WO" status="Draft" stats={[{ label: 'Complete', value: '62%', caption: 'By contract value' }]} />);
    expect(screen.getByText('Complete').parentElement!.children).toHaveLength(2);
  });

  it('keeps a loading fact in its place as a skeleton while the other facts show', () => {
    render(<RecordHeader name="WO" status="Draft" stats={[
      { label: 'Client', value: 'PHR' },
      { label: 'Complete', value: null, state: 'loading' },
    ]} />);
    expect(screen.getByText('Client')).toBeInTheDocument();
    const fact = screen.getByText('Complete').parentElement!;
    expect(within(fact).getByRole('status')).toHaveTextContent('Loading');
    expect(within(fact).queryByText(/\d/)).not.toBeInTheDocument();
  });

  it('takes the value slot for a failed fact and retries that fact only', async () => {
    const onRetry = vi.fn();
    render(<RecordHeader name="WO" status="Draft" stats={[
      { label: 'Order value', value: 'Rp 1', },
      { label: 'Complete', value: null, state: 'failed', onRetry },
    ]} />);
    expect(screen.getByText('Rp 1')).toBeInTheDocument();
    const fact = screen.getByText('Complete').parentElement!;
    expect(within(fact).getByText('Could not load')).toBeInTheDocument();
    await userEvent.click(within(fact).getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('draws a failed fact with the red warning icon and a retry icon, as the picture does', () => {
    render(<RecordHeader name="WO" status="Draft" stats={[{ label: 'Complete', value: null, state: 'failed', onRetry: vi.fn() }]} />);
    const fact = screen.getByText('Complete').parentElement!;
    expect(fact.querySelector('svg.text-destructive')).not.toBeNull();
    expect(within(fact).getByRole('button', { name: 'Retry' }).querySelector('svg')).not.toBeNull();
  });

  it('draws an unknown fact as a dash with its caption, not a zero', () => {
    render(<RecordHeader name="WO" status="Draft" stats={[{ label: 'Complete', value: null, state: 'unknown' }]} />);
    const fact = screen.getByText('Complete').parentElement!;
    expect(within(fact).getByText('—')).toBeInTheDocument();
    expect(within(fact).getByText('Not yet known')).toBeInTheDocument();
  });

  it('does not draw a hidden fact and names it once in one line with the fix', () => {
    render(<RecordHeader name="WO" status="Draft" hiddenFix="Ask an administrator for access" stats={[
      { label: 'Client', value: 'PHR' },
      { label: 'Order value', value: null, state: 'hidden' },
    ]} />);
    expect(screen.queryByText('Order value', { selector: 'div.text-xs' })).not.toBeInTheDocument();
    const line = screen.getByTestId('record-header-hidden-line');
    expect(line).toHaveTextContent('1 figure hidden for your role: Order value');
    expect(line).toHaveTextContent('Ask an administrator for access');
  });

  it('draws no hidden line when no fact is hidden', () => {
    render(<RecordHeader name="WO" status="Draft" stats={[{ label: 'Client', value: 'PHR' }]} />);
    expect(screen.queryByTestId('record-header-hidden-line')).not.toBeInTheDocument();
  });
});

describe('RecordHeader status pill', () => {
  const longTitle = 'Production Header Line Petani and Kopar Field with a name long enough to take two lines on a phone';
  const longestIdLabel = 'Menunggu persetujuan manajer proyek dan keuangan';

  it('puts the pill on its own line under a two-line title and never cuts it', () => {
    render(<RecordHeader name={longTitle} status={<StatusPill variant="warn">{longestIdLabel}</StatusPill>} menuItems={[{ key: 'x', label: 'Cancel', onSelect: vi.fn() }]} />);
    const pill = screen.getByText(longestIdLabel);
    const slot = pill.closest('[data-slot], span')!.parentElement!;
    const row = screen.getByRole('heading', { name: longTitle }).parentElement!;
    expect(row).toHaveClass('grid');
    expect(screen.getByRole('heading', { name: longTitle })).toHaveClass('col-span-2');
    const statusSlot = [...row.children].find((child) => child.contains(pill))!;
    expect(statusSlot).toHaveClass('col-span-2', 'row-start-3', '[&>*>span]:overflow-visible');
    expect(slot).toBeTruthy();
  });
});

describe('RecordHeader divider', () => {
  it('draws one divider above the held line, and none above the facts', () => {
    const { container } = render(<RecordHeader name="WO" status="Draft" holder={<RecordHolderLine holder="Depy" next="issue." />} stats={[{ label: 'Client', value: 'PHR' }]} />);
    const separators = container.querySelectorAll('[data-slot=separator]');
    expect(separators).toHaveLength(1);
    expect(separators[0].nextElementSibling).toBe(screen.getByTestId('record-holder-line').parentElement!.parentElement);
  });

  it('draws the divider above the facts when there is no held line', () => {
    const { container } = render(<RecordHeader name="WO" status="Draft" stats={[{ label: 'Client', value: 'PHR' }]} />);
    const separators = container.querySelectorAll('[data-slot=separator]');
    expect(separators).toHaveLength(1);
    expect(separators[0].nextElementSibling!.querySelector(':scope > .grid')).not.toBeNull();
  });
});

describe('RecordHolderLine', () => {
  it('shows the holder role in brackets after the name', () => {
    render(<RecordHolderLine holder="Depy Prayoga" role="project manager" next="issue." />);
    expect(screen.getByTestId('record-holder-line')).toHaveTextContent('Held by Depy Prayoga (project manager). Next: issue.');
  });

  it('reads "Held by X. Next: Y." with a History link at the end', async () => {
    const onHistory = vi.fn();
    render(<RecordHolderLine holder="Depy" next="issue the work order." onHistory={onHistory} />);
    const line = screen.getByTestId('record-holder-line');
    expect(line).toHaveTextContent('Held by Depy. Next: issue the work order.');
    await userEvent.click(within(line).getByRole('button', { name: 'History' }));
    expect(onHistory).toHaveBeenCalledTimes(1);
  });

  it('names who can act when the role cannot', () => {
    render(<RecordHolderLine holder="Depy" next="issue the work order." whoCanAct="the project manager or an Admin" />);
    expect(screen.getByTestId('record-holder-line')).toHaveTextContent('Only the project manager or an Admin can do this.');
  });

  it('keeps the next step when the holder cannot be shown', () => {
    render(<RecordHolderLine unavailable="The assigned engineer is not available to show." next="complete checks." />);
    expect(screen.getByTestId('record-holder-line')).toHaveTextContent('The assigned engineer is not available to show. Next: complete checks.');
  });

  it('says no one holds a record with no next step', () => {
    render(<RecordHolderLine />);
    expect(screen.getByTestId('record-holder-line')).toHaveTextContent('Held by no one. No next step.');
  });

  it('keeps its height as a skeleton while loading', () => {
    render(<RecordHolderLine state="loading" />);
    expect(screen.getByRole('status', { name: 'Loading holder' })).toBeInTheDocument();
  });

  it('keeps a retry when the read fails', async () => {
    const onRetry = vi.fn();
    render(<RecordHolderLine state="failed" onRetry={onRetry} />);
    expect(screen.getByText('Could not load who holds this record.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
