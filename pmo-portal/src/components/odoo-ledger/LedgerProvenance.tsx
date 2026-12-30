/** Where a ledger figure comes from and how far to trust it (FR-ODA-030/031/040/050): freshness, reconciliation to Odoo, and what is not in any category or project. */
import { useTranslation } from 'react-i18next';
import { StatusPill, type StatusVariant } from '@/src/components/blocks/StatusPill';
import { formatDate } from '@/src/lib/format';
import { formatRelativeTime } from '@/src/lib/relativeTime';
import type { OdooAmountGroup, OdooLedgerCheck, OdooLedgerState, OdooUnlinkedGroup, OdooUnmappedGroup } from '@/src/lib/db/odooLedger';
import { formatLedgerAmount, netDebit } from './ledgerFormat';

export interface LedgerProvenanceProps {
  state: OdooLedgerState;
  asOf: string | null;
  /** `undefined`: this role does not see the reconciliation. `null`: no check has run yet. */
  check?: OdooLedgerCheck | null;
  unmapped?: OdooUnmappedGroup | null;
  unattributed?: OdooAmountGroup | null;
  unlinked?: OdooUnlinkedGroup | null;
  /** Issued-material costs without an expense account: while any wait, the figures are neither "Up to date" nor "Matches Odoo" (#1507). */
  stockCostsHeld?: number;
  /** Currency code the amounts are in; printed as "Amounts in X" above the figures. */
  currency?: string;
  className?: string;
}

const FRESHNESS: Record<OdooLedgerState, StatusVariant> = { fresh: 'won', stale: 'warn', 'catching-up': 'progress', unavailable: 'lost' };

/** Debits and credits side by side: income credits must not net against costs into one signed figure. */
/** `get_odoo_ledger_health` names at most this many accounts. The amounts and the line count cover all of them. */
const NAMED_ACCOUNT_LIMIT = 20;

function Remainder({ group, text }: { group: OdooAmountGroup | null | undefined; text: (debit: string, credit: string, count: number) => string }) {
  if (!group || group.count === 0) return null;
  return <li>{text(formatLedgerAmount(group.debit), formatLedgerAmount(group.credit), group.count)}</li>;
}

export function LedgerProvenance({ state, asOf, check, unmapped, unattributed, unlinked, stockCostsHeld = 0, currency, className }: LedgerProvenanceProps) {
  const { t } = useTranslation('finance');
  const freshness: Record<OdooLedgerState, string> = {
    fresh: t('odooLedger.state.fresh', 'Up to date'),
    stale: t('odooLedger.state.stale', 'Not updated for over 30 minutes'),
    'catching-up': t('odooLedger.state.catchingUp', 'Still reading Odoo history'),
    unavailable: t('odooLedger.state.unavailable', 'Odoo not reachable, showing the last data'),
  };
  let reconciliation: { variant: StatusVariant; label: string } | null = null;
  if (check !== undefined) {
    if (check === null || check.status === 'not-checked') reconciliation = { variant: 'neutral', label: t('odooLedger.check.notChecked', 'Not checked against Odoo') };
    else if (check.stale) reconciliation = { variant: 'warn', label: t('odooLedger.check.outOfDate', 'Check is out of date') };
    else if (check.status === 'matches') reconciliation = { variant: 'won', label: t('odooLedger.check.matches', 'Matches Odoo') };
    else reconciliation = { variant: 'lost', label: t('odooLedger.check.differs', 'Differs from Odoo') };
  }
  const nameList = (accounts: string[]): string => {
    const names = accounts.join(', ') || '—';
    return accounts.length >= NAMED_ACCOUNT_LIMIT ? t('odooLedger.remainder.firstAccounts', 'first {{n}}: {{accounts}}', { n: NAMED_ACCOUNT_LIMIT, accounts: names }) : names;
  };
  const accountNames = nameList(unmapped?.accounts ?? []);
  const unlinkedNames = unlinked?.accounts?.length ? nameList(unlinked.accounts) : null;
  const costsHeld = stockCostsHeld > 0;
  const hasRemainder = Boolean((unmapped && unmapped.count > 0) || (unattributed && unattributed.count > 0) || (unlinked && unlinked.count > 0));
  return (
    <section className={className} aria-label={t('odooLedger.provenance.aria', 'Where these figures come from')} data-testid="ledger-provenance">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        {!(costsHeld && state === 'fresh') && <StatusPill variant={FRESHNESS[state]}>{freshness[state]}</StatusPill>}
        {costsHeld && <StatusPill variant="warn">{t('odooLedger.state.costsHeld', '{{count}} issued-material costs wait for an expense account', { count: stockCostsHeld })}</StatusPill>}
        <span className="text-muted-foreground">
          {asOf ? t('odooLedger.provenance.asOf', 'Odoo ledger as of {{time}}', { time: `${formatDate(asOf)} · ${formatRelativeTime(asOf)}` }) : t('odooLedger.provenance.noData', 'Nothing read from the Odoo ledger yet')}
        </span>
        {reconciliation && !(costsHeld && reconciliation.variant === 'won') && <StatusPill variant={reconciliation.variant}>{reconciliation.label}</StatusPill>}
        {check && check.checkedAt && check.status !== 'not-checked' && (
          <span className="text-muted-foreground">{t('odooLedger.check.checkedAt', 'Checked {{time}}', { time: formatRelativeTime(check.checkedAt) })}</span>
        )}
      </div>
      {currency && (hasRemainder || (check?.status === 'differs' && !check.stale && check.accounts.length > 0)) && (
        <p className="mt-2 text-sm text-muted-foreground">{t('odooLedger.amountsIn', 'Amounts in {{currency}}', { currency })}</p>
      )}
      {check && check.status === 'differs' && !check.stale && check.accounts.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-sm text-foreground" aria-label={t('odooLedger.check.differsAria', 'Accounts that differ from Odoo')}>
          {check.accounts.map((a) => (
            <li key={a.account}>
              {t('odooLedger.check.account', 'Account {{account}}: PMO {{pmo}}, Odoo {{odoo}}', {
                account: a.account,
                pmo: formatLedgerAmount(netDebit(a.pmo.debit, a.pmo.credit)),
                odoo: formatLedgerAmount(netDebit(a.odoo.debit, a.odoo.credit)),
              })}
            </li>
          ))}
        </ul>
      )}
      {hasRemainder && (
        <ul className="mt-2 space-y-0.5 text-sm text-muted-foreground" aria-label={t('odooLedger.remainder.aria', 'Amounts not counted in a category or project')}>
          <Remainder group={unmapped} text={(debit, credit, count) => t('odooLedger.remainder.unmapped', 'Accounts without a budget category ({{accounts}}): debits {{debit}}, credits {{credit}} ({{count}} lines). Not counted in any category.', { debit, credit, count, accounts: accountNames })} />
          <Remainder group={unattributed} text={(debit, credit, count) => t('odooLedger.remainder.unattributed', 'Belong to no project: debits {{debit}}, credits {{credit}} ({{count}} lines).', { debit, credit, count })} />
          <Remainder group={unlinked} text={(debit, credit, count) => unlinkedNames
            ? t('odooLedger.remainder.unlinkedNamed', 'In cost accounts no project is linked to ({{accounts}}): debits {{debit}}, credits {{credit}} ({{count}} lines).', { accounts: unlinkedNames, debit, credit, count })
            : t('odooLedger.remainder.unlinked', 'In cost accounts no project is linked to: debits {{debit}}, credits {{credit}} ({{count}} lines).', { debit, credit, count })} />
        </ul>
      )}
    </section>
  );
}
