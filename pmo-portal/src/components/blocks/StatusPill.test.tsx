import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusPill, StatusDotProvider } from './StatusPill';

// A light library badge: its tone is the badge variant's classes (the *-text colours), not inline style.
const pillFor = (label: string) => screen.getByText(label).parentElement!;

describe('StatusPill reads the shared status map', () => {
  it('a returned expense uses the shared amber waiting tone', () => {
    render(<StatusPill record="expense" state="Rejected" />);
    const pill = pillFor('Returned');
    expect(pill.style.color).toBe('');
    expect(pill.className).toContain('bg-hl-badge-warning');
    expect(pill.className).toContain('text-hl-badge-warning-ink');
  });

  it('a terminal cash-float rejection stays red', () => {
    render(<StatusPill record="imprest" state="Rejected" />);
    const pill = pillFor('Rejected');
    expect(pill.className).toContain('text-hl-badge-danger-ink');
    expect(pill.className).toContain('bg-hl-badge-danger');
  });

  it('the same state paints the same on every record type', () => {
    render(<><StatusPill record="expense" state="Paid" /><StatusPill record="procurement" state="Paid" /></>);
    const [aLabel, bLabel] = screen.getAllByText('Paid');
    const a = aLabel.parentElement!;
    const b = bLabel.parentElement!;
    expect(a.className).toBe(b.className);
    expect(a.className).toContain('bg-hl-badge-positive');
  });

  it('an unknown state shows its stored text in grey, not an error', () => {
    render(<StatusPill record="expense" state="Mystery" />);
    expect(pillFor('Mystery').className).toContain('bg-hl-badge-neutral');
  });

  it('children override the words but not the tone', () => {
    render(<StatusPill record="push" state="held">Waiting for finance</StatusPill>);
    expect(pillFor('Waiting for finance').className).toContain('bg-hl-badge-warning');
  });

  it('the legacy variant call still works unchanged', () => {
    render(<StatusPill variant="won">Fine</StatusPill>);
    expect(pillFor('Fine').className).toContain('bg-hl-badge-positive');
  });

  it('overdue is red, like every other exception', () => {
    render(<StatusPill variant="overdue">Late</StatusPill>);
    const pill = pillFor('Late');
    expect(pill.className).toContain('bg-hl-badge-danger');
    expect(pill.className).toContain('text-hl-badge-danger-ink');
  });

  it('a long status name keeps its full text on hover and for assistive tech instead of wrapping', () => {
    render(<StatusPill record="procurement" state="Vendor Quoted" />);
    expect(screen.getByTitle('Supplier quote')).toBeInTheDocument();
  });

  it('draws no dot unless the screen asks for one', () => {
    render(<StatusPill record="salesInvoice" state="Paid" />);
    expect(screen.getByText('Paid').parentElement!.querySelector('[data-slot="status-dot"]')).toBeNull();
  });

  it('shows a small dot before the name when asked, hidden from screen readers, in the pill tone', () => {
    render(<StatusPill record="salesInvoice" state="Paid" dot />);
    const pill = screen.getByText('Paid').parentElement!;
    const dot = pill.querySelector('[data-slot="status-dot"]')!;
    expect(dot).toHaveAttribute('aria-hidden', 'true');
    expect(dot.className).toContain('bg-current');
    expect(pill).toHaveTextContent(/^Paid$/);
  });

  it('shows the dot inside a dot provider (the record header)', () => {
    render(<StatusDotProvider><StatusPill record="salesInvoice" state="Paid" /></StatusDotProvider>);
    expect(screen.getByText('Paid').parentElement!.querySelector('[data-slot="status-dot"]')).not.toBeNull();
  });
});
