import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useContactsByCompany } from '@/src/hooks/useContacts';
import { HeaderFact } from '../project-detail/HeaderFact';

/**
 * The company record's primary-contact fact (CROSS-68): the first contact in the record header. Nobody chooses a primary contact, so the label is neutral.
 * The full list is the record's Contacts collection, on the shared list block (#3278).
 */

/** The primary contact as one inline fact for the record header's meta line: "Contact  Name". */
export const PrimaryContactField: React.FC<{ companyId: string }> = ({ companyId }) => {
  const { t } = useTranslation();
  const { data, isPending } = useContactsByCompany(companyId);
  if (isPending || !data || data.length === 0) return null;
  const primary = data[0];
  return (
    <>
      <span aria-hidden> · </span>
      <HeaderFact label={t('crm:companyContactLabel', 'Contact')}>
        <Link
          to={`/contacts/${primary.id}`}
          className="text-primary-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {primary.full_name}
        </Link>
      </HeaderFact>
    </>
  );
};
