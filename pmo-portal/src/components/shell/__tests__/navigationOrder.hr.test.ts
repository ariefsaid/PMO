import { describe, it, expect } from 'vitest';
import { UserRole } from '@/types';
import { ALL_ITEMS } from '../Rail';
import { MODULES } from '../routeMatch';
import { FUNCTION_GROUP_ORDER, NAVIGATION_ORDER, ROLE_GROUP_ORDER, groupOrderForRole } from '../navigationOrder';

/**
 * #3275 — the HR group (owner ruling, 1 Dec 2026). People, Crews, Leave, Clearance and Expiring
 * documents share one group, Crews and Leave leave Delivery, and every role and every function
 * has the group placed so the menu never silently drops it.
 */
const HR_ITEMS = ['/people', '/crews', '/leave', '/clearance', '/expiring-documents'] as const;

describe('#3275 the HR rail group', () => {
  it.each(HR_ITEMS)('%s is a rail destination in the HR group', (path) => {
    const item = ALL_ITEMS.find((i) => i.to === path);
    expect(item?.group).toBe('HR');
  });

  it('Crews and Leave no longer sit in Delivery', () => {
    for (const path of ['/crews', '/leave']) {
      expect(ALL_ITEMS.find((i) => i.to === path)?.group).not.toBe('Delivery');
    }
  });

  it.each(HR_ITEMS)('%s is a real module, so the breadcrumb and the palette resolve it', (path) => {
    expect(MODULES.some((m) => m.path === path)).toBe(true);
    expect(NAVIGATION_ORDER).toContain(path);
  });

  it('every role places HR last, and the HR function places it first', () => {
    for (const role of Object.keys(ROLE_GROUP_ORDER)) {
      expect(ROLE_GROUP_ORDER[role]).toContain('HR');
      expect(groupOrderForRole(role)).toEqual(ROLE_GROUP_ORDER[role]);
    }
    for (const fn of Object.keys(FUNCTION_GROUP_ORDER)) expect(FUNCTION_GROUP_ORDER[fn]).toContain('HR');
    expect(FUNCTION_GROUP_ORDER.hr[0]).toBe('HR');
    // A person with no function key keeps a placed HR group too (the default order).
    expect(groupOrderForRole(UserRole.Admin, null)).toContain('HR');
  });
});
