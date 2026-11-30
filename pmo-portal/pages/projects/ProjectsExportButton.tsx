import React, { useState } from 'react';
import { Button, Icon, useToast, type Column } from '@/src/components/ui';
import { useExport } from '@/src/components/export';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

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
      toast(headline === 'Update failed' ? 'Export failed' : headline, detail, 'warning');
    } finally {
      setLoading(false);
    }
  };
  return <Button variant="outline" disabled={disabled || loading || busy} loading={loading || busy} onClick={() => void run()}><Icon name="export" />{label}</Button>;
}
