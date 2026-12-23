import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useEquipmentTargets } from '@/src/hooks/useEquipmentTargets';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { SettingSlot } from '../SettingSlot';
import { EquipmentTargetSettings, EquipmentTargetsProvider } from '../../equipment/EquipmentTargets';

export default function EquipmentTargetsPanel() {
  const { t } = useTranslation();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const canConfigure = may('configure', 'equipmentAvailability', { record: { viewOnly: realRole !== effectiveRole } });
  const targets = useEquipmentTargets();
  const [problem, setProblem] = useState('');
  return <div data-testid="administration-panel-equipment-targets"><SettingsSection title={t('administration:adminShell.settingsCard', 'Settings')}><SettingSlot>
    {targets.isPending ? <ListState variant="loading" rows={3} /> : targets.isError ? <ListState variant="error" title={t('administration:equipmentTargets.loadError', 'Equipment targets could not be loaded.')} onRetry={() => void targets.refetch()} /> : <EquipmentTargetsProvider>{!canConfigure && <SettingsReadOnlyNotice>{t('administration:equipmentTargets.readOnly', 'Only an Admin, an Equipment Manager or a Project Manager can change these targets.')}</SettingsReadOnlyNotice>}{problem && <FormErrorStrip>{problem}</FormErrorStrip>}<EquipmentTargetSettings deferred readOnly={!canConfigure} onProblem={setProblem} /></EquipmentTargetsProvider>}
  </SettingSlot></SettingsSection></div>;
}
