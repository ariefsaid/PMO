import { Columns3Icon } from 'lucide-react';
import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useBillingEntryLinks } from '@/src/hooks/useBillingEntryLinks';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';

/**
 * #2681 — the entry to the billing board, shown on Receivables only when the board has open claims with billing steps, so an
 * organisation without steps sees nothing new. It is optional chrome: if its read cannot run it renders nothing (a failed read
 * never blocks the page it sits on), which is why it carries its own silent boundary.
 */
class Silent extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

const Inner: React.FC = () => {
  const { t } = useTranslation('finance');
  const hasClaims = useBillingEntryLinks(useAfterFirstData()).data?.hasBoardClaims === true;
  if (!hasClaims) return null;
  return (
    <Link to="/finance/billing-board" data-testid="receivables-billing-board-link" className="inline-flex min-h-8 items-center text-control font-medium underline underline-offset-2">
      <Columns3Icon aria-hidden size="1em" className="mr-1.5" />{t('billingBoard.entryLink', 'Billing board')}
    </Link>
  );
};

export const BillingBoardLink: React.FC = () => <Silent><Inner /></Silent>;
