import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { AdministrationNavigation } from './Administration';
import { administrationNavigationSections, canEnterAdministrationSection, type AdministrationAccess } from '@/src/components/shell/navRegistry';

const viewport = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => viewport.desktop }));
const admin: AdministrationAccess = { isAdminViewer: true, isFinance: false, isOperator: false, canViewPeople: true, canFx: true, canManageCostAttribution: true, canViewLabourCost: true, canManageFuelPrice: true, canManageDocumentCategories: true, canManageTaskTemplates: true, canManageScheduledReports: true };
const finance: AdministrationAccess = { ...admin, isAdminViewer: false, isFinance: true, canManageDocumentCategories: false, canManageTaskTemplates: false, canManageScheduledReports: false };
function Location() { return <span data-testid="location">{useLocation().pathname}{useLocation().search}</span>; }
function mount(access: AdministrationAccess, entry = '/administration/people', section: string = 'people') {
  return render(<MemoryRouter initialEntries={[entry]}><AdministrationNavigation section={section as never} sections={administrationNavigationSections(access)} isOperator={false} label={(id) => ({ 'stock-transfers': 'Stock transfers and reservations', 'stock-receiving': 'Order-based receiving', 'equipment-plan': 'Monthly equipment plan', 'equipment-targets': 'Equipment targets', 'setup-workflows': 'Work order import and opening balances' } as Record<string, string>)[id] ?? id} showAllSettings={access.isAdminViewer} showWorkLinks={access.isAdminViewer} /><Location /></MemoryRouter>);
}
describe('Administration groups and entry gates', () => {
  it.each([
    ['Billing target and steps', '/finance/billing-plan'],
    ['Billing steps', '/finance/billing-board'],
    ['Crew tool reports', '/crews?view=tools'],
  ])('links to %s on its work page without expanding Administration access', (name, path) => {
    viewport.desktop = true;
    const desktop = mount(admin);
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', path);
    desktop.unmount();
    viewport.desktop = false;
    const phone = mount(admin);
    const picker = screen.getByRole('combobox', { name: 'Administration sections' });
    expect(within(picker).getByRole('option', { name })).toHaveValue(path);
    fireEvent.change(picker, { target: { value: path } });
    expect(screen.getByTestId('location')).toHaveTextContent(path);
    phone.unmount();
    const restricted = mount(finance);
    expect(screen.queryByRole('option', { name })).not.toBeInTheDocument();
    restricted.unmount();
    viewport.desktop = true;
    mount(finance);
    expect(screen.queryByRole('link', { name })).not.toBeInTheDocument();
  });
  it('lists nine groups and working temporary work-page links for an admin', () => {
    viewport.desktop = true; mount(admin);
    const nav = screen.getByRole('navigation', { name: 'Administration sections' });
    for (const name of ['People and access', 'Finance', 'Purchasing', 'Stock', 'Projects and sites', 'Equipment', 'General', 'Connections', 'Plan']) expect(within(nav).getByText(name)).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Stock transfers and reservations' })).toHaveAttribute('href', '/administration/stock-transfers');
    expect(within(nav).getByRole('link', { name: 'Order-based receiving' })).toHaveAttribute('href', '/administration/stock-receiving');
    for (const id of ['leave-phone', 'site-clearance', 'quantity-limit']) expect(within(nav).getByRole('link', { name: id })).toHaveAttribute('href', `/administration/${id}`);
    expect(within(nav).getByRole('link', { name: 'Monthly equipment plan' })).toHaveAttribute('href', '/administration/equipment-plan');
    expect(within(nav).getByRole('link', { name: 'Equipment targets' })).toHaveAttribute('href', '/administration/equipment-targets');
  });
  it('offers the same eligible destinations in the phone picker', () => {
    viewport.desktop = false; mount(admin);
    const picker = screen.getByRole('combobox', { name: 'Administration sections' });
    expect(within(picker).getByRole('option', { name: 'Stock transfers and reservations' })).toHaveValue('stock-transfers');
    expect(within(picker).getByRole('option', { name: 'Order-based receiving' })).toHaveValue('stock-receiving');
    fireEvent.change(picker, { target: { value: 'stock-transfers' } });
    expect(screen.getByTestId('location')).toHaveTextContent('/administration/stock-transfers');
  });
  it('offers the setup section to Admin but not Finance', () => {
    viewport.desktop = true; const rendered = mount(admin);
    expect(screen.getByRole('link', { name: 'Work order import and opening balances' })).toHaveAttribute('href', '/administration/setup-workflows');
    rendered.unmount(); mount(finance);
    expect(screen.queryByRole('link', { name: 'Work order import and opening balances' })).toBeNull();
    expect(canEnterAdministrationSection('setup-workflows', finance)).toBe(false);
  });
  it('keeps Finance section and direct-entry gates and hides admin work links', () => {
    viewport.desktop = true; mount(finance);
    expect(administrationNavigationSections(finance)).toEqual(['people', 'document-types', 'exchange-rates', 'labour-cost', 'fuel-price', 'cost-attribution']);
    // An Admin has the same card in Project setup.
    expect(administrationNavigationSections(admin)).not.toContain('fuel-price');
    expect(canEnterAdministrationSection('fuel-price', finance)).toBe(true);
    expect(administrationNavigationSections({ ...finance, canManageFuelPrice: false })).not.toContain('fuel-price');
    expect(canEnterAdministrationSection('fuel-price', { ...finance, canManageFuelPrice: false })).toBe(false);
    expect(canEnterAdministrationSection('projects', finance)).toBe(false);
    expect(canEnterAdministrationSection('accounting', finance)).toBe(false);
    expect(canEnterAdministrationSection('stock-transfers', finance)).toBe(false);
    expect(canEnterAdministrationSection('stock-receiving', finance)).toBe(false);
    expect(canEnterAdministrationSection('exchange-rates', finance)).toBe(true);
    expect(screen.queryByRole('link', { name: 'Stock transfers and reservations' })).not.toBeInTheDocument();
  });
  it('keeps Finance work links out of the phone picker', () => {
    viewport.desktop = false; mount(finance);
    const picker = screen.getByRole('combobox', { name: 'Administration sections' });
    expect(within(picker).queryByRole('option', { name: 'Stock transfers and reservations' })).not.toBeInTheDocument();
    expect(within(picker).getByRole('option', { name: 'exchange-rates' })).toBeInTheDocument();
  });
  const groupLinks = (name: string) => {
    const nav = screen.getByRole('navigation', { name: 'Administration sections' });
    return within(within(nav).getByText(name).parentElement as HTMLElement).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);
  };
  it('lists the accounting pages flat in their groups, with no Accounting setup parent', () => {
    viewport.desktop = true; mount(admin);
    const nav = screen.getByRole('navigation', { name: 'Administration sections' });
    expect(within(nav).queryByRole('link', { name: 'Accounting setup' })).not.toBeInTheDocument();
    expect(groupLinks('Finance')).toEqual([
      ['Tax and fiscal year', '/administration/accounting'],
      ['Spend approvals', '/administration/accounting#accounting-approvals'],
      ['Costs and account mapping', '/administration/accounting#accounting-posting'],
      ['Payment requests', '/administration/accounting#accounting-payment-requests'],
      ['setup-workflows', '/administration/setup-workflows'],
      ['Billing target and steps', '/finance/billing-plan'],
      ['Billing steps', '/finance/billing-board'],
      ['exchange-rates', '/administration/exchange-rates'],
      ['labour-cost', '/administration/labour-cost'],
      ['cost-attribution', '/administration/cost-attribution'],
    ].map((row) => row[0] === 'setup-workflows' ? ['Work order import and opening balances', row[1]] : row));
    expect(groupLinks('Purchasing').map((row) => row[1])).toEqual([
      '/administration/purchase-types', '/administration/material-requests', '/administration/stock-receiving', '/administration/accounting#accounting-orders',
    ]);
    expect(groupLinks('Purchasing').map((row) => row[0])).toContain('Purchasing rules');
    expect(groupLinks('Stock').map((row) => row[1])).toEqual(['/administration/stock-transfers']);
    expect(groupLinks('Projects and sites').map((row) => row[1])[0]).toBe('/administration/projects');
  });
  it('draws billing as one entry and keeps the steps and the cost mapping as indented links under their parents', () => {
    viewport.desktop = true; mount(admin);
    const nav = screen.getByRole('navigation', { name: 'Administration sections' });
    const nested = (parent: string) => within(within(nav).getByRole('link', { name: parent }).closest('li') as HTMLElement).getAllByRole('link').slice(1).map((link) => [link.textContent, link.getAttribute('href')]);
    expect(within(nav).queryByRole('link', { name: 'Billing target and currency' })).not.toBeInTheDocument();
    expect(nested('Billing target and steps')).toEqual([['Billing steps', '/finance/billing-board']]);
    expect(nested('Spend approvals')).toEqual([['Costs and account mapping', '/administration/accounting#accounting-posting']]);
  });
  it('marks the open accounting page, and the first one for the bare or an old address', () => {
    viewport.desktop = true;
    const open = mount(admin, '/administration/accounting#accounting-approvals', 'accounting');
    expect(screen.getByRole('link', { name: 'Spend approvals' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Tax and fiscal year' })).not.toHaveAttribute('aria-current');
    open.unmount();
    const bare = mount(admin, '/administration/accounting', 'accounting');
    expect(screen.getByRole('link', { name: 'Tax and fiscal year' })).toHaveAttribute('aria-current', 'page');
    bare.unmount();
    mount(admin, '/administration/accounting#org-hide-prices', 'accounting');
    expect(screen.getByRole('link', { name: 'Purchasing rules' })).toHaveAttribute('aria-current', 'page');
  });
  it('draws the open item on the card background so it shows on the page background', () => {
    viewport.desktop = true; mount(admin, '/administration/accounting#accounting-approvals', 'accounting');
    expect(screen.getByRole('link', { name: 'Spend approvals' })).toHaveClass('bg-card');
  });
  it('offers the same flat items in the phone picker, and none to a role without the section', () => {
    viewport.desktop = false;
    const phone = mount(admin);
    const picker = screen.getByRole('combobox', { name: 'Administration sections' });
    expect(within(picker).queryByRole('option', { name: 'Accounting setup' })).not.toBeInTheDocument();
    expect(within(picker).getByRole('option', { name: 'Spend approvals' })).toHaveValue('/administration/accounting#accounting-approvals');
    expect(within(picker).getByRole('option', { name: 'Purchasing rules' })).toHaveValue('/administration/accounting#accounting-orders');
    phone.unmount();
    viewport.desktop = true; mount(finance);
    expect(screen.queryByRole('link', { name: 'Spend approvals' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Purchasing rules' })).not.toBeInTheDocument();
  });
});
