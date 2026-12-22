import React from 'react';
import { SettingRow } from '@/src/components/blocks/SettingRow';

/** One setting drawn as the board shows it: name and help at the left, the control at the right, then the held-change mark. Give the field `hideLabel`. */
export function SettingFieldRow({ label, help, mark, error, children }: { label: React.ReactNode; help?: React.ReactNode; mark?: React.ReactNode; error?: React.ReactNode; children: React.ReactNode }) {
  return (
    <SettingRow label={label} help={help}>
      <div className="flex w-full min-w-0 flex-col items-start gap-1.5">{children}{mark}</div>
      {error ? <p role="alert" className="text-control text-destructive-text">{error}</p> : null}
    </SettingRow>
  );
}
