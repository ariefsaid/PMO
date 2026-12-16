/** AC-3094-001 (#3094): the account chip names the person's job role when one is set; the access level is only the fallback. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from 'i18next';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { setOrgRoleNames } from '@/src/hooks/useOrgRoleNames';
import type { Role } from '@/src/auth/AuthContext';

let user: { role: Role; built_in_role: string | null };
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-1', full_name: 'Pat Doe', org_id: 'org-1', ...user }, signOut: vi.fn() }),
}));
vi.mock('@/src/hooks/useTheme', () => ({ useTheme: () => ({ theme: 'light', setTheme: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({ data: {} }) }));

import { DeferredAccountMenu as AccountMenu } from '../DeferredAccountMenu';

function chip() {
  render(
    <MemoryRouter>
      <ImpersonationProvider realRole={user.role} demoEligibility="ineligible">
        <AccountMenu showIdentity />
      </ImpersonationProvider>
    </MemoryRouter>,
  );
  return screen.getByRole('button', { name: /account menu/i });
}

afterEach(async () => { vi.restoreAllMocks(); setOrgRoleNames({}); await i18n.changeLanguage('en'); });

describe('AccountMenu chip shows the job role (#3094)', () => {
  it.each([
    ['project_control_manager', 'Project Manager' as Role, 'Project Control Manager', 'Manajer Pengendalian Proyek'],
    ['storekeeper', 'Engineer' as Role, 'Storekeeper', 'Penjaga Gudang'],
    ['material_coordinator', 'Engineer' as Role, 'Material Coordinator', 'Koordinator Material'],
    ['site_supervisor', 'Engineer' as Role, 'Site Supervisor', 'Pengawas Lapangan'],
  ])('AC-3094-001: %s shows the job role, not the access level, in English and Bahasa Indonesia', async (key, role, en, id) => {
    user = { role, built_in_role: key };
    await i18n.changeLanguage('en');
    let view = chip();
    expect(view).toHaveTextContent(en);
    cleanup();
    await i18n.changeLanguage('id');
    view = chip();
    expect(view).toHaveTextContent(id);
  });

  it('AC-3094-001: the organisation\'s own name for the job role wins', () => {
    user = { role: 'Engineer', built_in_role: 'storekeeper' };
    setOrgRoleNames({ en: { storekeeper: 'Yard Lead' } });
    expect(chip()).toHaveTextContent('Yard Lead');
  });

  it('AC-3094-001: before i18next has a language the chip still renders (English), never crashes the shell', () => {
    user = { role: 'Engineer', built_in_role: 'storekeeper' };
    vi.spyOn(i18n, 'language', 'get').mockReturnValue(undefined as unknown as string);
    expect(chip()).toHaveTextContent('Storekeeper');
  });

  it('AC-3094-001: with no job role the chip falls back to the access level', () => {
    user = { role: 'Finance', built_in_role: null };
    expect(chip()).toHaveTextContent('Finance');
  });
});
