import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { SettingsPage } from './SettingsPage';
import { SettingsSection } from '../blocks/SettingsSection';
import { SettingRow } from '../blocks/SettingRow';

const page = (hideSecond = false) => (
  <SettingsPage title="Material request settings" navLabel="On this page" action={<button type="button">Save</button>}>
    <SettingsSection title="Approval chain" description="Steps run in order.">
      <SettingRow label="Time" help="Sent before this time."><input aria-label="Time" /></SettingRow>
    </SettingsSection>
    {!hideSecond && <SettingsSection title="Stand-ins"><SettingRow label="Person"><input aria-label="Person" /></SettingRow></SettingsSection>}
  </SettingsPage>
);

describe('SettingsPage', () => {
  it('names the page, lists each section in a nav, and keeps one save place', async () => {
    render(page());
    expect(screen.getByRole('heading', { level: 1, name: 'Material request settings' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'On this page' });
    expect(await within(nav).findByRole('button', { name: 'Approval chain' })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Stand-ins' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1);
    expect(screen.getByRole('region', { name: 'Stand-ins' }).querySelector('[data-slot="settings-footer"]')).toContainElement(screen.getByRole('button', { name: 'Save' }));
  });

  it('a section is a region named by its heading, and a row shows label and help beside its field', () => {
    render(page());
    const region = screen.getByRole('region', { name: 'Approval chain' });
    expect(within(region).getByText('Steps run in order.')).toBeInTheDocument();
    expect(within(region).getByText('Sent before this time.')).toBeInTheDocument();
    expect(within(region).getByLabelText('Time')).toBeInTheDocument();
  });

  it('frames rows and keeps section actions in the footer', () => {
    render(<SettingsSection title="General" description="Preferences" action={<button>Save changes</button>}><SettingRow label="Name" help="Display name"><input aria-label="Name" /></SettingRow></SettingsSection>);
    const section = screen.getByRole('region', { name: 'General' });
    expect(section.querySelector('[data-slot=settings-rows]')).toContainElement(screen.getByLabelText('Name'));
    expect(section.querySelector('[data-slot=settings-footer]')).toContainElement(screen.getByRole('button', { name: 'Save changes' }));
  });

  it('can use the enclosing navigation without rendering a second section list', () => {
    render(<SettingsPage title="All settings" navLabel="Sections" showNavigation={false}><SettingsSection title="Access"><SettingRow label="Name"><input aria-label="Name" /></SettingRow></SettingsSection></SettingsPage>);
    expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Access' })).toContainElement(screen.getByLabelText('Name'));
  });

  it('the nav drops a section that stops rendering', async () => {
    const { rerender } = render(page());
    const nav = screen.getByRole('navigation', { name: 'On this page' });
    await within(nav).findByRole('button', { name: 'Stand-ins' });
    rerender(page(true));
    await within(nav).findByRole('button', { name: 'Approval chain' });
    expect(within(nav).queryByRole('button', { name: 'Stand-ins' })).toBeNull();
  });
});
