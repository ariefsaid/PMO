import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { RecordMenuItem } from '@/src/components/templates/RecordMenu';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';

/**
 * The menu entry that starts a move between work orders (#2691), for each stock menu that offers it. Off leaves it out.
 * A setting that is still being read, or whose read failed, keeps the entry's place and says so; choosing a failed one reads it again (#3546).
 */
export function useWoTransferEntry(): RecordMenuItem[] {
  const { t } = useTranslation('stock');
  const navigate = useNavigate();
  const setting = useOrgSwitch('stockWoTransfers');
  const key = 'wo-transfer';
  if (setting.data === false) return [];
  if (setting.data) return [{ key, label: t('workOrderTransfer.entry'), onSelect: () => navigate('/stock/work-order-transfer') }];
  if (setting.isError) return [{ key, label: t('workOrderTransfer.settingRetry', 'The work-order transfer setting could not be loaded. Retry'), onSelect: () => void setting.refetch() }];
  return [{ key, label: t('workOrderTransfer.settingLoading', 'Loading the work-order transfer setting…'), onSelect: () => {}, disabled: true }];
}
