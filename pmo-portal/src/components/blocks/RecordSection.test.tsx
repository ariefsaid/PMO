import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InsetSection, RecordSection, RecordStack } from './RecordSection';

describe('RecordSection', () => {
  it('keeps a flush tinted inset labelled and its action available', () => {
    render(<InsetSection variant="plain" flush tinted aria-label="Task groups"><button>Expand</button></InsetSection>);
    const panel = screen.getByRole('region', { name: 'Task groups' });
    expect(panel).toHaveClass('rounded-card', 'border', 'bg-surface');
    expect(panel).not.toHaveClass('p-4');
    expect(panel).toContainElement(screen.getByRole('button', { name: 'Expand' }));
  });

  it('keeps a labelled surface and its actions together at either inset size', () => {
    render(<><InsetSection variant="surface" aria-label="Reorder"><button>Set level</button></InsetSection><InsetSection variant="surface" compact role="group" aria-label="Warehouse">Locations</InsetSection></>);
    expect(screen.getByRole('region', { name: 'Reorder' })).toHaveClass('rounded-lg', 'bg-card', 'p-4');
    expect(screen.getByRole('region', { name: 'Reorder' })).toContainElement(screen.getByRole('button', { name: 'Set level' }));
    expect(screen.getByRole('group', { name: 'Warehouse' })).toHaveClass('rounded-lg', 'bg-card', 'p-3');
  });

  it('preserves article alerts within compact surfaced insets', () => {
    render(<InsetSection as="article" variant="surface" compact radius="compact" role="alert">Disputed</InsetSection>);
    const alert = screen.getByRole('alert');
    expect(alert.tagName).toBe('ARTICLE');
    expect(alert).toHaveClass('rounded-md', 'p-3', 'bg-card');
    expect(alert).toHaveTextContent('Disputed');
  });

  it('preserves article semantics for a compact record inset', () => {
    render(<InsetSection as="article" variant="record" data-testid="order"><h3>Order</h3></InsetSection>);
    const article = screen.getByTestId('order');
    expect(article.tagName).toBe('ARTICLE');
    expect(article).toHaveClass('rounded-md', 'border', 'p-4');
  });

  it('keeps a compact editor inset labelled and its controls available', () => {
    render(<InsetSection variant="panel" aria-label="Distribution"><button>Review</button></InsetSection>);
    const inset = screen.getByRole('region', { name: 'Distribution' });
    expect(inset).toHaveClass('rounded-md', 'bg-card', 'p-[var(--panel-inset)]');
    expect(inset).toContainElement(screen.getByRole('button', { name: 'Review' }));
  });

  it('keeps a named inset editor and its controls together', () => {
    render(<InsetSection aria-label="Files"><button>Upload</button></InsetSection>);
    expect(screen.getByRole('region', { name: 'Files' })).toContainElement(screen.getByRole('button', { name: 'Upload' }));
  });
  it('keeps an optional section badge beside its title without changing the region name', () => {
    render(<RecordSection title="Lines" badge={<span>4 lines</span>}>body</RecordSection>);
    const region = screen.getByRole('region', { name: 'Lines' });
    expect(region).toContainElement(screen.getByText('4 lines'));
    expect(screen.getByRole('heading', { name: 'Lines' })).not.toHaveTextContent('4 lines');
  });
  it('shows its title as an h2 heading', () => {
    render(<RecordSection title="Lines">body</RecordSection>);
    expect(screen.getByRole('heading', { level: 2, name: 'Lines' })).toBeInTheDocument();
  });

  it('puts the actions beside the heading without changing its accessible name', () => {
    render(<RecordSection title="Receipts" actions={<button>Attach</button>}>body</RecordSection>);
    expect(screen.getByRole('heading', { name: 'Receipts' })).toBeInTheDocument();
    expect(screen.getByTestId('record-section-actions')).toContainElement(screen.getByRole('button', { name: 'Attach' }));
  });

  it('shows the description beneath the heading as muted supporting text', () => {
    render(<RecordSection title="Lines" subline="Received counts" actions={<button>Add</button>}>body</RecordSection>);
    expect(screen.getByText('Received counts')).toHaveClass('text-sm', 'text-muted-foreground');
    expect(screen.getByTestId('record-section-actions')).toContainElement(screen.getByRole('button', { name: 'Add' }));
  });

  it('renders no action slot when none is given', () => {
    render(<RecordSection title="Plain">x</RecordSection>);
    expect(screen.queryByTestId('record-section-actions')).toBeNull();
  });
});

describe('RecordSection spacing', () => {
  const headingRow = () => screen.getByRole('heading', { level: 2 }).parentElement!;

  it('pads the heading and the body on the card inset', () => {
    render(<RecordSection title="Lines">body</RecordSection>);
    expect(headingRow()).toHaveClass('px-[var(--space-content-inset)]', 'pt-[var(--space-content-inset)]');
    expect(screen.getByText('body')).toHaveClass(
      'px-[var(--space-content-inset)]',
      'pb-[var(--space-content-inset)]',
    );
  });

  it('leaves the 16px heading gap above the body', () => {
    render(<RecordSection title="Lines">body</RecordSection>);
    expect(headingRow()).toHaveClass('pb-[var(--space-group)]');
  });

  it('pads a heading-only panel on the inset top and bottom', () => {
    render(<RecordSection title="Plain" />);
    expect(headingRow()).toHaveClass(
      'pt-[var(--space-content-inset)]',
      'pb-[var(--space-content-inset)]',
    );
    expect(headingRow()).not.toHaveClass('pb-[var(--space-group)]');
  });
});

describe('RecordStack', () => {
  it('separates its panels by the responsive panel gap', () => {
    const { container } = render(
      <RecordStack>
        <RecordSection title="A" />
        <RecordSection title="B" />
      </RecordStack>,
    );
    expect(container.firstElementChild).toHaveClass('gap-[var(--space-panel-gap)]');
    expect(container.firstElementChild).not.toHaveClass('gap-3');
  });
});

describe('RecordSection title size', () => {
  it('sizes the section title from the section-title token (#3490)', () => {
    render(<RecordSection title="Billing steps" />);
    expect(screen.getByRole('heading', { level: 2, name: 'Billing steps' })).toHaveClass('text-section');
  });

  it('keeps a footer inside the section border, under the content', () => {
    render(<RecordSection title="Machines" flush footer={<p>Rows per page</p>}><table><tbody><tr><td>EXC-01</td></tr></tbody></table></RecordSection>);
    const section = screen.getByRole('region', { name: 'Machines' });
    expect(section).toContainElement(screen.getByText('Rows per page'));
    expect(section.lastElementChild).toBe(screen.getByTestId('record-section-footer'));
  });
});
