import type { AdministrationSection } from '../sectionLabels';

/** What a section panel receives from the shell: the section labels, and the two ids the operator and credit pages need. */
export interface PanelProps {
  label: (id: AdministrationSection) => string;
  isOperator: boolean;
  orgId: string;
}
