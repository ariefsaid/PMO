import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';

/**
 * One existing setting that names itself: a full-width row of the settings template, with no second label.
 * The content stretches to the row: a setting that is a size container (`@container`) has no width of its own
 * and would otherwise shrink to nothing, with its controls spilling outside the page's click area.
 */
export function SettingSlot({ children, split = false }: { children: React.ReactNode; split?: boolean }) {
  return <SettingRow label={null} className={`md:grid-cols-1 md:gap-0 [&>div:first-child]:hidden [&>div:last-child]:items-stretch ${split ? 'md:[&>div:last-child>section]:grid md:[&>div:last-child>section]:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:[&>div:last-child>section]:gap-6 md:[&>div:last-child>section>div]:mt-0' : ''}`}>{children}</SettingRow>;
}

/**
 * An Administration group on the template: keeps the anchor id the page links to, and the section title and note.
 * Its settings mount the first time the group is shown, so a page reads only the group on screen. They stay mounted
 * after that, so an unsaved edit is kept when the person opens another group.
 */
export function AdminSection({ id, title, description, note, hidden = false, children }: { id: string; /** The page already names the group, so the card heads itself Settings. A screen reader still hears this name. */ title?: string; description?: string; note?: string; hidden?: boolean; children: React.ReactNode }) {
  const { t } = useTranslation('administration');
  const settingsTitle = t('adminShell.settingsCard', 'Settings');
  const [opened, setOpened] = useState(!hidden);
  if (!hidden && !opened) setOpened(true);
  return (
    <div id={id} tabIndex={-1} hidden={hidden} data-settings-group className="scroll-mt-4 min-w-0 focus:outline-none">
      <SettingsSection title={settingsTitle} name={title} description={description} notice={note && <SettingsReadOnlyNotice>{note}</SettingsReadOnlyNotice>}>{opened || !hidden ? children : null}</SettingsSection>
    </div>
  );
}
