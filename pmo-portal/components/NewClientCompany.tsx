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
  /** Called only for a client: the project's client picker offers no other type. */
  onCreated: (company: { id: string; name: string; short_name?: string | null }) => void;
}> = ({ onClose, onCreated }) => {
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
        if (input.type === 'Client') onCreated(company);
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
