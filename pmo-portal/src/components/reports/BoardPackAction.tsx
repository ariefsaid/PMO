import { ComingSoonAction } from '@/src/components/blocks/ComingSoonAction';
import React from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { useFeature } from '@/src/auth/useFeature';
import { usePermission } from '@/src/auth/usePermission';
import { trackComingSoonClicked } from '@/src/lib/analytics';

/**
 * #765: the dashboard's "Board pack" control. When the management pack is available (Revenue module on and the
 * viewer may see it) it opens /finance/reports; otherwise it stays the OD-UX-3 disabled "coming soon" affordance.
 */
export const BoardPackAction: React.FC<{ onExport?: () => void; disabled?: boolean }> = ({ onExport, disabled }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const may = usePermission();
  const revenueOn = useFeature('revenue');

  if (revenueOn && may('view', 'managementPack')) {
    return (
      <Button variant="outline" disabled={disabled} onClick={onExport ?? (() => navigate('/finance/reports'))}>
        <Icon name="export" />
        {t('dashboard.boardPack.label', 'Board pack')}
      </Button>
    );
  }

  return (
    <Tooltip content={t('dashboard.boardPack.tooltip', 'Board pack export arrives with Reports')}>
      <ComingSoonAction onClick={() => trackComingSoonClicked('board-pack-export', 'dashboard')}
        label={t('dashboard.boardPack.ariaLabel', 'Board pack (coming soon)')}>
        <Icon name="export" />
        {t('dashboard.boardPack.label', 'Board pack')}
      </ComingSoonAction>
    </Tooltip>
  );
};
