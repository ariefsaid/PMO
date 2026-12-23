import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { RecordHeader, RecordHeaderIcon } from '../RecordHeader';
import { MemoryRouter, Link } from 'react-router';
import { StatusPill } from '@/src/components/blocks/StatusPill';

describe('RecordHeader', () => {
  it('puts the end control at the right of the facts when no held line is drawn, with no line of its own', () => {
    render(<RecordHeader name="C" status="Klien" stats={[{ label: 'Kontak', value: '2' }]} holderEnd={<button>Riwayat</button>} />);
    const facts = screen.getByText('Kontak').closest('[data-layout-ignore]')!;
    expect(facts.parentElement).toContainElement(screen.getByRole('button', { name: 'Riwayat' }));
    expect(screen.getByRole('button', { name: 'Riwayat' }).parentElement).toHaveClass('shrink-0');
  });

  it('places a ready-made facts row after the held line, and leaves the single dot to the pill', () => {
    render(<RecordHeader name="P" status={<span data-slot="badge">Berjalan</span>} holder={<p>Held by A</p>} factsRow={<div>Facts here</div>} />);
    const held = screen.getByText('Held by A');
    const facts = screen.getByText('Facts here');
    expect(held.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Berjalan').parentElement?.className).not.toContain('before:rounded-full');
  });

  it('lets a long fact take the whole row on a phone and stay one column on a wide screen', () => {
    render(<RecordHeader name="WO" status="Draft" stats={[{ label: 'Project', value: 'A long project name', wide: true }, { label: 'Client', value: 'ACME' }]} />);
    const wide = screen.getByText('Project').parentElement!;
    expect(wide).toHaveClass('max-sm:col-span-full');
    expect(screen.getByText('Client').parentElement).not.toHaveClass('max-sm:col-span-full');
  });

  it('docks the primary on a phone and leaves the menu at the top', () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
      render(<RecordHeader name="Draft" status="Draft" dockPrimaryOnMobile primaryAction={<button>Issue</button>} menuItems={[{ key: 'cancel', label: 'Cancel', onSelect: vi.fn(), danger: true }]} />);
      expect(screen.getByTestId('record-mobile-primary')).toContainElement(screen.getByRole('button', { name: 'Issue' }));
      expect(screen.getByTestId('record-header-actions')).toContainElement(screen.getByRole('button', { name: 'More actions' }));
    } finally { window.matchMedia = original; }
  });

  it('sizes a docked link primary for the phone action bar', () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
      render(<MemoryRouter><RecordHeader name="Pump" status="Owned" dockPrimaryOnMobile primaryAction={<Link to="/equipment/availability">Availability</Link>} /></MemoryRouter>);
      const bar = screen.getByTestId('record-mobile-primary');
      expect(bar).toContainElement(screen.getByRole('link', { name: 'Availability' }));
      expect(bar).toHaveClass('[&_a]:min-h-11', '[&_a]:w-full');
    } finally { window.matchMedia = original; }
  });

  it('renders a quiet decorative icon for a record identity', () => {
    const { container } = render(<RecordHeaderIcon variant="quiet">C</RecordHeaderIcon>);
    expect(container.firstElementChild).toHaveClass('size-8', 'rounded-md', 'border', 'bg-card');
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });
  it('can render the quiet icon treatment in the header itself', () => {
    const { container } = render(<RecordHeader icon="C" iconVariant="quiet" name="Acme" status="Active" />);
    expect(container.querySelector('[aria-hidden="true"]')).toHaveClass('size-8', 'rounded-md', 'border', 'bg-card');
  });
  it('keeps the title and badges in one flexible identity row on a phone', () => {
    render(<RecordHeader name="Pump" recordNumber="EQ-1" status={<span>Owned</span>} clampNameOnMobile statusNoShrinkOnMobile />);
    const title = screen.getByRole('heading', { name: 'Pump' });
    expect(title.parentElement).toContainElement(screen.getByText('Owned'));
    expect(title.parentElement).not.toHaveClass('max-sm:flex-col');
    expect(title).not.toHaveClass('max-sm:basis-full');
    expect(screen.getByText('Owned').parentElement).toHaveClass('max-sm:shrink-0');
  });
  it('shows a clamped name as plain heading text, with no focus stop, at desktop width', () => {
    render(<RecordHeader name="A long asset name" status="Owned" clampNameOnMobile />);
    expect(screen.queryByRole('button', { name: 'A long asset name' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'A long asset name' })).toBeInTheDocument();
  });
  it('makes a clamped name keyboard accessible for expansion', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
    render(<RecordHeader name="A long asset name" status="Owned" clampNameOnMobile />);
    const name = screen.getByRole('button', { name: 'A long asset name' });
    expect(name).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(name);
    expect(name).toHaveAttribute('aria-expanded', 'true');
    } finally { window.matchMedia = original; }
  });
  it('allows a long status to wrap without squeezing the record title', () => {
    render(<RecordHeader name="Invoice INV-1" status={<span>Waiting for a long list of approvers</span>} />);
    const status = screen.getByText('Waiting for a long list of approvers').parentElement;
    expect(status).toHaveClass('min-w-0');
    expect(status).not.toHaveClass('shrink-0');
  });
  it('renders the canonical anatomy: icon tile + name + status + top-right actions', () => {
    render(
      <RecordHeader
        icon="A"
        name="Acme Corp"
        status={<StatusPill variant="won">Active</StatusPill>}
        actions={<button type="button">Edit</button>}
      />,
    );
    const header = screen.getByTestId('record-header');
    expect(header).toBeInTheDocument();
    // identity
    expect(screen.getByRole('heading', { name: 'Acme Corp' })).toBeInTheDocument();
    // status pill is present
    expect(screen.getByText('Active')).toBeInTheDocument();
    // the icon tile shows the leading glyph
    expect(header).toHaveTextContent('A');
    // the action zone holds the Edit affordance
    const actionZone = screen.getByTestId('record-header-actions');
    expect(actionZone).toContainElement(screen.getByRole('button', { name: 'Edit' }));
  });

  it('forwards meta and iconColor to the underlying PageHeader anatomy', () => {
    render(
      <RecordHeader
        icon="P"
        iconColor="hsl(280 50% 50%)"
        name="Project X"
        status={<StatusPill variant="progress">In progress</StatusPill>}
        meta="Cascade Port · PRJ-001"
      />,
    );
    expect(screen.getByText('Cascade Port · PRJ-001')).toBeInTheDocument();
  });

  it('keeps the full record name, status, and actions available', () => {
    render(
      <RecordHeader
        icon="C"
        name="Cascade Port Authority — A Very Long Record Name"
        status={<StatusPill variant="neutral">Client</StatusPill>}
        actions={<button type="button">Edit</button>}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Cascade Port Authority — A Very Long Record Name' })).toBeVisible();
    expect(screen.getByText('Client')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeVisible();
  });

  it('2057: one primary action, then an overflow menu whose items run and close it; danger item is destructive', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onArchive = vi.fn();
    render(
      <RecordHeader
        icon="C"
        name="Acme"
        status={<StatusPill variant="neutral">Client</StatusPill>}
        primaryAction={<button type="button">Edit</button>}
        menuItems={[
          { key: 'copy', label: 'Copy link', onSelect: onEdit },
          { key: 'archive', label: 'Archive', onSelect: onArchive, danger: true, testId: 'archive-item' },
        ]}
      />,
    );
    const zone = screen.getByTestId('record-header-actions');
    expect(zone).toContainElement(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    await user.click(await screen.findByTestId('archive-item'));
    expect(onArchive).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('keeps the primary action before a direct legacy action when explicitly requested', () => {
    render(
      <RecordHeader
        icon="C"
        name="Acme"
        status="Active"
        primaryAction={<button type="button">Edit</button>}
        actions={<button type="button">Archive</button>}
        actionsAfterPrimary
      />,
    );

    expect(within(screen.getByTestId('record-header-actions')).getAllByRole('button').map((button) => button.textContent))
      .toEqual(['Edit', 'Archive']);
  });

  it('2057: Escape closes the menu and keeps focus on its trigger; no trigger without items', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <RecordHeader icon="C" name="Acme" status="x" menuItems={[{ key: 'a', label: 'Do it', onSelect: vi.fn() }]} />,
    );
    const trigger = screen.getByRole('button', { name: 'More actions' });
    await user.click(trigger);
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(trigger).toHaveFocus();
    rerender(<RecordHeader icon="C" name="Acme" status="x" menuItems={[]} />);
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('2057: key facts render as a labelled row under the title', () => {
    render(<RecordHeader icon="C" name="Acme" status="x" stats={[{ label: 'Value', value: 'Rp 5.000' }, { label: 'Due', value: '1 Jan' }]} />);
    expect(screen.getByText('Value')).toBeInTheDocument();
    expect(screen.getByText('Rp 5.000')).toBeInTheDocument();
  });

  it('one filled primary action; every other action is in the menu (a record header has no row of buttons)', async () => {
    const run = vi.fn();
    render(
      <RecordHeader
        icon={null}
        name="PR-014"
        status={<StatusPill variant="progress">Requested</StatusPill>}
        primaryAction={<button type="button">Approve</button>}
        menuItems={[{ key: 'h', label: 'Full history', onSelect: run }, { key: 'x', label: 'Reject', onSelect: run, danger: true }]}
        stats={[{ label: 'Value', value: 'IDR 1M' }, { label: 'Needed by', value: '12 Nov' }]}
      />,
    );
    const zone = screen.getByTestId('record-header-actions');
    expect(within(zone).getAllByRole('button').map((b) => b.textContent)).toEqual(['Approve', '⋯']);
    expect(screen.getByText('Needed by')).toBeInTheDocument();
    await userEvent.click(within(zone).getByRole('button', { name: /more actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Reject' }));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('the page title is at least 20px (text-page token) and there is no menu trigger without items', () => {
    render(<RecordHeader icon={null} name="PR-014" status="Requested" menuItems={[]} />);
    expect(screen.getByRole('heading', { name: 'PR-014' }).className).toContain('text-page');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
  it('a record\'s stage band reads inside the header, after its facts and before its notes; a header without one shows none', () => {
    const { unmount } = render(
      <RecordHeader icon={null} name="PO-7" status="Ordered" stats={[{ label: 'Due', value: '1 Dec' }]} band={<p>Request · Order · Receive · Pay</p>}>
        <p>Waiting on Finance</p>
      </RecordHeader>,
    );
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Request · Order · Receive · Pay')).toBeInTheDocument();
    expect(header).toHaveTextContent(/Due.*1 Dec.*Request · Order · Receive · Pay.*Waiting on Finance/);
    unmount();
    render(<RecordHeader icon={null} name="Project X" status="Active" />);
    expect(screen.queryByTestId('record-header-band')).not.toBeInTheDocument();
  });

  it('renders money stats marked figure with the shared header figure tier', () => {
    render(
      <RecordHeader
        icon={null}
        name="Claim 1"
        status="Submitted"
        stats={[{ label: 'Amount', value: '$244.50', figure: true }]}
      />,
    );
    const amount = screen.getByText('$244.50');
    expect(amount).toHaveAttribute('data-figure-tier', 'header');
    expect(amount).toHaveClass('text-group', 'font-semibold', 'tabular-nums');
  });

  it('puts the end link on its own line above the facts on a phone when no held line carries it', () => {
    render(<RecordHeader name="C" status={null} stats={[{ label: 'Email', value: 'a@b.c' }]} holderEnd={<button type="button">History</button>} />);
    expect(screen.getByRole('button', { name: 'History' }).parentElement?.parentElement?.className).toContain('max-sm:flex-col-reverse');
  });
});
