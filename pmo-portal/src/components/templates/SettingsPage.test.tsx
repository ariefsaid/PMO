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
  });

  it('a section is a region named by its heading, and a row shows label and help beside its field', () => {
    render(page());
    const region = screen.getByRole('region', { name: 'Approval chain' });
    expect(within(region).getByText('Steps run in order.')).toBeInTheDocument();
    expect(within(region).getByText('Sent before this time.')).toBeInTheDocument();
    expect(within(region).getByLabelText('Time')).toBeInTheDocument();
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
