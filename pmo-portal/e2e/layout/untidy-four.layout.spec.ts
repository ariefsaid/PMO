// @e2e-isolation: read-only — layout measurements of the four untidy screens (#3551); the add-row form is opened but never saved.
import { registerLayoutSweep } from '../support/layout-sweep';

registerLayoutSweep({ path: '/stock/at-risk', label: 'stock-at-risk', icons: false, ready: (page) => page.getByRole('heading', { name: 'At risk', exact: true }) });
registerLayoutSweep({ path: '/equipment/availability', label: 'equipment-availability', icons: false, ready: (page) => page.getByRole('heading', { name: 'Availability', exact: true }) });
registerLayoutSweep({
  path: '/equipment?view=hours',
  label: 'equipment-hours-log',
  icons: false,
  ready: (page) => page.getByRole('heading', { name: 'Hours log', exact: true }),
  prepare: async (page) => { await page.getByRole('button', { name: 'Add row', exact: true }).click(); await page.locator('[data-field-row]').waitFor(); },
});
