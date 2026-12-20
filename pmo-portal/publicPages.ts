import { lazyWithPreload } from '@/src/lib/lazyWithPreload';

/** The pages outside the signed-in shell. The frame's router mounts them, so they stay out of the route table (#3617). */
export const LoginPage = lazyWithPreload(() => import('@/src/auth/LoginPage'));
export const TermsPage = lazyWithPreload(() => import('./pages/Terms'));
export const PrivacyPage = lazyWithPreload(() => import('./pages/Privacy'));
export const ResetPasswordPage = lazyWithPreload(() => import('@/src/auth/ResetPasswordPage'));
export const UpdatePasswordPage = lazyWithPreload(() => import('@/src/auth/UpdatePasswordPage'));
export const OAuthConsentPage = lazyWithPreload(() => import('@/src/auth/OAuthConsentPage'));
