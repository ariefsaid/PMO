import { describe, expect, it } from 'vitest';
import { tabId, tabPanelId } from './tabIds';

describe('tab ids', () => {
  it('builds one id for the tab and one for its panel from the same base and value', () => {
    expect(tabId('wo', 'materials')).toBe('wo-tab-materials');
    expect(tabPanelId('wo', 'materials')).toBe('wo-tabpanel-materials');
  });

  it('keeps the ids of two screens apart', () => {
    expect(tabId('company-detail', 'contacts')).not.toBe(tabId('contact-detail', 'contacts'));
  });
});
