import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

export interface SettingsSectionProps {
  title: React.ReactNode;
  /** Optional stable id for the section heading (defaults to a generated id). */
  headingId?: string;
  /** One muted line under the title. */
  description?: React.ReactNode;
  /** A loading, error or empty message, between the title and the rows. */
  notice?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

/** A group of settings: a title and description on the page frame, then `SettingRow`s divided by a line in a white card. */
export const SettingsSection: React.FC<SettingsSectionProps> = ({ title, headingId: headingIdProp, description, notice, children, className }) => {
  const generatedId = React.useId();
  const headingId = headingIdProp ?? generatedId;
  return (
    <section data-settings-section="" aria-labelledby={headingId} className={cn('flex flex-col overflow-hidden rounded-xl border border-border bg-card', className)}>
      <div className="px-4 pb-3 pt-4">
        <h2 id={headingId} className="text-section font-semibold text-foreground">{title}</h2>
        {description != null && description !== false && <p className="mt-0.5 max-w-prose text-control text-muted-foreground">{description}</p>}
      </div>
      {notice != null && notice !== false && <div className="flex flex-col gap-3 border-b border-border px-4 py-3 empty:hidden">{notice}</div>}
      {children != null && children !== false && <div className="divide-y divide-border [&>[data-slot=setting-row]:first-child]:pt-0">{children}</div>}
    </section>
  );
};
