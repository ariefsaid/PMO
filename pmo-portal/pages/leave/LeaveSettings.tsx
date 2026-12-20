import React from 'react';
import { Navigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';

/** Keep the old settings link working with its original access gate. */
export default function LeaveSettingsPage() {
 const { t } = useTranslation('crews');
 const may = usePermission();
 const { realRole, effectiveRole } = useEffectiveRole();
 return may('manage', 'leaveRequest', { record: { viewOnly: realRole !== effectiveRole } })
   ? <Navigate to="/administration/leave-phone" replace />
   : <GateNotice variant="blocked">{t('leave.adminOnly', 'Only an Admin can change leave settings')}</GateNotice>;
}
