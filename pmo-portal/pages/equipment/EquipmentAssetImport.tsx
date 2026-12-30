import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ListState } from '@/src/components/blocks/ListState';
import { ImportButton, ImportWizard } from '@/src/components/import';
import { makeEquipmentImportDescriptor } from '@/src/lib/import';
import { repositories } from '@/src/lib/repositories';

/**
 * "Import" on the asset list (#2530). Suppliers for the rental column are read through the repository (RLS scopes them)
 * when Import is pressed, not with the page (#3733); the importer opens once the supplier choices are available.
 */
export function EquipmentAssetImport({ onImported }: { onImported: () => void }) {
  const { t } = useTranslation();
  const [vendors, setVendors] = useState<{ id: string; name: string }[]>([]);
  const [state, setState] = useState<"closed" | "loading" | "error" | "open">("closed");
  const reading = useRef(false);
  const open = async () => {
    if (reading.current) return;
    reading.current = true;
    setState("loading");
    try {
      const rows = await repositories.company.list({ type: 'Vendor' });
      setVendors(rows.map((v) => ({ id: v.id, name: v.name })));
      setState("open");
    } catch { setState("error"); } finally { reading.current = false; }
  };
  const descriptor = useMemo(
    () => makeEquipmentImportDescriptor(vendors, async () => (await repositories.equipment.listAssets()).rows.map((a) => a.code), undefined, t),
    [vendors, t],
  );
  if (state === "error") return <ListState variant="error" title={t("common:ui.errorBoundary.title", "Something went wrong")} onRetry={() => void open()} />;
  return (
    <>
      <ImportButton entity="equipmentAsset" descriptor={descriptor} busy={state === "loading"} onOpen={() => void open()} />
      {state === "open" && <ImportWizard descriptor={descriptor} onClose={(didImport) => { setState("closed"); if (didImport) onImported(); }} />}
    </>
  );
}
