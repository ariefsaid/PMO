import { describe, it, expect, vi } from 'vitest';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { Breadcrumb } from '../Breadcrumb';
import { breadcrumbForPath } from '../routeMatch';
import { BackBar } from '../BackBar';
import { CreateShell } from '@/src/components/templates/CreateShell';

describe('Breadcrumb', () => {
  it.each(['/material-requests/new', '/meetings/new', '/projects/new', '/expenses/new', '/procurement/new'])(
    'allows both translated route labels to wrap on %s while keeping the parent reachable',
    path => {
      const parts = breadcrumbForPath(path);
      render(<Breadcrumb parts={parts} />);
      const nav = screen.getByRole('navigation');
      expect(nav).toHaveClass('route-labels');
      expect(nav.querySelector('a')).toHaveAttribute('href', path.slice(0, -4));
      expect(nav.querySelector('[aria-current="page"]')).toBeVisible();
    },
  );

  it('shows only the last level on a phone, where the back link names the parent', () => {
    render(<Breadcrumb parts={[{ label: 'Projects', href: '/projects' }, { label: 'Pump install' }]} />);
    expect(screen.getByText('Projects')).toHaveClass('max-sm:hidden');
    expect(screen.getByText('Pump install')).not.toHaveClass('max-sm:hidden');
  });

  it('keeps the parent crumb on a phone for a form route whose page has no back link of its own', () => {
    render(<Breadcrumb parts={breadcrumbForPath('/projects/new')} />);
    expect(screen.getByRole('link')).not.toHaveClass('max-sm:hidden');
  });

  it('hides the parent crumb below 1100px only while the page has a back link of its own (#2447)', () => {
    const { container } = render(<><Breadcrumb parts={breadcrumbForPath('/projects/new')} /><main /></>);
    const link = screen.getByRole('link');
    const arrow = container.querySelector('nav > [aria-hidden]')!;
    // The stylesheet applies the rule, so read its condition from the class and ask the page.
    const isHidden = (element: Element) => {
      const condition = /(?:^|\s)max-\[1100px\]:\[(\S+)_&\]:hidden!(?:\s|$)/.exec(element.className)?.[1];
      expect(condition).toBeDefined();
      return element.matches(`${condition!.replaceAll('_', ' ')} *`);
    };
    expect([isHidden(link), isHidden(arrow)]).toEqual([false, false]);
    render(<CreateShell backLabel="Projects" onBack={vi.fn()} title="New project">x</CreateShell>, { container: container.querySelector('main')! });
    expect([isHidden(link), isHidden(arrow)]).toEqual([true, true]);
    expect(screen.getByText('New project', { selector: '[aria-current]' }).className).not.toContain('hidden');
  });

  it('keeps the phone parent crumb at its own width so the arrow follows it closely', () => {
    const css = readFileSync(join(process.cwd(), 'index.css'), 'utf8');
    expect(css).toMatch(/\.route-labels > \.truncate:not\(\[aria-current\]\)\s*\{\s*flex:\s*0 1 auto/);
  });

  it('keeps unpredictable record names and deeper paths bounded', () => {
    const parts = breadcrumbForPath('/projects/new');
    const { rerender } = render(<Breadcrumb parts={[parts[0], { label: 'A'.repeat(120) }]} />);
    expect(screen.getByRole('navigation')).not.toHaveClass('route-labels');
    rerender(<Breadcrumb parts={[parts[0], ...parts]} />);
    expect(screen.getByRole('navigation')).not.toHaveClass('route-labels');
  });

  it('treats the last crumb as the current page even when route data includes a link', () => {
    render(<Breadcrumb parts={[{ label: 'Projects', href: '/projects' }]} />);
    expect(screen.getByText('Projects')).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: 'Projects' })).not.toBeInTheDocument();
  });
  it('uses a crumb identifier supplied with its route data', () => {
    render(<Breadcrumb parts={[{ label: 'Companies', href: '/companies', testId: 'company-parent' }, { label: 'Acme' }]} />);
    expect(screen.getByTestId('company-parent')).toHaveAttribute('href', '/companies');
  });
  it('AC-SHELL-IDLE-002: follows a late record title on a narrow screen without watching the page', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const { container, unmount } = render(<><Breadcrumb parts={[{ label: 'Projects' }]} /><main><div /></main></>);
    const crumb = screen.getByText('Projects', { selector: '[aria-current]' });
    // The stylesheet applies the narrow width limit, so read its condition from the class and ask the page.
    const isBounded = () => {
      const condition = /(?:^|\s)max-\[1100px\]:\[(\S+)_&\]:max-w-\[12rem\](?:\s|$)/.exec(crumb.className)?.[1];
      expect(condition).toBeDefined();
      return crumb.matches(`${condition!.replaceAll('_', ' ')} *`);
    };
    expect(isBounded()).toBe(false);
    const title = document.createElement('h1');
    title.textContent = 'Projects';
    container.querySelector('main > div')!.append(title);
    expect(isBounded()).toBe(true);
    title.remove();
    expect(isBounded()).toBe(false);
    expect(observe).not.toHaveBeenCalled();
    unmount();
    observe.mockRestore();
    vi.unstubAllGlobals();
  });

  it('DS-SPACING: uses the shared compact group gap', () => {
    render(<Breadcrumb parts={[{ label: 'Projects' }, { label: 'Alpha' }]} />);
    expect(screen.getByRole('navigation', { name: /breadcrumb/i }).className.split(/\s+/)).toContain('gap-2');
  });

  it('keeps an intermediate crumb close to the current record', () => {
    render(<Breadcrumb parts={[{ label: 'Finance' }, { label: 'Receivables', href: '/finance/receivables' }, { label: 'Invoice' }]} />);
    expect(screen.getByText('Receivables')).not.toHaveClass('flex-1');
  });

  it('renders parts; the last is current (not a link), others navigate', async () => {
    const onNavigate = vi.fn();
    render(
      <Breadcrumb
        parts={[
          { label: 'Projects', onClick: onNavigate },
          { label: 'Alpha' },
        ]}
      />
    );
    expect(screen.getByText('Alpha')).toHaveAttribute('aria-current', 'page');
    const link = screen.getByRole('button', { name: 'Projects' });
    await userEvent.click(link);
    expect(onNavigate).toHaveBeenCalled();
  });

  it('UXS-030: uses the Suppliers label for the canonical filtered Companies route', () => {
    const originalUrl = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState({}, '', '/companies?type=Vendor');
    try {
      render(<Breadcrumb parts={[{ label: 'Companies' }]} />);
      expect(screen.getByText('Suppliers')).toHaveAttribute('aria-current', 'page');
    } finally {
      window.history.replaceState({}, '', originalUrl || '/');
    }
  });

  it('renders a parent with href as a link and keeps callback navigation', async () => {
    const onNavigate = vi.fn();
    render(
      <Breadcrumb
        parts={[
          { label: 'Meetings', href: '/meetings', onClick: onNavigate },
          { label: 'Kickoff' },
        ]}
      />,
    );

    const link = screen.getByRole('link', { name: 'Meetings' });
    expect(link).toHaveAttribute('href', '/meetings');
    expect(screen.queryByRole('button', { name: 'Meetings' })).not.toBeInTheDocument();
    await userEvent.click(link);
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('preserves browser-native modified link activation', () => {
    const onNavigate = vi.fn();
    render(
      <Breadcrumb
        parts={[
          { label: 'Meetings', href: '#meetings', onClick: onNavigate },
          { label: 'Kickoff' },
        ]}
      />,
    );

    const link = screen.getByRole('link', { name: 'Meetings' });
    const modifiedClick = createEvent.click(link, { ctrlKey: true });
    fireEvent(link, modifiedClick);

    expect(modifiedClick.defaultPrevented).toBe(false);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('a parent with href but no onClick is a plain link that keeps native navigation', () => {
    render(<Breadcrumb parts={[{ label: 'Meetings', href: '#meetings' }, { label: 'Kickoff' }]} />);

    const link = screen.getByRole('link', { name: 'Meetings' });
    expect(link).toHaveAttribute('href', '#meetings');
    expect(link).not.toHaveAttribute('aria-current');
    const click = createEvent.click(link, { button: 0 });
    fireEvent(link, click);
    expect(click.defaultPrevented).toBe(false);
  });

  it('AC-002 #1325: breadcrumb links and current short-name crumbs expose the contractual title', () => {
    render(<Breadcrumb parts={[
      { label: 'Project site', href: '/projects', title: 'Contractual project title' },
      { label: 'Site North', title: 'Contractual project title' },
    ]} />);
    expect(screen.getByRole('link', { name: 'Project site' })).toHaveAttribute('title', 'Contractual project title');
    expect(screen.getByText('Site North')).toHaveAttribute('title', 'Contractual project title');
    expect(screen.getByText('Site North')).toHaveAttribute('aria-current', 'page');
  });

  it('current part is not a button', () => {
    render(<Breadcrumb parts={[{ label: 'Alpha' }]} />);
    expect(screen.queryByRole('button', { name: 'Alpha' })).not.toBeInTheDocument();
  });
});

describe('BackBar', () => {
  it('renders Back to {label} and navigates on click + Enter', async () => {
    const onBack = vi.fn();
    render(<BackBar label="Projects" onBack={onBack} />);
    const btn = screen.getByRole('button', { name: /Back to Projects/ });
    await userEvent.click(btn);
    expect(onBack).toHaveBeenCalledTimes(1);
    btn.focus();
    await userEvent.keyboard('{Enter}');
    expect(onBack).toHaveBeenCalledTimes(2);
  });
});

describe('BackBar — localized accessible name (AC-LRC-013)', () => {
  /** The REAL shipped catalogues, so the assertion pins the copy a Bahasa user actually hears. */
  const catalogue = (lng: 'en' | 'id') =>
    JSON.parse(readFileSync(join(process.cwd(), `public/locales/${lng}/common.json`), 'utf8'));

  const renderIn = async (lng: 'en' | 'id', label: string) => {
    const i18n = i18next.createInstance();
    await i18n.init({
      lng,
      fallbackLng: 'en',
      defaultNS: 'common',
      resources: { en: { common: catalogue('en') }, id: { common: catalogue('id') } },
    });
    render(
      <I18nextProvider i18n={i18n}>
        <BackBar label={label} onBack={() => {}} />
      </I18nextProvider>,
    );
  };

  it('AC-LRC-013: reads "Back to Companies" in English', async () => {
    await renderIn('en', 'Companies');
    expect(screen.getByRole('button', { name: 'Back to Companies' })).toBeInTheDocument();
  });

  it('AC-LRC-013: reads "Kembali ke Perusahaan" in Bahasa Indonesia — no English left in the name', async () => {
    await renderIn('id', 'Perusahaan');
    expect(screen.getByRole('button', { name: 'Kembali ke Perusahaan' })).toBeInTheDocument();
  });
});

describe('Breadcrumb: an incident record crumb', () => {
  it('shows the stored type word in the reader language, like the page title', async () => {
    const file = (lng: string) => JSON.parse(readFileSync(join(process.cwd(), `public/locales/${lng}/incidents.json`), 'utf8'));
    const i18n = i18next.createInstance();
    await i18n.init({ lng: 'id', fallbackLng: 'en', defaultNS: 'common', resources: { en: { incidents: file('en') }, id: { incidents: file('id') } } });
    window.history.pushState({}, '', '/incidents/abc');
    render(<I18nextProvider i18n={i18n}><Breadcrumb parts={[{ label: 'Incidents', href: '/incidents' }, { label: 'Incident' }]} /></I18nextProvider>);
    expect(screen.getByText('Insiden')).toBeInTheDocument();
    window.history.pushState({}, '', '/');
  });
});
