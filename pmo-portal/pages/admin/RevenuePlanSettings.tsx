import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';

/**
 * Administration › Project setup › Revenue plan (#2671, FR-WRP-001): what the plan is, with the way to the working-day calendar that a
 * month amount is spread over. The plan itself is on for everyone (#2746) and hidden with the Billing extras module. Admin only
 * (`can('manage', 'revenuePlanSettings')`, UX).
 */
const RevenuePlanSettings: React.FC = () => {
  const { t } = useTranslation(['workOrderRevenuePlan', 'dailyProfit']);
  if (!usePermission()('manage', 'revenuePlanSettings')) return null;
  return (
    <section id="revenue-plan-settings" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="revenue-plan-settings-heading">
      <div>
        <h2 id="revenue-plan-settings-heading" className="text-group font-semibold tracking-[-0.01em]">{t('settings.title', 'Revenue plan')}</h2>
        <p className="mt-1 max-w-prose text-control text-muted-foreground">{t('settings.helper', 'Plan each work order\'s revenue by date and read it against validated daily revenue. Nothing already entered changes.')}</p>
      </div>
      <div className="grid min-w-0 content-start justify-items-start gap-1 text-control">
        <p className="text-muted-foreground">{t('dailyProfit:calendar.planUses')}</p>
        <Link to="/administration/projects#non-working-dates" className="text-primary-text underline-offset-4 hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center">{t('dailyProfit:calendar.open')}</Link>
      </div>
    </section>
  );
};
export default RevenuePlanSettings;
