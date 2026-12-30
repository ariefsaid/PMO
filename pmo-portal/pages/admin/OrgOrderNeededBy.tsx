import { useTranslation } from 'react-i18next';
import { OrgSwitchSetting } from '@/src/components/admin/OrgSwitchSetting';

/** 1124d — Administration: require a needed-by date before an order is sent to the supplier. Off by default; orders created before it is turned on are never blocked. Only an Admin changes it (the RPC is the authority). */
export default function OrgOrderNeededBy() {
  const { t } = useTranslation('procurement');
  return (
    <section aria-labelledby="order-needed-by-heading">
      <h2 id="order-needed-by-heading" tabIndex={-1} className="scroll-mt-4 text-group font-semibold">{t('orderNeededBy.settingHeading', 'Order needed-by date')}</h2>
      <div className="mt-3">
        <OrgSwitchSetting setting="orderNeededBy" deferSave
          label={t('orderNeededBy.settingLabel', 'Require a needed-by date before an order is sent')}
          helper={t('orderNeededBy.settingHelp', 'When on, an order cannot be sent to the supplier until it has a needed-by date. Orders created before you turn this on are not blocked.')} />
      </div>
    </section>
  );
}
