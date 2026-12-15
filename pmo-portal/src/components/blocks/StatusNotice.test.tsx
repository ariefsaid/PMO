import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusNotice } from './StatusNotice';

describe('StatusNotice', () => {
  it('keeps recovery controls in the foreground', () => {
    render(<StatusNotice tone="neutral" foreground><button>Retry</button></StatusNotice>);
    expect(screen.getByRole('button', { name: 'Retry' }).parentElement).toHaveClass('text-foreground');
  });

  it('keeps a compact warning and its recovery controls together', () => {
    render(<StatusNotice tone="warning" density="tight" role="status"><p>Quantities are kept.</p><button>Retry</button></StatusNotice>);
    const notice = screen.getByRole('status');
    expect(notice).toHaveClass('p-2', 'gap-1.5');
    expect(notice).toContainElement(screen.getByRole('button', { name: 'Retry' }));
  });

  it('keeps an icon and status message together in a row', () => {
    render(<StatusNotice tone="neutral" density="roomy" layout="row" role="status"><span aria-hidden>•</span>Checking access</StatusNotice>);
    expect(screen.getByRole('status')).toHaveClass('flex-row', 'items-start', 'gap-2.5');
    expect(screen.getByRole('status')).toHaveTextContent('Checking access');
  });

  it('keeps the requested announcement role and a focusable validation summary', () => {
    const ref = React.createRef<HTMLDivElement>();
    render(<StatusNotice ref={ref} tone="error" role="alert" tabIndex={-1}>Review the values</StatusNotice>);
    const notice = screen.getByRole('alert');
    expect(notice).toHaveTextContent('Review the values');
    ref.current?.focus();
    expect(notice).toHaveFocus();
  });

  it('keeps nested recovery actions accessible', () => {
    render(<StatusNotice tone="warning" role="status">Needs attention <button>Retry</button></StatusNotice>);
    expect(screen.getByRole('status')).toContainElement(screen.getByRole('button', { name: 'Retry' }));
  });

  it('offers the same subdued error frame for multi-line failures', () => {
    render(<StatusNotice tone="error" subtle role="alert" data-testid="save-failure"><p>Save failed</p><p>Try again.</p></StatusNotice>);
    const notice = screen.getByTestId('save-failure');
    expect(notice).toHaveAttribute('role', 'alert');
    expect(notice).toHaveTextContent('Save failed');
    expect(notice).toHaveTextContent('Try again.');
    expect(notice).toHaveClass('border-destructive/25', 'bg-destructive/[0.04]');
  });


  it('keeps a warning recovery action in the natural text flow', () => {
    render(<StatusNotice tone="warning" flow role="alert"><p>Review the current data.</p><button>Review</button></StatusNotice>);
    const notice = screen.getByRole('alert');
    expect(notice).toHaveClass('block', 'overflow-visible');
    expect(notice).toContainElement(screen.getByRole('button', { name: 'Review' }));
  });

  it('keeps a warning title and its explanation in one announcement', () => {
    render(<StatusNotice tone="warning" flow role="status"><b>Payment is held.</b> Review the receipt.</StatusNotice>);
    expect(screen.getByRole('status')).toHaveTextContent('Payment is held. Review the receipt.');
  });

  it('keeps warning details and a correction action in one status', () => {
    render(<StatusNotice tone="warning" flow role="status"><p>Review bills</p><ul><li>Bill 1</li></ul><button>Attribute lines</button></StatusNotice>);
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('Bill 1');
    expect(notice).toContainElement(screen.getByRole('button', { name: 'Attribute lines' }));
  });

  it('offers a plain result surface with an accessible link', () => {
    render(<StatusNotice tone="plain" flow role="status">Added to <a href="/purchase/1">purchase</a></StatusNotice>);
    const notice = screen.getByRole('status');
    expect(notice).toHaveClass('bg-card', 'text-foreground');
    expect(notice).toContainElement(screen.getByRole('link', { name: 'purchase' }));
  });

  it('keeps a plain inset announcement and its role together', () => {
    render(<StatusNotice tone="plain" density="inset" flow role="note">Another person posts this count.</StatusNotice>);
    const notice = screen.getByRole('note');
    expect(notice).toHaveClass('rounded-lg', 'p-3', 'bg-card');
    expect(notice).toHaveTextContent('Another person posts this count.');
  });

  it('supports a roomy warning with a retry action and a clear announcement', () => {
    render(<StatusNotice tone="warning" density="roomy" role="status"><span>Calendar incomplete</span><button>Retry</button></StatusNotice>);
    const notice = screen.getByRole('status');
    expect(notice).toHaveClass('rounded-lg', 'px-3.5', 'py-3');
    expect(notice).toContainElement(screen.getByRole('button', { name: 'Retry' }));
  });

  it('keeps an inline error recovery control in its status region', () => {
    render(<StatusNotice tone="error" role="status" aria-label="Unavailable" className="flex-row"><span>Unavailable</span><button>Retry</button></StatusNotice>);
    expect(screen.getByRole('status', { name: 'Unavailable' })).toContainElement(screen.getByRole('button', { name: 'Retry' }));
  });

});
