import React, { useState } from 'react';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { useExport } from '@/src/components/export';
import { classifyMutationError, isGenericHeadline } from '@/src/lib/classifyMutationError';

import { type Column } from '@/src/components/templates/table';
export function ProjectsExportButton<Row>({ prepare, disabled, entity, label, onExport }: {
  prepare: () => Promise<{ rows: Row[]; columns: Column<Row>[] }>;
  disabled: boolean;
  entity: string;
  label: string;
  onExport: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const { exportXlsx, busy } = useExport();
  const { toast } = useToast();
  const run = async () => {
    setLoading(true);
    try {
      const { rows, columns } = await prepare();
      await exportXlsx(rows, columns, entity);
      onExport();
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(isGenericHeadline(headline) ? 'Export failed' : headline, detail, 'warning');
    } finally {
      setLoading(false);
    }
  };
  return <Button variant="outline" disabled={disabled || loading || busy} loading={loading || busy} onClick={() => void run()}><Icon name="export" />{label}</Button>;
}
