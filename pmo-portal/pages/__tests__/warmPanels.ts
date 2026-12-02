import { SECTION_PANELS } from '../admin/panels';
import type { AdministrationSection } from '../admin/sectionLabels';

/**
 * Each Administration section's panel is its own chunk (#3243). A shell test that renders a section and
 * then asserts inside a timed step must import that panel FIRST, so the step measures the shell rather
 * than the test runner transforming the panel's module graph.
 */
export async function warmAdministrationPanels(sections?: AdministrationSection[]): Promise<void> {
  const wanted = sections ?? (Object.keys(SECTION_PANELS) as AdministrationSection[]);
  await Promise.all(wanted.map((section) => SECTION_PANELS[section].preload()));
}
