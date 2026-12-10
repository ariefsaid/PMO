import React from 'react';
import { Card } from '@/src/components/shadcn/card';
import { cn } from '@/src/components/shadcn/cn';

export interface SettingsSectionProps {
  title: React.ReactNode;
  /** One muted line under the title. */
  description?: React.ReactNode;
  /** A loading, error or empty message, between the title and the rows. */
  notice?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

/** A group of settings: a title and description on the page frame, then `SettingRow`s divided by a line in a white card. */
export const SettingsSection: React.FC<SettingsSectionProps> = ({ title, description, notice, children, className }) => {
  const headingId = React.useId();
  return (
    <section data-settings-section="" aria-labelledby={headingId} className={cn('flex flex-col', className)}>
      <div className="px-3 pb-2 pt-1">
        <h2 id={headingId} className="text-group font-semibold text-foreground">{title}</h2>
        {description != null && description !== false && <p className="mt-0.5 max-w-prose text-control text-muted-foreground">{description}</p>}
      </div>
      <Card className="gap-0 py-0 ring-transparent border border-border">
        {notice != null && notice !== false && <div className="flex flex-col gap-3 border-b border-border px-4 py-3 empty:hidden">{notice}</div>}
        {children != null && children !== false && <div className="divide-y divide-border">{children}</div>}
      </Card>
    </section>
  );
};
