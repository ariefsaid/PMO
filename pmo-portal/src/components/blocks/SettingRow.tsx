import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

export interface SettingRowProps {
  /** What the setting is, said once on the left. */
  label: React.ReactNode;
  /** One line under the label: what the setting does. */
  help?: React.ReactNode;
  /** Marks the setting as required, beside the label. */
  required?: boolean;
  /** The field or fields, on the right. The field keeps its own accessible name. */
  children: React.ReactNode;
  className?: string;
}

/** One setting: label and help on the left, the field on the right. Stacks label over field on a phone. */
export const SettingRow: React.FC<SettingRowProps> = ({ label, help, required, children, className }) => (
  <div data-slot="setting-row" className={cn('grid gap-3 px-4 py-4 has-[>div:last-child:empty]:hidden md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:items-start md:gap-6', className)}>
    <div className="min-w-0">
      <p aria-hidden="true" className="text-control font-medium text-foreground">
        {label}
        {required && <span className="ml-1.5 text-label font-medium text-destructive-text">*</span>}
      </p>
      {help != null && help !== false && <p className="mt-0.5 max-w-prose text-control text-muted-foreground">{help}</p>}
    </div>
    <div className="flex min-w-0 flex-col items-start gap-3 [&>*]:max-w-full">{children}</div>
  </div>
);
