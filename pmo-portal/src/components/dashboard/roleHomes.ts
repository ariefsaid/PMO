import { lazyWithPreload } from '@/src/lib/lazyWithPreload';

/** The homes that load as their own file. The early page read starts the right one as soon as the role is known. */
export const CompanyDashboard = lazyWithPreload(() => import('./hub/company/CompanyDashboard').then((m) => ({ default: m.CompanyDashboard })));
export const EngineerDashboard = lazyWithPreload(() => import('./EngineerDashboard').then((m) => ({ default: m.EngineerDashboard })));
