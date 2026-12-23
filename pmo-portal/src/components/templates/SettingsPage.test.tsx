import { describe, it, expect } from 'vitest';
import { render as rtlRender, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import React from 'react';
import { SettingsPage } from './SettingsPage';
import { SettingsSection } from '../blocks/SettingsSection';
import { SettingRow } from '../blocks/SettingRow';
import { SettingSwitch } from '../admin/SettingSwitch';

const render = (ui: React.ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

const page = (hideSecond = false) => (
  <SettingsPage title="Material request settings" navLabel="On this page" action={<button type="button">Save</button>}>
    <SettingsSection id="approval-chain" title="Approval chain" description="Steps run in order.">
      <SettingRow label="Time" help="Sent before this time."><input aria-label="Time" /></SettingRow>
    </SettingsSection>
    {!hideSecond && <SettingsSection id="stand-ins" title="Stand-ins"><SettingRow label="Person"><input aria-label="Person" /></SettingRow></SettingsSection>}
  </SettingsPage>
);

describe('SettingsPage', () => {
  it('names the page, lists each section in a nav, and keeps one save place', async () => {
    render(page());
    const heading = screen.getByRole('heading', { level: 1, name: 'Material request settings' });
    // The title sits on the page and each section is its own single card (no frame around both).
    expect(heading.closest('[data-slot="card"]')).toBeNull();
    expect(screen.getByRole('tabpanel', { name: 'Approval chain' })).toHaveClass('bg-card');
    const nav = screen.getByRole('navigation', { name: 'On this page' });
    expect(await within(nav).findByRole('tab', { name: 'Approval chain' })).toBeInTheDocument();
    expect(within(nav).getByRole('tab', { name: 'Stand-ins' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1);
    expect(screen.getByRole('tabpanel', { name: 'Approval chain' }).querySelector('[data-slot="settings-footer"]')).toContainElement(screen.getByRole('button', { name: 'Save' }));
  });

  it('a section is a region named by its heading, and a row shows label and help beside its field', () => {
    render(page());
    const region = screen.getByRole('tabpanel', { name: 'Approval chain' });
    expect(within(region).getByText('Steps run in order.')).toBeInTheDocument();
    expect(within(region).getByText('Sent before this time.')).toBeInTheDocument();
    expect(within(region).getByLabelText('Time')).toBeInTheDocument();
  });

  it('shows one section, updates the URL, and keeps Save available', async () => {
    const Location = () => <output data-testid="location">{useLocation().search}</output>;
    rtlRender(<MemoryRouter initialEntries={['/?section=stand-ins&other=yes']}><Location />{page()}</MemoryRouter>);
    expect(await screen.findByRole('tabpanel', { name: 'Stand-ins' })).toBeVisible();
    expect(screen.queryByRole('tabpanel', { name: 'Approval chain' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Approval chain' }));
    expect(screen.getByRole('tabpanel', { name: 'Approval chain' })).toBeVisible();
    expect(screen.queryByRole('tabpanel', { name: 'Stand-ins' })).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('section=approval-chain&other=yes');
    expect(screen.getByRole('button', { name: 'Save' })).toBeVisible();
  });

  it('opens a section by its stable id whatever language its title is in', async () => {
    rtlRender(<MemoryRouter initialEntries={['/?section=stand-ins']}>
      <SettingsPage title="Pengaturan" navLabel="Di halaman ini">
        <SettingsSection id="approval-chain" title="Rantai persetujuan" />
        <SettingsSection id="stand-ins" title="Pengganti" />
      </SettingsPage>
    </MemoryRouter>);
    expect(await screen.findByRole('tabpanel', { name: 'Pengganti' })).toBeVisible();
  });

  it('keys a section without an id by its place, never by its title', async () => {
    const Location = () => <output data-testid="location">{useLocation().search}</output>;
    rtlRender(<MemoryRouter><Location />
      <SettingsPage title="Settings" navLabel="Sections"><SettingsSection title="One" /><SettingsSection title="Two" /></SettingsPage>
    </MemoryRouter>);
    await userEvent.click(await screen.findByRole('tab', { name: 'Two' }));
    expect(screen.getByTestId('location')).toHaveTextContent('section=section-2');
  });

  it('switches to the section that holds a save error and shows it', async () => {
    const Late: React.FC = () => {
      const [error, setError] = React.useState(false);
      return <SettingsSection id="stand-ins" title="Stand-ins">
        <button type="button" onClick={() => setError(true)}>Fail</button>
        {error && <div role="alert" tabIndex={-1}>Could not save</div>}
      </SettingsSection>;
    };
    rtlRender(<MemoryRouter>
      <SettingsPage title="Settings" navLabel="Sections">
        <SettingsSection id="approval-chain" title="Approval chain" />
        <Late />
      </SettingsPage>
    </MemoryRouter>);
    expect(await screen.findByRole('tabpanel', { name: 'Approval chain' })).toBeVisible();
    // The error arrives in the hidden section (a save started there, then the user moved away).
    screen.getByRole('button', { hidden: true, name: 'Fail' }).click();
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Stand-ins' })).toHaveAttribute('aria-selected', 'true');
  });

  it('hides navigation for a single section', async () => {
    render(page(true));
    expect(await screen.findByRole('region', { name: 'Approval chain' })).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'On this page' })).not.toBeInTheDocument();
  });

  it('changes sections with the arrow keys', async () => {
    const user = userEvent.setup();
    render(page());
    const first = await screen.findByRole('tab', { name: 'Approval chain' });
    first.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Stand-ins' })).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: 'Stand-ins' })).toBeVisible();
  });

  it('frames rows and keeps section actions in the footer', () => {
    render(<SettingsSection title="General" description="Preferences" action={<button>Save changes</button>}><SettingRow label="Name" help="Display name"><input aria-label="Name" /></SettingRow></SettingsSection>);
    const section = screen.getByRole('region', { name: 'General' });
    expect(section.querySelector('[data-slot=settings-rows]')).toContainElement(screen.getByLabelText('Name'));
    expect(section.querySelector('[data-slot=settings-header]')).toContainElement(within(section).getByText('Preferences'));
    expect(section.querySelector('[data-slot=settings-footer]')).toContainElement(screen.getByRole('button', { name: 'Save changes' }));
  });

  it('can retain an accessible section name without repeating the page heading', () => {
    render(<SettingsSection title="Modules" hideTitle description="Module preferences"><SettingRow label="Name"><input aria-label="Name" /></SettingRow></SettingsSection>);
    const section = screen.getByRole('region', { name: 'Modules' });
    expect(within(section).getByRole('heading', { name: 'Modules' })).toHaveClass('sr-only');
    expect(within(section).getByText('Module preferences')).toBeVisible();
  });

  it('can use the enclosing navigation without rendering a second section list', () => {
    render(<SettingsPage title="All settings" navLabel="Sections" showNavigation={false}><SettingsSection title="Access"><SettingRow label="Name"><input aria-label="Name" /></SettingRow></SettingsSection></SettingsPage>);
    expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Access' })).toContainElement(screen.getByLabelText('Name'));
  });

  it('can keep section shortcuts above the card when the page already has side navigation', async () => {
    render(<SettingsPage title="Setup" navLabel="Sections" navigationPosition="top"><SettingsSection title="Access"><SettingRow label="Name"><input aria-label="Name" /></SettingRow></SettingsSection><SettingsSection title="Other" /></SettingsPage>);
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    expect(await within(nav).findByRole('tab', { name: 'Access' })).toBeInTheDocument();
    expect(within(nav).getByRole('tablist')).not.toHaveClass('lg:flex-col');
  });

  it('places one shared read-only notice before the first section rows', async () => {
    render(<SettingsPage title="Setup" navLabel="Sections" showNavigation={false} readOnlyNotice="Only an Admin can change this."><SettingsSection title="Access"><SettingRow label="Name"><input aria-label="Name" /></SettingRow></SettingsSection></SettingsPage>);
    const section = screen.getByRole('region', { name: 'Access' });
    const notice = await within(section).findByText('Only an Admin can change this.');
    expect(notice.closest('[data-slot=settings-page-notice]')).toBeInTheDocument();
    expect(section.querySelector('[data-slot=settings-page-notice]')?.nextElementSibling).toHaveAttribute('data-slot', 'settings-rows');
  });

  it('keeps the first-section notice with its section when another tab opens', async () => {
    render(<SettingsPage title="Setup" navLabel="Sections" readOnlyNotice="Only an Admin can change this."><SettingsSection title="Admin settings" /><SettingsSection title="Personal settings" /></SettingsPage>);
    expect(await screen.findByText('Only an Admin can change this.')).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Personal settings' }));
    expect(screen.getByText('Only an Admin can change this.')).not.toBeVisible();
    expect(screen.getByRole('tabpanel', { name: 'Personal settings' })).not.toHaveTextContent('Only an Admin can change this.');
  });

  it('keeps the switch associated with its left-hand label and description', () => {
    render(<SettingSwitch label="Revenue" consequence="Show daily revenue." checked={false} onChange={() => {}} controlPosition="end" />);
    const control = screen.getByRole('switch', { name: 'Revenue' });
    expect(control).toHaveAccessibleDescription('Show daily revenue.');
    expect(control.parentElement).toHaveClass('md:col-start-2');
    expect(control.parentElement).toHaveClass('md:justify-self-start');
  });

  it('the nav drops a section that stops rendering', async () => {
    const { rerender } = render(page());
    const nav = screen.getByRole('navigation', { name: 'On this page' });
    await within(nav).findByRole('tab', { name: 'Stand-ins' });
    rerender(page(true));
    expect(await screen.findByRole('region', { name: 'Approval chain' })).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'On this page' })).not.toBeInTheDocument();
  });
});
