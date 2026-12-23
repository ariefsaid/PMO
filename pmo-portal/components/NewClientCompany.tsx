import React from 'react';
import { useTranslation } from 'react-i18next';
import { CompanyFormModal } from '@/pages/company/CompanyFormModal';
import { useToast } from '@/src/components/blocks/Toast';
import { useCompanyMutations } from '@/src/hooks/useCompanies';
import { useDomainOwnershipMode } from '@/src/hooks/useDomainOwnershipMode';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

/** The company form opened from the project form. Mounted only while open, so the project form reads nothing extra. */
const NewClientCompany: React.FC<{
  onClose: () => void;
  /**
   * Which picker opened the dialog (#3709): 'client' fills the client picker, which offers only
   * Client-type companies; 'endCustomer' fills the end-customer picker, which offers every
   * company type (#758).
   */
  field: 'client' | 'endCustomer';
  onCreated: (company: { id: string; name: string; short_name?: string | null }) => void;
}> = ({ onClose, field, onCreated }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { create, pendingPush } = useCompanyMutations();
  const ownership = useDomainOwnershipMode('companies');
  return (
    <CompanyFormModal
      company={null}
      ownership={ownership.mode}
      pendingPush={pendingPush}
      onClose={onClose}
      onCreate={async (input) => {
        const company = await create.mutateAsync(input);
        toast(t('companies.toast.created', 'Company created'), input.name, 'success');
        if (field === 'endCustomer' || input.type === 'Client') onCreated(company);
        onClose();
      }}
      onUpdate={async () => undefined}
      onError={(err) => {
        const { headline, detail } = classifyMutationError(err, undefined, { module: 'companies', operation: 'create' });
        toast(headline, detail, 'warning');
      }}
    />
  );
};

export default NewClientCompany;
