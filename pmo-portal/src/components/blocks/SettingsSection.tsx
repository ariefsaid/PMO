import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

/** One consistent explanation for a settings page that cannot be changed. */
export const SettingsReadOnlyNotice: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <p data-slot="settings-readonly-notice" className={cn('text-control text-muted-foreground', className)}>{children}</p>
);

export interface SettingsSectionProps {
  title: React.ReactNode;
  /** Stable key for `?section=` links on a tabbed settings page. Never the translated title. */
  id?: string;
  /** Optional stable id for the section heading (defaults to a generated id). */
  headingId?: string;
  /** Keep the section name accessible when the page title already names it. */
  hideTitle?: boolean;
  /** One muted line under the title. */
  description?: React.ReactNode;
  /** A loading, error or empty message, between the title and the rows. */
  notice?: React.ReactNode;
  children?: React.ReactNode;
  /** Actions belonging to this section. */
  action?: React.ReactNode;
  className?: string;
}

/** A group of settings: a title and description on the page frame, then `SettingRow`s divided by a line in a white card. */
export const SettingsSection: React.FC<SettingsSectionProps> = ({ title, id, headingId: headingIdProp, hideTitle = false, description, notice, children, action, className }) => {
  const generatedId = React.useId();
  const headingId = headingIdProp ?? generatedId;
  return (
    <section data-settings-section={id ?? ''} aria-labelledby={headingId} className={cn('flex flex-col overflow-hidden rounded-xl border border-border bg-muted/40 p-1', className)}>
      <div data-slot="settings-header" className="rounded-md bg-muted/70 px-2 pb-3 pt-2">
        <h2 id={headingId} className={hideTitle ? 'sr-only' : 'text-section font-semibold text-foreground'}>{title}</h2>
        {description != null && description !== false && <p className="mt-0.5 max-w-prose text-control text-muted-foreground">{description}</p>}
      </div>
      <div data-slot="settings-page-notice" className="empty:hidden" />
      {notice != null && notice !== false && <div className="flex flex-col gap-3 border-b border-border px-4 py-3 empty:hidden">{notice}</div>}
      {children != null && children !== false && <div data-slot="settings-rows" className="overflow-hidden rounded-card border border-border bg-card divide-y divide-border">{children}</div>}
      <div data-slot="settings-footer" className="flex justify-end gap-2 px-2 py-2 empty:hidden">{action}</div>
    </section>
  );
};
