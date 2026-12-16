import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CrewPicker } from './CrewPersonPickers';

const savedCrew = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', code: 'CR-1', name: 'Pipe crew' };

describe('CrewPicker selected crew read state', () => {
  it('reports a failed read of the selected crew, retries, and restores the same selection', async () => {
    const user = userEvent.setup();
    const retry = vi.fn();
    const onChange = vi.fn();
    const props = { value: savedCrew.id, onChange };
    const pending = { pending: true, error: false, retry };
    const { rerender } = render(<CrewPicker {...props} crews={[]} read={pending} />);
    const picker = screen.getByRole('combobox', { name: 'Crew' });
    expect(picker).toHaveTextContent('Loading crew…');

    rerender(<CrewPicker {...props} crews={[]} read={{ pending: false, error: true, retry }} />);
    expect(picker).toHaveTextContent('Saved crew (could not load details)');
    await user.click(picker);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByRole('combobox', { name: /^Search /i })).toHaveFocus();

    rerender(<CrewPicker {...props} crews={[]} read={pending} />);
    expect(picker).toHaveTextContent('Loading crew…');
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    rerender(<CrewPicker {...props} crews={[savedCrew]} read={{ pending: false, error: false, retry }} />);
    expect(picker).toHaveTextContent('CR-1 · Pipe crew');
    expect(await screen.findByRole('option', { name: 'CR-1 · Pipe crew' })).toHaveAttribute('aria-selected', 'true');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps the loaded crew during refresh and distinguishes an unread crew from a settled missing crew', () => {
    const retry = vi.fn();
    const onChange = vi.fn();
    const props = { value: savedCrew.id, onChange };
    const failed = { pending: false, error: true, retry };
    const { rerender } = render(<CrewPicker {...props} crews={[savedCrew]} read={{ pending: true, error: false, retry }} />);
    const picker = screen.getByRole('combobox', { name: 'Crew' });
    expect(picker).toHaveTextContent('CR-1 · Pipe crew');
    rerender(<CrewPicker {...props} crews={[savedCrew]} read={failed} />);
    expect(picker).toHaveTextContent('CR-1 · Pipe crew');
    rerender(<CrewPicker {...props} crews={[]} read={{ ...failed, pending: true }} />);
    expect(picker).toHaveTextContent('Saved crew (could not load details)');
    rerender(<CrewPicker {...props} crews={[]} read={{ pending: false, error: false, retry }} />);
    expect(picker).toHaveTextContent('Saved crew (no longer on the list)');
    expect(onChange).not.toHaveBeenCalled();
  });
});
