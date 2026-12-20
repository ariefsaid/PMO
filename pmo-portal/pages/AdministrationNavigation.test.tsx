import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { AdministrationNavigation } from './Administration';

const viewport = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => viewport.desktop }));

function Location() { return <span data-testid="path">{useLocation().pathname}</span>; }
function mount() {
  return render(<MemoryRouter initialEntries={['/administration/projects']}>
    <AdministrationNavigation section="projects" sections={['people', 'projects']} isOperator={false} label={(id) => id} showAllSettings />
    <Location />
  </MemoryRouter>);
}

describe('Administration navigation', () => {
  it('groups route links and the current project groups in one desktop list', () => {
    viewport.desktop = true;
    mount();
    const nav = screen.getByRole('navigation', { name: 'Administration sections' });
    expect(within(nav).getByRole('link', { name: 'projects' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'people' })).toHaveAttribute('href', '/administration/people');
    expect(within(nav).getByRole('link', { name: 'Numbering and project lists' })).toHaveAttribute('href', '/administration/projects#projects-numbering');
    expect(within(nav).getByRole('link', { name: 'All settings' })).toHaveAttribute('href', '/administration/all-settings');
  });

  it('shows both purchasing settings as Administration sections', () => {
    viewport.desktop = true;
    render(<MemoryRouter><AdministrationNavigation section="purchase-types" sections={['purchase-types', 'material-requests']} isOperator={false} label={(id) => id} showWorkLinks /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'purchase-types' })).toHaveAttribute('href', '/administration/purchase-types');
    expect(screen.getByRole('link', { name: 'material-requests' })).toHaveAttribute('href', '/administration/material-requests');
    expect(screen.queryByRole('link', { name: 'Purchase types' })).not.toBeInTheDocument();
  });

  it('uses one picker to navigate on a phone', () => {
    viewport.desktop = false;
    mount();
    fireEvent.change(screen.getByRole('combobox', { name: 'Administration sections' }), { target: { value: 'people' } });
    expect(screen.getByTestId('path')).toHaveTextContent('/administration/people');
  });

  it('scrolls to an All settings group without navigating away', () => {
    viewport.desktop = false;
    render(<MemoryRouter initialEntries={['/administration/all-settings']}>
      <AdministrationNavigation section="all-settings" sections={['people', 'projects']} isOperator={false} label={(id) => id} showAllSettings />
      <Location />
    </MemoryRouter>);
    const picker = screen.getByRole('combobox', { name: 'Administration sections' });
    const option = within(picker).getAllByRole('option').find((item) => (item as HTMLOptionElement).value.startsWith('#')) as HTMLOptionElement;
    const target = document.createElement('div');
    target.id = option.value.slice(1);
    target.scrollIntoView = vi.fn();
    document.body.append(target);
    fireEvent.change(picker, { target: { value: option.value } });
    expect(target.scrollIntoView).toHaveBeenCalled();
    expect(screen.getByTestId('path')).toHaveTextContent('/administration/all-settings');
    target.remove();
  });
});
