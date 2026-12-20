import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { AdministrationNavigation } from './Administration';
import { administrationNavigationSections, canEnterAdministrationSection, type AdministrationAccess } from '@/src/components/shell/navRegistry';

const viewport = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => viewport.desktop }));
const admin: AdministrationAccess = { isAdminViewer: true, isFinance: false, isOperator: false, canViewPeople: true, canFx: true, canManageCostAttribution: true, canManageDocumentCategories: true, canManageTaskTemplates: true, canManageScheduledReports: true };
const finance: AdministrationAccess = { ...admin, isAdminViewer: false, isFinance: true, canManageDocumentCategories: false, canManageTaskTemplates: false, canManageScheduledReports: false };
function Location() { return <span data-testid="location">{useLocation().pathname}{useLocation().search}</span>; }
function mount(access: AdministrationAccess) {
  return render(<MemoryRouter><AdministrationNavigation section="people" sections={administrationNavigationSections(access)} isOperator={false} label={(id) => ({ 'stock-transfers': 'Stock transfers and reservations', 'stock-receiving': 'Order-based receiving', 'equipment-plan': 'Monthly equipment plan', 'equipment-targets': 'Equipment targets', 'setup-workflows': 'Work order import and opening balances' } as Record<string, string>)[id] ?? id} showAllSettings={access.isAdminViewer} showWorkLinks={access.isAdminViewer} /><Location /></MemoryRouter>);
}
describe('Administration groups and entry gates', () => {
  it.each([
    ['Billing target and currency', '/finance/billing-plan'],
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
    expect(administrationNavigationSections(finance)).toEqual(['people', 'document-types', 'exchange-rates', 'cost-attribution']);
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
});
