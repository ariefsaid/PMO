import React from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useFeature } from '@/src/auth/useFeature';
import { usePermission } from '@/src/auth/usePermission';
import { SectionNavigation } from '@/src/components/blocks/Tabs';
import { useEquipmentPlanSettings } from '@/src/hooks/useEquipmentPlans';

/** Equipment's destinations, in the same order on every equipment page, so moving between them keeps one frame. */
export function EquipmentNavigation({ hours = false }: { hours?: boolean }) {
  const { t } = useTranslation();
  const home = useLocation().pathname === '/equipment';
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const planFeature = useFeature('procurement');
  const plan = useEquipmentPlanSettings();
  const canManagePlan = may('manage', 'equipmentPlan', { record: { viewOnly: realRole !== effectiveRole } });
  return <SectionNavigation ariaLabel={t('equipment:home.links', 'Equipment pages')} items={[
    { to: '/equipment', label: t('equipment:home.machines', "Machines and today's status"), active: home && !hours },
    { to: '/equipment?view=hours', label: t('equipment:home.hoursLog', 'Hours log'), active: home && hours },
    { to: '/equipment/availability', label: t('equipment:availability.title', 'Availability') },
    ...(planFeature && plan.data?.enabled ? [{ to: '/equipment-plans', label: t('equipment:home.monthlyPlan', 'Monthly equipment plan') }] : []),
    ...(planFeature && plan.data && !plan.data.enabled && canManagePlan ? [{ to: '/equipment-plans/settings', label: t('equipment:home.turnOnPlan', 'Turn on the monthly equipment plan') }] : []),
    { to: '/equipment/expiring', label: t('shell.nav.expiringDocuments', 'Expiring documents') },
    { to: '/equipment/assets', label: t('equipment:home.register', 'All equipment and rental terms') },
  ]} />;
}
