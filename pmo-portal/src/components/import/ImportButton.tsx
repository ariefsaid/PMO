import { useTranslation } from 'react-i18next';
import React, { useState } from 'react';
import { Loader2Icon } from 'lucide-react';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { usePermission, type PermissionCtx } from '@/src/auth/usePermission';
import type { Entity } from '@/src/auth/policy';
import type { ImportDescriptor } from '@/src/lib/import';
import { ImportWizard } from './ImportWizard';

/**
 * ImportButton — shared opt-in bulk-import affordance, mirroring `<ExportButton>` (ADR-0027).
 * Drop into a page `<Toolbar>` beside Export:
 *   <ImportButton entity="company" descriptor={companyImportDescriptor} onImported={refetch} />
 *
 * RBAC: rendered ONLY when the REAL role may `create` the entity (FR-IMP-006) — `usePermission`
 * binds to the real JWT role, never the impersonated one. This hides the affordance for clarity;
 * RLS `companies_write` WITH CHECK remains the write authority (a non-writer's row insert still
 * returns 42501 even if the UI were bypassed). On a successful import the wizard close calls
 * `onImported` so the parent refetches its list.
 */
export interface ImportButtonProps<Input> {
  /** The policy entity key (e.g. 'company') gated via can('create', entity). */
  entity: Entity;
  /** The import descriptor (display label, field schema, create fn). */
  descriptor: ImportDescriptor<Input>;
  /** Called when the wizard closes after at least one row was created (drives a list refetch). */
  onImported?: () => void;
  /** Button text. Defaults to `Import`; set it when a page carries more than one importer, because
   *  two buttons both reading "Import" is not a toolbar (DD-BIMP-4). */
  label?: string;
  className?: string;
  /** When set, the CALLER hosts the wizard (render `<ImportWizard>` yourself) and this button only asks to open
   *  it — for a button that lives inside a surface which must close first (one overlay at a time). */
  onOpen?: () => void;
  /** Extra context for the gate when the entity's rule reads a record (the person documents rule reads `{ kind, medical }`). */
  permissionCtx?: PermissionCtx;
  /** The caller is reading what the wizard needs: the button shows it is working and keeps its focus. */
  busy?: boolean;
  /** Reaches the trigger so the host can return focus to it. */
  triggerRef?: React.Ref<HTMLButtonElement>;
}

export function ImportButton<Input>({
  entity,
  descriptor,
  onImported,
  label,
  className,
  onOpen,
  busy = false,
  triggerRef,
  permissionCtx,
}: ImportButtonProps<Input>) {
  const may = usePermission();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  // FR-IMP-006: hide (not disable) the affordance for a non-create role.
  if (!(permissionCtx ? may('create', entity, permissionCtx) : may('create', entity))) return null;

  return (
    <>
      <Button ref={triggerRef} variant="outline" onClick={onOpen ?? (() => setOpen(true))} className={className} aria-busy={busy || undefined}>
        {busy ? <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> : <Icon name="upload" />}
        {label ?? t('projects.import', 'Import')}
      </Button>
      {open && !onOpen && (
        <ImportWizard
          descriptor={descriptor}
          onClose={(didImport) => {
            setOpen(false);
            if (didImport) onImported?.();
          }}
        />
      )}
    </>
  );
}
