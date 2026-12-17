import { useEffect, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { Button } from '@/src/components/blocks/ActionButton';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { clientRequisitionRepository, type ContractLineChoice } from '@/src/lib/repositories/clientRequisitions';

function toOption(line: ContractLineChoice): ComboboxOption {
  const item = line.boq_items;
  return {
    value: line.id,
    label: item ? `${item.item_code} · ${item.description}` : line.boq_item_id,
    sub: item?.unit,
    wrapLabel: true,
  };
}

interface Props {
  id: string;
  workOrderId: string;
  value: string;
  onChange: (allocationId: string) => void;
}

export function ContractLineField({ id, workOrderId, value, onChange }: Props) {
  const { t } = useTranslation('workOrders');
  const orgId = useAuth().currentUser?.org_id;
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const search = useInfiniteQuery({
    queryKey: ['client-material-contract-lines', orgId, workOrderId, query],
    queryFn: ({ pageParam }) => clientRequisitionRepository.searchContractLines({ workOrderId, query, offset: pageParam }),
    enabled: Boolean(orgId && workOrderId) && open,
    initialPageParam: 0,
    getNextPageParam: (last, pages) => last.hasMore ? pages.reduce((count, page) => count + page.rows.length, 0) : undefined,
  });
  const identityKey = ['client-material-contract-line', orgId, workOrderId] as const;
  const identity = useQuery({
    queryKey: [...identityKey, value],
    queryFn: () => clientRequisitionRepository.contractLineById(workOrderId, value),
    enabled: Boolean(orgId && workOrderId && value),
    staleTime: 30_000,
  });
  const seen = new Set<string>();
  const rows = (search.data?.pages.flatMap((page) => page.rows) ?? []).filter((row) => !seen.has(row.id) && seen.add(row.id));
  const options = rows.map(toOption);
  const none = t('clientMaterial.form.noAllocation', 'None');
  if (!query && (rows.length || value)) options.unshift({ value: '', label: none });
  const selected = identity.data ? toOption(identity.data)
    : value ? { value, label: t('clientMaterial.form.savedAllocation', 'Saved contract line') } : null;
  const choose = (allocationId: string) => {
    const row = rows.find((line) => line.id === allocationId);
    if (row) client.setQueryData([...identityKey, row.id], row);
    onChange(allocationId);
  };
  return (
    <Combobox id={id} label={t('clientMaterial.form.allocation', 'Contract line (optional)')}
      searchSurface="contract-line-picker" module="workOrders"
      value={value || null} selectedOption={selected} onChange={choose}
      placeholder={none} noun={t('clientMaterial.form.allocationNoun', 'contract line')}
      clearable onClear={() => onChange('')}
      helper={identity.isError ? (
        <Button variant="outline" size="sm" disabled={identity.isFetching}
          onClick={() => { if (!identity.isFetching) void identity.refetch({ cancelRefetch: false }); }}>{t('clientMaterial.form.retryAllocationName', 'Retry loading contract line')}</Button>
      ) : identity.data?.boq_items?.unit}
      serverSearch={{
        options,
        status: typed.trim() !== query || search.isPending || (search.isError && search.isFetching) ? 'loading' : search.isError ? 'error' : 'ready',
        onOpenChange: setOpen,
        onQueryChange: setTyped,
        onRetry: () => { if (!search.isFetching) void search.refetch({ cancelRefetch: false }); },
        hasMore: search.hasNextPage,
        onLoadMore: () => { if (!search.isFetching) void search.fetchNextPage(); },
        moreLabel: t('clientMaterial.form.moreAllocations', 'Show more contract lines'),
      }} />
  );
}
