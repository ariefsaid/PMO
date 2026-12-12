import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useContactsByCompany } from '@/src/hooks/useContacts';

/**
 * The company record's primary-contact fact (CROSS-68): the first contact in the record header. Nobody chooses a primary contact, so the label is neutral.
 * The full list is the record's Contacts collection, on the shared list block (#3278).
 */

/** The existing account-card contact shortcut. */
export const PrimaryContactField: React.FC<{ companyId: string }> = ({ companyId }) => {
  const { t } = useTranslation();
  const { data, isPending } = useContactsByCompany(companyId);
  if (isPending || !data || data.length === 0) return null;
  const primary = data[0];
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-control font-semibold text-muted-foreground">
        {t('crm:companyContactLabel', 'Contact')}
      </dt>
      <dd className="text-control text-foreground">
        <Link
          to={`/contacts/${primary.id}`}
          className="text-primary-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {primary.full_name}
        </Link>
      </dd>
    </div>
  );
};
