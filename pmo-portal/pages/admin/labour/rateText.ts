import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import { formatDay, formatDayRange, formatExactMoney, formatNumberMax2 } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import type { LabourClass, LabourPersonKey, LabourRatePerson, RateBasis, RateSource } from '@/src/lib/db/labourCost';

/** One name for a person everywhere on the page: the people list row, or the login where there is none. */
export const personKey = (p: LabourPersonKey) => p.workerId ?? `login:${p.profileId}`;
export const keyOf = (text: string): LabourPersonKey => text.startsWith('login:')
  ? { workerId: null, profileId: text.slice(6) } : { workerId: text, profileId: null };
export const hasUnpriced = (p: LabourRatePerson) => Number(p.unpricedHours) > 0;

/** The words of a rate, the same in the list, in the panel and in the form. */
export function useRateText(classes: LabourClass[], currency: string) {
  const { t } = useTranslation('labourCost');
  const roles = useRoleLabels();
  return useMemo(() => {
    const className = (id: string | null) => classes.find((c) => c.id === id)?.name ?? '';
    const roleName = (key: string | null) => (key ? roles.options.find((o) => o.value === key)?.label ?? key : '');
    const number = (text: string) => formatNumberMax2(Number(text));
    return {
      className, roleName, number,
      money: (amount: string, code = true) => formatExactMoney(amount, currency, getNumberLocale(), { trimZeroFraction: true, ...(code ? { currencyDisplay: 'code' as const } : {}) }) ?? amount,
      basis: (basis: RateBasis) => t(`administration:labourCost.basis.${basis}`, basis),
      /** A person without an own rate takes the rate of a role or a class: that one is named. */
      source: (r: { source: RateSource; roleKey: string | null; classId: string }) => r.source === 'class'
        ? t('source.class', 'Class rate {{name}}', { name: className(r.classId) })
        : r.source === 'role' ? t('source.role', 'Role rate {{name}}', { name: roleName(r.roleKey) }) : '',
      /** An open rate runs until now, or starts on a later day. */
      period: (from: string, to: string | null, today = '') => (to ? formatDayRange(from, to) : from > today ? t('period.from', 'From {{day}}', { day: formatDay(from) }) : t('period.open', '{{day}} – now', { day: formatDay(from) })),
      code: (p: Pick<LabourRatePerson, 'code' | 'hasLogin' | 'active'>) => [p.code, p.hasLogin ? '' : t('noLogin', 'No login'), p.active ? '' : t('notActive', 'Not active')].filter(Boolean).join(' · '),
    };
  }, [t, roles, classes, currency]);
}
export type RateText = ReturnType<typeof useRateText>;
