import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { RecordHeader } from '../RecordHeader';
import { RecordShell, RecordShellSkeleton } from '../RecordShell';

// A mutable array, because a record's sections are a list the page passes in (TS4104 with `as const`).
const sections: Array<{ value: 'overview' | 'documents'; label: string; count?: number }> = [
  { value: 'overview', label: 'Overview' },
  { value: 'documents', label: 'Documents', count: 0 },
];

function LocationText() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}|${JSON.stringify(location.state)}`}</output>;
}

describe('RecordShell', () => {
  it('keeps the path in the top bar and renders addressed section tabs', () => {
    const onChange = vi.fn();
    render(
      <MemoryRouter initialEntries={['/projects/project-1/budget']}>
        <RecordShell<'overview' | 'documents'>
          trail={[
            { label: 'Projects', href: '/projects' },
            { label: 'Northwind Platform' },
          ]}
          header={<RecordHeader name="Northwind Platform" status={<span>In progress</span>} />}
          items={sections}
          value="overview"
          onChange={onChange}
          ariaLabel="Project sections"
          idBase="project-detail"
        >
          <p>Overview content</p>
        </RecordShell>
      </MemoryRouter>,
    );

    expect(screen.queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'Project sections' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Documents\s*0/ })).toBeInTheDocument();
    expect(screen.getByText('Overview content')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Documents\s*0/ }));
    expect(onChange).toHaveBeenCalledWith('documents');
  });

  it('the phone section strip carries a tab\'s count after its label (#3282)', () => {
    render(
      <MemoryRouter>
        <RecordShell<'overview' | 'documents'>
          trail={[{ label: 'Work orders', href: '/work-orders' }, { label: 'WO-0007' }]}
          header={<RecordHeader name="WO-0007" status={<span>Issued</span>} />}
          items={[{ value: 'overview', label: 'Overview' }, { value: 'documents', label: 'Documents', count: 3 }]}
          value="overview"
          onChange={() => {}}
          ariaLabel="Work order sections"
          idBase="wo"
          mobileSelectorTestId="wo-area-select"
        >
          <p>Overview content</p>
        </RecordShell>
      </MemoryRouter>,
    );

    const strip = within(screen.getByTestId('wo-area-select')).getByRole('tablist');
    expect(within(strip).getByRole('tab', { name: /Documents\s*3/ })).toBeInTheDocument();
    expect(within(strip).getByRole('tab', { name: 'Overview' })).toBeInTheDocument();
  });

  it('keeps single-section content but hides the tab bar', () => {
    render(
      <MemoryRouter>
        <RecordShell
          trail={[{ label: 'Procurement', href: '/procurement' }, { label: 'Request 1' }]}
          header={<RecordHeader name="Request 1" status={<span>Draft</span>} />}
          items={[{ value: 'overview', label: 'Overview' }]}
          value="overview"
          onChange={() => {}}
          ariaLabel="Procurement sections"
          idBase="procurement-detail"
        >
          <p>Request overview</p>
        </RecordShell>
      </MemoryRouter>,
    );

    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByText('Request overview')).toBeInTheDocument();
  });

  it('opens the record full page from the panel, keeps route state, and closes on Back', () => {
    const onBack = vi.fn();
    const returnContext = { list: 'projects', path: '/projects?filter=Ongoing&q=Northwind' };
    render(
      <MemoryRouter initialEntries={[{ pathname: '/projects/project-1', state: returnContext }]}>
        <Routes>
          <Route
            path="/projects/:id"
            element={
              <>
                <RecordShell
                  variant="panel"
                  trail={[{ label: 'Projects', href: '/projects' }, { label: 'Northwind Platform' }]}
                  header={<RecordHeader variant="drawer" name="Northwind Platform" status={<span>In progress</span>} />}
                  panel={{
                    title: 'Northwind Platform',
                    subtitle: 'In progress',
                    backLabel: 'Back',
                    overviewLabel: 'Overview',
                    openFullPageHref: '/projects/project-1?filter=Ongoing&q=Northwind',
                    openFullPageLabel: 'Open full page',
                    onBack,
                  }}
                >
                  <p>Record summary</p>
                </RecordShell>
                <LocationText />
              </>
            }
          />
          <Route path="/projects/:id/overview" element={<LocationText />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByText('Record summary')).toBeInTheDocument();
    const drawer = screen.getByRole('dialog');
    const descriptionId = drawer.getAttribute('aria-describedby');
    expect(descriptionId).toBeTruthy();
    expect(document.getElementById(descriptionId!)).toHaveTextContent('In progress');
    expect(screen.getByRole('button', { name: 'Back' })).toHaveTextContent('Back');
    expect(screen.getByRole('link', { name: 'Open full page' })).toHaveAttribute(
      'href',
      '/projects/project-1?filter=Ongoing&q=Northwind',
    );
    fireEvent.click(screen.getByRole('link', { name: 'Open full page' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/projects/project-1?filter=Ongoing&q=Northwind');
    expect(screen.getByTestId('location')).toHaveTextContent(JSON.stringify(returnContext));

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('RecordShellSkeleton', () => {
  it('draws the header while the record loads: title, line, four fact blocks and the tab row, with one loading status', () => {
    render(<RecordShellSkeleton />);
    const skeleton = screen.getByTestId('record-shell-skeleton');
    expect(skeleton.querySelectorAll('[data-slot="skeleton"][data-part="fact"]')).toHaveLength(4);
    expect(skeleton.querySelector('[data-part="title"]')).not.toBeNull();
    expect(skeleton.querySelector('[data-part="tabs"]')).not.toBeNull();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(skeleton).toHaveAttribute('aria-busy', 'true');
  });
});
