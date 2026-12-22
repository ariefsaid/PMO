import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { Tabs, SectionNavigation } from '../Tabs';
import { ListPage } from '@/src/components/templates/ListPage';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { ViewToggle } from '../ViewToggle';
import { duplicateSectionPage } from '@/test/sectionRowGuard';

const items = [{ value: 'one', label: 'One' }, { value: 'two', label: 'Two' }];

describe('shared tab kinds', () => {
  it('detects duplicate section rows in any page while ignoring dialogs', () => {
    const page = document.createElement('main');
    page.innerHTML = '<nav data-tab-kind="section"></nav><div role="dialog"><nav data-tab-kind="section"></nav></div>';
    expect(duplicateSectionPage(page)).toBeNull();
    page.insertAdjacentHTML('beforeend', '<div data-tab-kind="section"></div>');
    expect(duplicateSectionPage(page)).toBe(page);
  });
  it('renders section navigation as links in one non-wrapping scroll strip', () => {
    render(<MemoryRouter initialEntries={['/one']}><SectionNavigation ariaLabel="Sections" items={[
      { to: '/one', label: 'One', end: true }, { to: '/two', label: 'Two', end: true },
    ]} /></MemoryRouter>);
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    expect(nav).toHaveAttribute('data-tab-kind', 'section');
    expect(nav).toHaveClass('overflow-x-auto', 'flex-nowrap');
    expect(screen.getByRole('link', { name: 'One' })).toHaveAttribute('aria-current', 'page');
  });

  it('keeps links visible when scroll rounding puts a fraction of a pixel under either arrow', () => {
    render(<MemoryRouter initialEntries={['/items']}><SectionNavigation ariaLabel="Stock" items={[
      { to: '/items', label: 'Materials' }, { to: '/docs', label: 'Documents' },
    ]} /></MemoryRouter>);
    const nav = screen.getByRole('navigation', { name: 'Stock' });
    Object.defineProperties(nav, { clientWidth: { value: 316 }, scrollWidth: { value: 600 } });
    nav.scrollLeft = 11;
    vi.spyOn(nav, 'getBoundingClientRect').mockReturnValue(new DOMRect(37, 0, 316, 44));
    const first = vi.spyOn(nav.children[0], 'getBoundingClientRect');
    first.mockReturnValue(new DOMRect(80.875, 0, 91, 44));
    vi.spyOn(nav.children[1], 'getBoundingClientRect').mockReturnValue(new DOMRect(205, 0, 104.25, 44));
    fireEvent.scroll(nav);
    const left = screen.getByRole('button', { name: 'Scroll tabs left' });
    expect(left.style.width).toBe('44px');
    expect(screen.getByRole('button', { name: 'Scroll tabs right' }).style.width).toBe('44px');
    // A cropped label stays cut at the edge: the cue keeps its own width and does not widen into a solid block.
    first.mockReturnValue(new DOMRect(60, 0, 91, 44));
    fireEvent.scroll(nav);
    expect(left.style.width).toBe('44px');
  });

  it('renders view switches as underlined tabs and changes the view', async () => {
    const onChange = vi.fn();
    render(<Tabs kind="view" items={items} value="one" onChange={onChange} ariaLabel="Views" idBase="views" />);
    const row = screen.getByRole('tablist', { name: 'Views' });
    expect(row).toHaveAttribute('data-tab-kind', 'view');
    expect(row).toHaveAttribute('data-variant', 'line');
    await userEvent.click(screen.getByRole('tab', { name: 'Two' }));
    expect(onChange).toHaveBeenCalledWith('two');
  });

  it('shows a scroll cue when the section strip overflows', async () => {
    const client = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 200 });
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, value: 500 });
    try {
      render(<MemoryRouter><SectionNavigation ariaLabel="Sections" items={[{ to: '/one', label: 'One' }]} /></MemoryRouter>);
      expect(await screen.findByRole('button', { name: /scroll tabs right/i })).toBeVisible();
      expect(screen.getByRole('navigation', { name: 'Sections' })).toHaveClass('scroll-fade-x');
    } finally {
      if (client) Object.defineProperty(HTMLElement.prototype, 'clientWidth', client); else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
      if (scroll) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', scroll); else Reflect.deleteProperty(HTMLElement.prototype, 'scrollWidth');
    }
  });

  it('shows a scroll cue for an overflowing list view on a phone', async () => {
    const client = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 200 });
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, value: 500 });
    vi.stubGlobal('matchMedia', vi.fn((media: string) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })));
    try {
      render(<ListPage title="Stock" viewsConfig={{ options: items, value: 'one', onChange: () => {}, ariaLabel: 'Views' }}><p>Rows</p></ListPage>);
      expect(screen.getByRole('combobox', { name: 'Views' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /scroll tabs right/i })).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
      if (client) Object.defineProperty(HTMLElement.prototype, 'clientWidth', client); else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
      if (scroll) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', scroll); else Reflect.deleteProperty(HTMLElement.prototype, 'scrollWidth');
    }
  });

  it('keeps one section row above the views inside the list card', () => {
    const { container } = render(<MemoryRouter initialEntries={['/one']}><main><ListPage title="Stock" sectionNavigation={
      <SectionNavigation ariaLabel="Sections" items={[{ to: '/one', label: 'One', end: true }]} />
    } viewsConfig={{ options: items, value: 'one', onChange: () => {}, ariaLabel: 'Views' }}><p>Rows</p></ListPage></main></MemoryRouter>);
    const main = container.querySelector('main')!;
    const sections = main.querySelectorAll('[data-tab-kind="section"]');
    expect(sections).toHaveLength(1);
    expect(sections[0].compareDocumentPosition(screen.getByRole('combobox', { name: 'Views' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sections[0].closest('[data-slot="card"]')).toContainElement(screen.getByRole('combobox', { name: 'Views' }));
  });

  it('uses the section strip on a record', () => {
    render(<MemoryRouter><RecordShell trail={[]} header={<h1>Record</h1>} items={items} value="one" onChange={() => {}}
      ariaLabel="Record sections" idBase="record"><p>Record content</p></RecordShell></MemoryRouter>);
    expect(screen.getByRole('tablist', { name: 'Record sections' })).toHaveAttribute('data-tab-kind', 'section');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('preserves zero counts where a list needs them', () => {
    render(<ViewToggle showZeroCounts options={[{ value: 'one', label: 'Open', count: 0 }]} value="one" onChange={() => {}} ariaLabel="Status" />);
    expect(screen.getByRole('tab', { name: /Open\s*0/ })).toBeInTheDocument();
  });

  it('marks toggle-semantics ViewToggle controls as the view kind', () => {
    render(<ViewToggle semantics="toggle" options={items} value="one" onChange={() => {}} ariaLabel="Order by" />);
    expect(screen.getByRole('group', { name: 'Order by' })).toHaveAttribute('data-tab-kind', 'view');
  });
});

describe('section navigation count', () => {
  it('shows the count as a quiet number and keeps "label · count" as the name', async () => {
    const { render, screen } = await import('@testing-library/react');
    const { MemoryRouter } = await import('react-router');
    const { SectionNavigation } = await import('../Tabs');
    render(<MemoryRouter><SectionNavigation ariaLabel="x" items={[{ to: '/a', label: 'Invoice', active: true, count: 2 }]} /></MemoryRouter>);
    const link = screen.getByRole('link', { name: 'Invoice · 2' });
    expect(screen.getByText('2').className).toContain('text-muted-foreground');
    expect(link).toHaveAttribute('aria-current', 'page');
  });
});
