import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { RecordShell } from '../RecordShell';
import { RecordHeader } from '../RecordHeader';
import { SettingsPage } from '../SettingsPage';
import { SettingsSection } from '../../blocks/SettingsSection';
import { SettingRow } from '../../blocks/SettingRow';
import { breadcrumbForPath, canOpenBreadcrumbParent, recordLabelForPath } from '../../shell/routeMatch';

const viewport = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => viewport.desktop }));

describe('record frame', () => {
  it('uses the top bar for page navigation', () => {
    render(<MemoryRouter><RecordShell parentInBreadcrumb trail={[{ label: 'Companies', href: '/companies' }, { label: 'Acme' }]} back={{ label: 'Companies', onBack: vi.fn(), testId: 'original-back' }} header={<RecordHeader name="Acme" status="Active" />} items={[]} value="overview" onChange={() => {}} ariaLabel="Sections" idBase="record"><p>Body</p></RecordShell></MemoryRouter>);
    expect(screen.queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
    // jsdom reads no media query, so the class is the check: hidden on a wide page, shown where the top bar drops the parent.
    expect(within(screen.getByTestId('original-back')).getByRole('button', { name: /back to companies/i }).parentElement).toHaveClass('hidden', 'max-[1100px]:flex');
  });

  it('shows the back link at every width where the top bar drops the parent', () => {
    render(<MemoryRouter><RecordShell parentInBreadcrumb trail={[{ label: 'Harbour', href: '/projects/p1' }, { label: 'Acme' }]} back={{ label: 'Harbour', onBack: vi.fn(), testId: 'phone-back' }} header={<RecordHeader name="Acme" status="Active" />} items={[]} value="overview" onChange={() => {}} ariaLabel="Sections" idBase="record"><p>Body</p></RecordShell></MemoryRouter>);
    expect(screen.getByTestId('phone-back')).not.toHaveClass('sm:hidden');
    expect(screen.getByTestId('phone-back')).not.toHaveAttribute('hidden');
    expect(screen.getByRole('button', { name: /back to harbour/i })).toBeInTheDocument();
  });

  it('does not duplicate the page path below the top bar', () => {
    render(<MemoryRouter><RecordShell trail={[{ label: 'Harbour', href: '/projects/p1' }, { label: 'WO-1' }]} header={<RecordHeader name="WO-1" status="Issued" />} items={[]} value="overview" onChange={() => {}} ariaLabel="Sections" idBase="record"><p>Body</p></RecordShell></MemoryRouter>);
    expect(screen.queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
  });

  it('places the record number between the title and status', () => {
    render(<RecordHeader name="Cable" recordNumber="PO-2041" status="Draft" />);
    const heading = screen.getByRole('heading', { name: 'Cable' });
    expect(heading.parentElement).toHaveTextContent('CablePO-2041Draft');
  });

  it('keeps all phone actions behind one action trigger', async () => {
    viewport.desktop = false;
    const run = vi.fn();
    render(<RecordHeader name="A long company name" status="Active" primaryAction={<button onClick={run}>Edit</button>} menuItems={[{ key: 'archive', label: 'Archive', onSelect: run }]} />);
    expect(screen.getByRole('heading', { name: 'A long company name' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Archive' })).toBeInTheDocument();
    viewport.desktop = true;
  });

  it('keeps the phone decision actions visible while secondary actions use the menu', async () => {
    viewport.desktop = false;
    render(<RecordHeader name="Expense" status="Submitted" mobileActionsPersistent actions={<><button>Reject</button><button>Approve</button></>} menuItems={[{ key: 'history', label: 'History', onSelect: vi.fn() }]} />);
    expect(screen.getByRole('button', { name: 'Approve' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('button', { name: 'History' })).toBeVisible();
    viewport.desktop = true;
  });

  it('keeps extra facts available through details', async () => {
    render(<RecordHeader name="Order" status="Open" stats={['One', 'Two', 'Three', 'Four'].map((label) => ({ label, value: label + ' value' }))} />);
    expect(screen.queryByText('Four value')).not.toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Show details' }));
    expect(screen.getByText('Four value')).toBeVisible();
  });

  it('uses one frame for a settings section', () => {
    render(<MemoryRouter><SettingsPage title="Settings" navLabel="Sections"><SettingsSection title="Preferences"><SettingRow label="Language"><input aria-label="Language" /></SettingRow></SettingsSection></SettingsPage></MemoryRouter>);
    const section = screen.getByRole('region', { name: 'Preferences' });
    expect(section.querySelectorAll('[data-slot="card"]')).toHaveLength(0);
    expect(within(section).getByLabelText('Language')).toBeInTheDocument();
  });

  it('links the work order project and never displays a loading crumb', () => {
    const parts = breadcrumbForPath('/work-orders/w1', 'WO-1', undefined, true, undefined, '', { id: 'p1', name: 'Harbour' });
    expect(parts.map((p) => p.label)).toEqual(['Projects', 'Harbour', 'WO-1']);
    expect(parts[1].href).toBe('/projects/p1');
    expect(breadcrumbForPath('/incidents/i1').map((p) => p.label)).not.toContain('Loading…');
    expect(breadcrumbForPath('/equipment/assets/a1', 'EQ-1').map((p) => p.label)).toContain('Assets');
    expect(recordLabelForPath('/equipment/assets/a1', { equipmentAssets: [{ id: 'a1', name: 'Excavator', code: 'EQ-1' }] })).toBe('EQ-1');
  });

  it('keeps the page trail when the real role cannot open the top-bar parent', () => {
    expect(canOpenBreadcrumbParent('/finance/receivables', 'Project Manager')).toBe(false);
    expect(canOpenBreadcrumbParent('/finance/receivables', 'Executive')).toBe(true);
    expect(canOpenBreadcrumbParent('/companies', 'Engineer')).toBe(false);
  });
});
