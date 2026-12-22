import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AdminSection } from './SettingSlot';

describe('AdminSection', () => {
  it('heads its card Settings, not the page title, and keeps its description and anchor', () => {
    render(<AdminSection id="projects-site" title="Daily site reports" description="Manage daily site report settings."><p>rows</p></AdminSection>);
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Daily site reports' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Daily site reports' })).toBeInTheDocument();
    expect(screen.getByText('Manage daily site report settings.')).toBeInTheDocument();
    expect(document.getElementById('projects-site')).toHaveAttribute('data-settings-group');
  });
});
