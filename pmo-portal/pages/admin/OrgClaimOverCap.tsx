import { useTranslation } from 'react-i18next';
import { OrgSwitchSetting } from '@/src/components/admin/OrgSwitchSetting';
import { useToast } from '@/src/components/blocks/Toast';

/**
 * Administration › Accounting › Claims over the claimable quantity (survey-cap-stop). One organization setting: warn only (default,
 * today's behaviour) or refuse. Admin-only via `can('manage', 'orgAccounting')` (UX); RLS and an Admin-only column grant enforce it (ADR-0016).
 */
export default function OrgClaimOverCap() {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  return (
    <section id="org-claim-over-cap" tabIndex={-1} className="scroll-mt-4" aria-labelledby="org-claim-over-cap-heading">
      <h2 id="org-claim-over-cap-heading" className="text-group font-semibold tracking-[-0.01em]">
        {t('admin.claimOverCap.title', 'Claims over the claimable quantity')}
      </h2>
      <div className="mt-3">
        <OrgSwitchSetting setting="claimOverCap" deferSave
          label={t('admin.claimOverCap.turnOn', 'Refuse claims over the claimable quantity')}
          helper={t('admin.claimOverCap.helper', 'A claim line is measured against the quantity still claimable on its work order line: the surveyed quantity when there is one, otherwise the accepted (BAST) quantity, otherwise the ordered quantity, less what live claims already took. Warn only lets the claim through with a warning on the form. Refuse stops the claim until the quantity is lowered or the next acceptance is confirmed.')}
          loadError={t('admin.claimOverCap.loadError', 'The claim quantity setting could not be loaded.')}
          onSaved={() => toast(t('admin.claimOverCap.saved', 'Claim quantity setting saved'), undefined, 'success')} />
      </div>
    </section>
  );
}
