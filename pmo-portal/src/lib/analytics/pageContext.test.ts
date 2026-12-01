/**
 * The page vocabulary on an analytics event (owner ruling, 1 Dec 2026; map #3277): nav group >
 * module > page > section. The route map owns the values; this only publishes them, and refuses
 * anything outside the agreed set so a typo can never become a new PostHog category.
 */
import { describe, expect, it } from 'vitest';
import { pageContextProperties } from './pageContext';

describe('pageContextProperties — the agreed words, or nothing', () => {
  it('publishes module, page_type and section exactly as the map names them', () => {
    expect(
      pageContextProperties({ module: 'work-orders', page_type: 'record', section: 'claims' }),
    ).toEqual({ module: 'work-orders', page_type: 'record', section: 'claims' });
  });

  it('publishes the ruled nav group names (measurement-contract.spec.md + hr, administration, auth)', () => {
    for (const group of ['Delivery', 'Sales', 'Finance', 'My work', 'HR', 'Administration', 'Auth']) {
      expect(pageContextProperties({ nav_group: group }).nav_group).toBe(
        group.toLowerCase().replace(/\s+/g, '-'),
      );
    }
  });

  it('publishes a page type only from the four agreed kinds', () => {
    for (const type of ['list', 'record', 'form', 'dashboard']) {
      expect(pageContextProperties({ page_type: type }).page_type).toBe(type);
    }
    expect(pageContextProperties({ page_type: 'tab' })).toEqual({});
    expect(pageContextProperties({ page_type: 'Detail page' })).toEqual({});
  });

  it('publishes a tab as its section — the pre-ruling tab_id is the same thing', () => {
    expect(pageContextProperties({ module: 'projects', tab_id: 'budget' })).toEqual({
      module: 'projects',
      section: 'budget',
    });
  });

  it('prefers section over tab_id when the map carries both', () => {
    expect(pageContextProperties({ section: 'claims', tab_id: 'legacy' }).section).toBe('claims');
  });

  it('drops an unknown nav group rather than inventing a fifth one', () => {
    expect(pageContextProperties({ nav_group: 'Operations' })).toEqual({});
  });

  it('never publishes a record id, an email or a person name as a module or section', () => {
    for (const bad of ['d0000000-0000-0000-0000-000000000001', 'alice@acme.test', 'Alice Manager', '']) {
      expect(pageContextProperties({ module: bad, section: bad })).toEqual({});
    }
  });

  it('is empty for a map that names nothing (the map predates the ruling)', () => {
    expect(pageContextProperties({})).toEqual({});
    expect(pageContextProperties({ module: 'projects' })).toEqual({ module: 'projects' });
    expect(pageContextProperties(null)).toEqual({});
    expect(pageContextProperties(undefined)).toEqual({});
  });
});
