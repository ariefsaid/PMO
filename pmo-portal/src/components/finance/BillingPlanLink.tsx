import { CalendarIcon } from 'lucide-react';
import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useBillingEntryLinks } from '@/src/hooks/useBillingEntryLinks';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';

/**
 * #2682 — the entry to the billing plan, shown only when the organisation has set a plan or has at least one candidate,
 * so an organisation with neither sees nothing new. Optional chrome: a failed read renders nothing (own silent boundary).
 */
class Silent extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

const Inner: React.FC<{ className?: string; showIcon?: boolean }> = ({ className, showIcon = true }) => {
  const { t } = useTranslation('finance');
  // One read answers both: candidates exist, or a plan is set (a monthly target, a month target or the reminder on; 2880).
  const links = useBillingEntryLinks(useAfterFirstData()).data;
  if (!links?.hasPlanCandidates && !links?.hasPlanSettings) return null;
  return (
    <Link to="/finance/billing-plan" data-testid="receivables-billing-plan-link" className={className ?? 'inline-flex min-h-8 items-center text-control font-medium underline underline-offset-2'}>
      {showIcon && <CalendarIcon aria-hidden size="1em" className="mr-1.5" />}{t('billingPlan.entryLink', 'Billing plan')}
    </Link>
  );
};

/** Walk BQ6: also on the Finance hub and the billing board, beside the board link, not only on Receivables. */
export const BillingPlanLink: React.FC<{ className?: string; showIcon?: boolean }> = ({ className, showIcon }) => <Silent><Inner className={className} showIcon={showIcon} /></Silent>;
