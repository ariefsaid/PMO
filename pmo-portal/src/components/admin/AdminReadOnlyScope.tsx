import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { SettingsReadOnlyNotice } from '@/src/components/blocks/SettingsSection';

import { PageHasAdminNotice, usePageAdminNotice } from './pageAdminNotice';

/** A settings page explains the shared restriction once before its controls. */
export function AdminReadOnlyScope({ readOnly, renderNotice = true, children }: { readOnly: boolean; renderNotice?: boolean; children: React.ReactNode }) {
  const { t } = useTranslation('administration');
  const root = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const find = () => setTarget(element.querySelector<HTMLElement>('[data-slot="settings-page-notice"]'));
    find();
    const observer = new MutationObserver(find);
    observer.observe(element, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  const notice = <SettingsReadOnlyNotice className={target ? 'border-b border-border px-4 py-3' : 'mb-4'}>{t('orgSwitch.adminOnly', 'Only an Admin can change this.')}</SettingsReadOnlyNotice>;
  return <PageHasAdminNotice.Provider value={readOnly}>
    <div ref={root}>
      {readOnly && renderNotice && (target ? createPortal(notice, target) : notice)}
      {children}
    </div>
  </PageHasAdminNotice.Provider>;
}


/** Standalone settings retain their own notice; a page with the shared notice omits it. */
export function AdminOnlyNotice({ as: Tag = 'p', children, ...props }: React.HTMLAttributes<HTMLElement> & { as?: 'p' | 'span' }) {
  const onPage = usePageAdminNotice();
  return onPage ? null : <Tag {...props}>{children}</Tag>;
}
