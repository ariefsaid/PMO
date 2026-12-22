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
  /** The section's own name for a screen reader, when the visible heading is a general word such as Settings. */
  name?: string;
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

/** A group of settings: ONE card holding its title and description, then `SettingRow`s divided by a line. No frame inside a frame. */
export const SettingsSection: React.FC<SettingsSectionProps> = ({ title, id, headingId: headingIdProp, name, hideTitle = false, description, notice, children, action, className }) => {
  const generatedId = React.useId();
  const headingId = headingIdProp ?? generatedId;
  return (
    <section data-settings-section={id ?? ''} aria-label={name} aria-labelledby={name ? undefined : headingId} className={cn('flex flex-col overflow-hidden rounded-xl border border-border bg-card', className)}>
      {/* A hidden title with no description draws no band: the heading stays for screen readers only. */}
      <div data-slot="settings-header" className={hideTitle && (description == null || description === false) ? 'sr-only' : 'border-b border-border px-4 pb-3 pt-3'}>
        <h2 id={headingId} className={hideTitle ? 'sr-only' : 'text-section font-semibold text-foreground'}>{title}</h2>
        {description != null && description !== false && <p className="mt-0.5 max-w-prose text-control text-muted-foreground">{description}</p>}
      </div>
      <div data-slot="settings-page-notice" className="empty:hidden" />
      {notice != null && notice !== false && <div className="flex flex-col gap-3 border-b border-border px-4 py-3 empty:hidden">{notice}</div>}
      {children != null && children !== false && <div data-slot="settings-rows" className="divide-y divide-border">{children}</div>}
      <div data-slot="settings-footer" className="flex justify-end gap-2 border-t border-border px-4 py-3 empty:hidden">{action}</div>
    </section>
  );
};
