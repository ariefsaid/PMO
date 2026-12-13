import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { Button } from '@/src/components/blocks/ActionButton';

export interface SettingsRecordEntry {
  key: string;
  label: string;
  help?: React.ReactNode;
  details: React.ReactNode;
}

/** Labelled settings rows with the original sortable table available as another view. */
export function SettingsRecordList({ label, entries, table }: { label: string; entries: SettingsRecordEntry[]; table: React.ReactNode }) {
  const { t } = useTranslation('ui');
  const [tableView, setTableView] = useState(false);
  return <div className="min-w-0">
    <div className="flex justify-end border-b border-border px-3 py-2">
      <Button variant="outline" size="sm" onClick={() => setTableView(!tableView)}>{tableView ? t('table.settingsView', 'Settings view') : t('table.tableView', 'Table view')}</Button>
    </div>
    {tableView ? table : <ul aria-label={label} className="divide-y divide-border">
      {entries.map((entry) => <li key={entry.key} aria-label={entry.label}><SettingRow label={entry.label} help={entry.help}>{entry.details}</SettingRow></li>)}
    </ul>}
  </div>;
}
