import React from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { BahasaProvider } from '@/test/bahasa';
import { ORG_SETTINGS, orgSettingKeys, ORG_SETTING_GROUPS } from '@/src/lib/orgSettingsCatalogue';

/** #2746 AC-OSM-033: the page lists every catalogue setting by job group, shows on/off where a read exists, and links to where it is changed. */
const h = vi.hoisted(() => ({ canView: true, switches: {} as Record<string, boolean | undefined>, leave: undefined as unknown }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canView }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: (key: string) => ({ data: h.switches[key] }) }));
vi.mock('./allSettingsStatus', () => ({ STATUS_HOOKS: { threeWayMatch: () => h.leave } }));
vi.mock('../Administration', () => ({ AdministrationAllSettingsFrame: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
import AllSettings from './AllSettings';

const view = (ui: React.ReactNode = <AllSettings />) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('AllSettings (AC-OSM-033)', () => {
  beforeEach(() => { h.canView = true; h.switches = {}; h.leave = undefined; });

  it('explains that the overview is read-only in the first settings card', async () => {
    view();
    const note = await screen.findByText('View only. Open a setting to see who can change it.');
    expect(note).toHaveAttribute('data-slot', 'settings-readonly-notice');
  });

  it('lists every setting once, in its job group, each linking to where it is changed', () => {
    view();
    for (const group of ORG_SETTING_GROUPS) expect(screen.getAllByRole('heading', { level: 2 }).some((el) => el.id === `all-settings-${group}`)).toBe(true);
    const links = screen.getAllByRole('link');
    const listed = orgSettingKeys.filter((key) => !('hiddenWhileOff' in ORG_SETTINGS[key]));
    expect(links).toHaveLength(listed.length);
    for (const key of listed) expect(links.some((a) => a.getAttribute('href') === ORG_SETTINGS[key].route)).toBe(true);
  });

  it.each([false, undefined])('says nothing about payment requests while the switch reads %s', (on) => {
    h.switches = { paymentRequests: on };
    view();
    expect(screen.queryByText('Payment requests')).toBeNull();
  });

  it('lists payment requests once the switch is on', () => {
    h.switches = { paymentRequests: true };
    view();
    const link = screen.getByRole('link', { name: 'Payment requests' });
    expect(link).toHaveAttribute('href', '/administration/setup-workflows#payment-requests');
    expect(within(link.closest('li') as HTMLElement).getByText('On')).toBeInTheDocument();
  });

  it('shows On or Off for a switch read through the module, and nothing while it is unread', () => {
    h.switches = { modulePeopleCrews: true, moduleSiteDay: false };
    view();
    const row = (name: string) => screen.getByRole('link', { name }).closest('li') as HTMLElement;
    expect(within(row('Module: people and crews')).getByText('On')).toBeInTheDocument();
    expect(within(row('Module: site day')).getByText('Off')).toBeInTheDocument();
    expect(within(row('Module: stock')).queryByText(/^(On|Off)$/)).toBeNull();
  });

  it('shows the settings that are on for every organisation as such, and reads none of them', () => {
    view();
    const row = (name: string) => screen.getByRole('link', { name }).closest('li') as HTMLElement;
    for (const name of ['Crew loans', 'Leave requests', 'Daily safety records', 'Purchase types']) expect(within(row(name)).getByText('On for everyone')).toBeInTheDocument();
    expect(within(row('Hide prices from requesters')).queryByText('On for everyone')).toBeNull();
  });

  it('reads a setting that is not on the module through its own hook', () => {
    h.leave = true;
    view();
    expect(within(screen.getByRole('link', { name: 'Three-way match' }).closest('li') as HTMLElement).getByText('On')).toBeInTheDocument();
  });

  it('says who can change each setting', () => {
    view();
    expect(within(screen.getByRole('link', { name: 'Labour cost' }).closest('li') as HTMLElement).getByText('Admin, Finance')).toBeInTheDocument();
  });

  it('shows a person without access a notice and no settings', () => {
    h.canView = false;
    view();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByText(/You don't have access/)).toBeInTheDocument();
  });

  it('reads in Bahasa Indonesia', () => {
    render(<BahasaProvider><MemoryRouter><AllSettings /></MemoryRouter></BahasaProvider>);
    expect(screen.getByRole('heading', { name: 'Semua pengaturan' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pinjaman kru' })).toHaveAttribute('href', ORG_SETTINGS.crewLoans.route);
    expect(screen.getByRole('heading', { name: 'Pembelian' })).toBeInTheDocument();
  });
});

it('links the stock issue rule and equipment settings to the section save bar', () => {
  h.canView = true;
  view();
  for (const [name, path] of [
    ['Site reports post stock', '/administration/stock-transfers'],
    ['Monthly equipment plan', '/administration/equipment-plan'],
    ['Equipment targets', '/administration/equipment-targets'],
  ]) {
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', path);
  }
});
