import React, { createContext, useContext } from 'react';
import { useTranslation } from 'react-i18next';

const PageHasAdminNotice = createContext(false);

/** A settings page explains the shared restriction once before its controls. */
export function AdminReadOnlyScope({ readOnly, renderNotice = true, children }: { readOnly: boolean; renderNotice?: boolean; children: React.ReactNode }) {
  const { t } = useTranslation('administration');
  return <PageHasAdminNotice.Provider value={readOnly}>
    {readOnly && renderNotice && <p className="mb-4 text-control text-muted-foreground">{t('orgSwitch.adminOnly', 'Only an Admin can change this.')}</p>}
    {children}
  </PageHasAdminNotice.Provider>;
}

export function usePageAdminNotice() {
  return useContext(PageHasAdminNotice);
}

/** Standalone settings retain their own notice; a page with the shared notice omits it. */
export function AdminOnlyNotice({ as: Tag = 'p', children, ...props }: React.HTMLAttributes<HTMLElement> & { as?: 'p' | 'span' }) {
  const onPage = usePageAdminNotice();
  return onPage ? null : <Tag {...props}>{children}</Tag>;
}
