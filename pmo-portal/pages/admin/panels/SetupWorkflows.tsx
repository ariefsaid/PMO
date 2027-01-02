import { SetupWorkflowSetting } from '@/src/components/finance/SetupWorkflowSetting';
import { HistoryImport } from '../../payment-requests/imports/HistoryImport';
import { RequestSettingsSection } from '../../payment-requests/settings/RequestSettingsSection';
import { StepSettingsSection } from '../../payment-requests/settings/StepSettingsSection';

export default function SetupWorkflowsPanel() {
  return <div data-testid="administration-panel-setup-workflows"><SetupWorkflowSetting /><RequestSettingsSection /><StepSettingsSection /><HistoryImport /></div>;
}
