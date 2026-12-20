import React from 'react';
import { SectionName } from '@/src/components/admin/SectionName';
import { EmailNotificationsSetting } from '@/src/components/emailNotifications/EmailNotificationsSetting';
import type { PanelProps } from './types';

export default function EmailNotificationsPanel({ label }: PanelProps) {
  return <div data-testid="administration-panel-email-notifications" className="min-w-0">
    <SectionName name={label('email-notifications')} />
    <EmailNotificationsSetting showScheduled={false} />
  </div>;
}
