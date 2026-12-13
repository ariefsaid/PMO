import React from 'react';
import { useNoAccountingSystem } from '@/src/hooks/useNoAccountingSystem';
import FinanceHub from './FinanceHub';

function AccountingStatus({ report }: { report: (value: boolean) => void }) {
  const value = useNoAccountingSystem();
  React.useEffect(() => { report(value === true); }, [value, report]);
  return null;
}

/** The accounting connection is needed for secondary labels after the first figures paint. */
const FinanceHubRoute: React.FC = () => {
  const [noAccounting, setNoAccounting] = React.useState(false);
  return <FinanceHub noAccounting={noAccounting} deferredAccounting={<AccountingStatus report={setNoAccounting} />} />;
};

export default FinanceHubRoute;
