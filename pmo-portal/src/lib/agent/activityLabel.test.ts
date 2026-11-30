/**
 * activityLabel unit tests — the activity trail's friendly present-tense phrasing.
 *
 * The raw step label ("Looking up projects…") is backend-driven (stepLabel in the
 * agent-chat handler). `friendlyActivity` rephrases it for the persistent trail so a
 * long run reads as reassuring, transparent progress rather than opaque jargon.
 * Pure function; never an authorization or persistence input.
 */
import { describe, it, expect } from 'vitest';
import { friendlyActivity } from './activityLabel';

describe('friendlyActivity', () => {
  it('AC-ACC-010 recognizes the final-answer verification step', () => {
    expect(friendlyActivity('Double-checking the answer…')).toBe('Double-checking the answer');
  });
  it('maps known query_entity targets to friendlier copy', () => {
    expect(friendlyActivity('Looking up projects…')).toBe('Checking your projects');
    expect(friendlyActivity('Looking up crm activities…')).toBe('Looking for CRM activity');
    expect(friendlyActivity('Looking up tasks…')).toBe('Checking tasks');
    expect(friendlyActivity('Looking up companies…')).toBe('Checking companies');
    expect(friendlyActivity('Looking up purchase orders…')).toBe('Checking purchase orders');
  });

  it('translates the catalog search, record read and action preparation labels for the user language', () => {
    const translated: Record<string, string> = {
      'activity.searchCatalog': 'Mencari di katalog',
      'activity.readingWorkOrders': 'Membaca perintah kerja',
      'activity.preparingMaterialRequest': 'Menyiapkan permintaan material',
    };
    const t = (key: string, options: Record<string, unknown>) => translated[key] ?? String(options.defaultValue ?? key);

    expect(friendlyActivity('Searching the catalog…', t)).toBe('Mencari di katalog');
    expect(friendlyActivity('Searching the catalog', t)).toBe('Mencari di katalog');
    expect(friendlyActivity('Reading work orders…', t)).toBe('Membaca perintah kerja');
    expect(friendlyActivity('Preparing a material request…', t)).toBe('Menyiapkan permintaan material');
  });

  it('falls back to "Looking up <entity>" for an unmapped entity', () => {
    expect(friendlyActivity('Looking up widgets…')).toBe('Looking up widgets');
  });

  it('strips the trailing ellipsis for non-lookup step labels', () => {
    expect(friendlyActivity('Logging an activity…')).toBe('Logging an activity');
    expect(friendlyActivity('Updating a task…')).toBe('Updating a task');
    expect(friendlyActivity('Building a view…')).toBe('Building a view');
    expect(friendlyActivity('Working…')).toBe('Working');
  });

  it('passes through labels that have no trailing ellipsis unchanged', () => {
    expect(friendlyActivity('Thinking')).toBe('Thinking');
  });
});
