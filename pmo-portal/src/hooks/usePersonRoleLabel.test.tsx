import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import i18n from '@/src/lib/i18n';
import { usePersonRoleLabel } from './usePersonRoleLabel';

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

describe('usePersonRoleLabel (#3193)', () => {
  it('names a person by their job role, not their access level', () => {
    const { result } = renderHook(() => usePersonRoleLabel());
    expect(result.current({ role: 'Engineer', built_in_role: 'quantity_surveyor' })).toBe('Quantity Surveyor');
    expect(result.current({ role: 'Engineer', built_in_role: 'lead_engineer' })).toBe('Lead Engineer');
  });

  it('names the job role in Bahasa for a Bahasa viewer', async () => {
    await i18n.changeLanguage('id');
    const { result } = renderHook(() => usePersonRoleLabel());
    expect(result.current({ role: 'Engineer', built_in_role: 'quantity_surveyor' })).toBe('Juru Ukur Kuantitas');
  });

  it('falls back to the access level for a person with no job role, or an unknown one', () => {
    const { result } = renderHook(() => usePersonRoleLabel());
    expect(result.current({ role: 'Project Manager', built_in_role: null })).toBe('Project Manager');
    expect(result.current({ role: 'Finance' })).toBe('Finance');
    expect(result.current({ role: 'Engineer', built_in_role: 'not_a_role' })).toBe('Engineer');
  });
});
