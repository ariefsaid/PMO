import React from 'react';
import { Icon, type IconName } from './Icon';

/** The empty body of a record section. The action is omitted when the viewer has none. */
export const RecordEmptyState: React.FC<{
  title: React.ReactNode;
  description: React.ReactNode;
  icon?: IconName;
  action?: React.ReactNode;
}> = ({ title, description, icon = 'inbox', action }) => (
  <div data-testid="record-empty-state" className="flex min-w-0 flex-col items-center gap-3 px-4 py-8 text-center">
    <Icon name={icon} aria-hidden className="size-8 text-muted-foreground" />
    <div className="text-group font-semibold text-foreground">{title}</div>
    <div className="max-w-[44ch] text-control text-muted-foreground">{description}</div>
    {action}
  </div>
);
