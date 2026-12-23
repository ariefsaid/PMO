import React from 'react';
import { useTranslation } from 'react-i18next';
import { useSeatReport } from '@/src/hooks/useMyHome';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';

/** Active seats split full and light (#2710). Read-only, counts only; renders nothing until the report reads. Price is the owner's. */
export const SeatReport: React.FC = () => {
  const { t } = useTranslation('myHome');
  const report = useSeatReport(true);
  if (!report.data) return null;
  return (
    <div data-testid="seat-report">
      <SettingsSection title={t('myHome:seats.title', 'Seats')} description={t('myHome:seats.helper', 'A light account has one phone home screen. Price and seat counts are agreed with the owner.')}>
        <SettingRow label={t('myHome:seats.full', 'Full accounts')}><p className="min-h-6 text-control text-foreground">{report.data.full}</p></SettingRow>
        <SettingRow label={t('myHome:seats.light', 'Light accounts (Foreman, Field user)')}><p className="min-h-6 text-control text-foreground">{report.data.light}</p></SettingRow>
        <SettingRow label={<strong className="font-semibold">{t('myHome:seats.total', 'Active seats')}</strong>}><p className="min-h-6 text-control font-semibold text-foreground">{report.data.total}</p></SettingRow>
      </SettingsSection>
    </div>
  );
};
