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

/** A group of settings in one card: a title and description, then `SettingRow`s divided by a line. */
export const SettingsSection: React.FC<SettingsSectionProps> = ({ title, description, notice, children, className }) => {
  const headingId = React.useId();
  return (
    <Card data-settings-section="" role="region" aria-labelledby={headingId} className={cn('gap-0 py-0 ring-transparent border border-border', className)}>
      <div className="px-4 py-3">
        <h2 id={headingId} className="text-group font-semibold text-foreground">{title}</h2>
        {description != null && description !== false && <p className="mt-0.5 max-w-prose text-control text-muted-foreground">{description}</p>}
      </div>
      {notice != null && notice !== false && <div className="flex flex-col gap-3 border-t border-border px-4 py-3 empty:hidden">{notice}</div>}
      {children != null && children !== false && <div className="divide-y divide-border border-t border-border">{children}</div>}
    </Card>
  );
};
