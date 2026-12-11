import React, { useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { SettingsSaveContext } from '@/src/components/admin/settingsSaveContext';
import { IntegrationsView } from '@/src/components/integrations/IntegrationsView';
import { FeedbackSurveysSetting } from '@/src/components/feedback/FeedbackSurveysSetting';
import { EmailNotificationsSetting } from '@/src/components/emailNotifications/EmailNotificationsSetting';
import { SectionName } from '@/src/components/admin/SectionName';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingSlot } from '../SettingSlot';
import type { PanelProps } from './types';

/** Administration › Organization integrations, with the same page's organization settings view. Its own chunk (#3243). */
export default function IntegrationsPanel({ label }: PanelProps) {
  const { t } = useTranslation('administration');
  const [view, setView] = useState('integrations');
  const saveContext = useContext(SettingsSaveContext);
  return (
    <div data-testid="administration-panel-integrations" className="min-w-0">
      <SectionName name={label('integrations')} />
      <div className="space-y-4">
        <ViewToggle semantics="toggle" ariaLabel={t('administration:connections.viewLabel', 'Organization setup view')} value={view} onChange={setView} options={[
          { value: 'integrations', label: t('admin.nav.integrations', 'Organization integrations') },
          { value: 'settings', label: t('administration:connections.settings', 'Organization settings') },
        ]} />
        <div hidden={view !== 'integrations'}><SettingsSection title={t('admin.nav.integrations', 'Organization integrations')}><SettingSlot><IntegrationsView /></SettingSlot></SettingsSection></div>
        <div hidden={view !== 'settings'}><SettingsSection title={t('administration:connections.settings', 'Organization settings')}><SettingsSaveContext.Provider value={view === 'settings' ? saveContext : null}><SettingSlot><FeedbackSurveysSetting /></SettingSlot><SettingSlot><EmailNotificationsSetting /></SettingSlot></SettingsSaveContext.Provider></SettingsSection></div>
      </div>
    </div>
  );
}
