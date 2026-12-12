import React from 'react';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';

/**
 * One existing setting that names itself: a full-width row of the settings template, with no second label.
 * The content stretches to the row: a setting that is a size container (`@container`) has no width of its own
 * and would otherwise shrink to nothing, with its controls spilling outside the page's click area.
 */
export function SettingSlot({ children }: { children: React.ReactNode }) {
  return <SettingRow label={null} className="md:grid-cols-1 md:gap-0 [&>div:first-child]:hidden [&>div:last-child]:items-stretch">{children}</SettingRow>;
}

/** An Administration group on the template: keeps the anchor id the page links to, and the section title and note. */
export function AdminSection({ id, title, description, note, children }: { id: string; title: string; description?: string; note?: string; children: React.ReactNode }) {
  return (
    <div id={id} tabIndex={-1} data-settings-group className="scroll-mt-4 min-w-0 focus:outline-none">
      <SettingsSection title={title} description={description ? <>{description}{note && <span className="block">{note}</span>}</> : note}>{children}</SettingsSection>
    </div>
  );
}
