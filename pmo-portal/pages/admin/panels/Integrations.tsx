import React, { useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { SettingsSaveContext } from '@/src/components/admin/settingsSaveContext';
import { IntegrationsView } from '@/src/components/integrations/IntegrationsView';
import { FeedbackSurveysSetting } from '@/src/components/feedback/FeedbackSurveysSetting';
import { ScheduledReportsSetting } from '@/src/components/emailNotifications/ScheduledReportsSetting';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { AdminReadOnlyScope } from '@/src/components/admin/AdminReadOnlyScope';
import { usePermission } from '@/src/auth/usePermission';
import { SettingSlot } from '../SettingSlot';
import type { PanelProps } from './types';

/** Administration › Organization integrations, with the same page's organization settings view. Its own chunk (#3243). */
export default function IntegrationsPanel(_props: PanelProps) {
  const { t } = useTranslation('administration');
  const { hash } = useLocation();
  const [view, setView] = useState(hash === '#scheduled-reports-title' ? 'settings' : 'integrations');
  // The settings view reads its own data, so it starts when it is first shown and then stays (#3757).
  const [settingsShown, setSettingsShown] = useState(view === 'settings');
  if (view === 'settings' && !settingsShown) setSettingsShown(true);
  const saveContext = useContext(SettingsSaveContext);
  const may = usePermission();
  const readOnlySettings = !may('manage', 'orgFeedback') && !may('manage', 'orgEmailNotifications');
  return (
    <div data-testid="administration-panel-integrations" className="min-w-0">
      <div className="space-y-4">
        <ViewToggle semantics="toggle" ariaLabel={t('administration:connections.viewLabel', 'Organization setup view')} value={view} onChange={(next) => saveContext?.administration ? saveContext.guard(() => setView(next)) : setView(next)} options={[
          { value: 'integrations', label: t('admin.nav.integrations', 'Organization integrations') },
          { value: 'settings', label: t('administration:connections.settings', 'Organization settings') },
        ]} />
        <div hidden={view !== 'integrations'}><IntegrationsView /></div>
        {settingsShown && <div hidden={view !== 'settings'}><AdminReadOnlyScope readOnly={readOnlySettings}><SettingsSection title={t('administration:connections.settings', 'Organization settings')} hideTitle><SettingsSaveContext.Provider value={view === 'settings' ? saveContext : null}><SettingSlot><FeedbackSurveysSetting /></SettingSlot><SettingSlot><ScheduledReportsSetting /></SettingSlot></SettingsSaveContext.Provider></SettingsSection></AdminReadOnlyScope></div>}
      </div>
    </div>
  );
}
