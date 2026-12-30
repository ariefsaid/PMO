import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { CreateShell } from './CreateShell';

describe('CreateShell (#2447)', () => {
  it('shows one page title with its action beside it, above the panels', () => {
    render(<CreateShell backLabel="Procurement" onBack={vi.fn()} title="New procurement" action={<button type="button">Change type</button>}><p>Panel</p></CreateShell>);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const header = screen.getByTestId('page-header');
    expect(within(header).getByRole('heading', { level: 1, name: 'New procurement' })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Change type' })).toBeInTheDocument();
    expect(header.compareDocumentPosition(screen.getByText('Panel')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('has one back link, shown only where the top bar is narrow, and it leaves', () => {
    const onBack = vi.fn();
    render(<CreateShell backLabel="Projects" onBack={onBack} title="New project">x</CreateShell>);
    const back = screen.getByRole('button', { name: 'Back to Projects' });
    expect(back.parentElement).toHaveClass('hidden', 'max-[1100px]:flex');
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('hangs the action over the title row, so a tall button does not move the title', () => {
    render(<CreateShell backLabel="Procurement" onBack={vi.fn()} title="New procurement" action={<button type="button">Change type</button>}>x</CreateShell>);
    expect(screen.getByRole('button', { name: 'Change type' }).parentElement).toHaveClass('-my-2');
  });

  it('draws no title row for a step that has its own heading', () => {
    render(<CreateShell backLabel="Procurement" onBack={vi.fn()}>x</CreateShell>);
    expect(screen.queryByTestId('page-header')).not.toBeInTheDocument();
  });
});
