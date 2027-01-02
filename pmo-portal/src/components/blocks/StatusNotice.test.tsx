import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Card } from '@/src/components/shadcn/card';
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

  const html = (element: React.ReactElement) => {
    const { container, unmount } = render(element);
    const result = container.innerHTML;
    unmount();
    return result;
  };

  it.each([
    [{ tone: 'warning' }, 'gap-0 rounded-md border px-3 py-2 text-sm ring-0 border-warning/40 bg-warning/12 text-warning-foreground'],
    [{ tone: 'plain', density: 'inset', flow: true }, 'gap-0 border px-3 py-2 ring-0 overflow-visible rounded-lg p-3 text-control border-border bg-card text-foreground block overflow-visible'],
    [{ tone: 'error', subtle: true }, 'gap-0 rounded-md border px-3 py-2 text-sm ring-0 block overflow-visible border-destructive/25 bg-destructive/[0.04] text-destructive-text'],
    [{ tone: 'neutral', density: 'roomy', layout: 'row', foreground: true, className: 'mb-3' }, 'gap-0 border ring-0 overflow-visible rounded-lg px-3.5 py-3 text-control border-border bg-muted/40 text-foreground flex-row items-start gap-2.5 mb-3'],
  ] as const)('draws only the frame and its content without an icon, a title or an end: %j', (props, classes) => {
    const content = <><span aria-hidden>•</span>Checking access<button>Retry</button></>;
    expect(html(<StatusNotice {...props} role="status" aria-label="State" data-testid="frame">{content}</StatusNotice>))
      .toBe(html(<Card className={classes} role="status" aria-label="State" data-testid="frame">{content}</Card>));
  });

  it('puts the icon first, then the title over the text, then the end', () => {
    render(<StatusNotice tone="warning" density="roomy" foreground role="status" icon={<svg data-testid="icon" aria-hidden />} title="Order changed" end={<button>Retry</button>}><p>Read it again.</p></StatusNotice>);
    const notice = screen.getByRole('status');
    const [icon, body, end] = [...notice.children];
    expect(notice.children).toHaveLength(3);
    expect(notice).toHaveClass('flex-row', 'items-start', 'gap-2.5', 'max-sm:flex-wrap');
    expect(icon).toContainElement(screen.getByTestId('icon'));
    expect(icon).toHaveClass('h-lh', 'text-muted-foreground');
    expect([...body.children].map((part) => part.textContent)).toEqual(['Order changed', 'Read it again.']);
    expect(screen.getByText('Order changed')).toHaveClass('font-semibold');
    expect(end).toContainElement(screen.getByRole('button', { name: 'Retry' }));
    expect(notice).not.toHaveAttribute('title');
  });

  it('gives the icon of an error the error colour and does not wrap a notice without an end', () => {
    render(<StatusNotice tone="error" role="alert" icon={<svg aria-hidden />} title="Not saved" />);
    const notice = screen.getByRole('alert');
    expect(notice.firstElementChild).toHaveClass('text-destructive-text');
    expect(notice).not.toHaveClass('max-sm:flex-wrap');
    expect(notice).toHaveTextContent(/^Not saved$/);
  });

  it('puts a title alone above the content of a stacked notice', () => {
    render(<StatusNotice tone="warning" role="status" title="Less budget is left"><p>A higher approver may be needed.</p><button>Retry</button></StatusNotice>);
    const notice = screen.getByRole('status');
    expect([...notice.children].map((part) => part.tagName)).toEqual(['P', 'P', 'BUTTON']);
    expect(notice).not.toHaveClass('flex-row');
    expect(notice.firstElementChild).toHaveClass('font-semibold');
  });
});
