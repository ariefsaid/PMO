import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { LedgerCaptureRow } from './LedgerCaptureRow';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { orgTermsPlugin } from '@/src/lib/i18n';
import { setOrgTerms } from '@/src/lib/i18n/orgTerms';
import enProcurement from '../../public/locales/en/procurement.json';
import enPages from '../../public/locales/en/commonPages.json';
import idProcurement from '../../public/locales/id/procurement.json';
import idPages from '../../public/locales/id/commonPages.json';

const renderRow = (status: 'Requested' | 'Draft') => render(
  <LedgerCaptureRow status={status} existingTypes={new Set()} onCreate={async () => undefined} canWrite firstDocumentKinds={['purchase_request', 'vendor_invoice']} />,
);

describe('LedgerCaptureRow on a purchase awaiting approval (ADR-0093)', () => {
  it('offers no record action on a Requested purchase and says it is waiting for approval', () => {
    renderRow('Requested');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Waiting for approval. Documents can be recorded once it is approved.')).toBeInTheDocument();
  });
  it('says the same when the submitted request is already in the ledger', () => {
    render(<LedgerCaptureRow status="Requested" existingTypes={new Set(['PR'] as never)} onCreate={async () => undefined} canWrite />);
    expect(screen.getByTestId('ledger-awaiting-approval')).toBeInTheDocument();
  });
  it('shows nothing to a viewer who cannot record documents', () => {
    render(<LedgerCaptureRow status="Requested" existingTypes={new Set()} onCreate={async () => undefined} canWrite={false} />);
    expect(screen.queryByTestId('ledger-awaiting-approval')).toBeNull();
  });
  it('AC-PFE-010: choosing Supplier invoice as the first document of a Draft offers the supplier invoice capture', () => {
    renderRow('Draft');
    fireEvent.change(screen.getByLabelText('Record the first document'), { target: { value: 'vendor_invoice' } });
    expect(screen.getByRole('button', { name: 'Capture Supplier invoice' })).toBeInTheDocument();
  });
});

describe('LedgerCaptureRow names the first document from the catalogue, so language and renames reach it (#2799)', () => {
  afterEach(() => setOrgTerms({}));

  const captureButton = async (lng: 'en' | 'id', kind: 'goods_receipt' | 'vendor_invoice') => {
    const i18n = i18next.createInstance();
    await i18n.use(orgTermsPlugin).init({
      lng, fallbackLng: 'en', ns: ['commonPages', 'procurement'], defaultNS: 'commonPages', interpolation: { escapeValue: false },
      resources: { en: { commonPages: enPages, procurement: enProcurement }, id: { commonPages: idPages, procurement: idProcurement } },
    });
    render(<I18nextProvider i18n={i18n}>
      <LedgerCaptureRow status="Draft" existingTypes={new Set()} onCreate={async () => undefined} canWrite firstDocumentKinds={['purchase_request', kind]} />
    </I18nextProvider>);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: kind } });
    return screen.getByRole('button');
  };

  it.each([
    ['goods_receipt', 'Catat Penerimaan barang'],
    ['vendor_invoice', 'Catat Invoice supplier'],
  ] as const)('shows the %s capture button in Indonesian', async (kind, name) => {
    expect(await captureButton('id', kind)).toHaveAccessibleName(name);
  });

  it('a renamed goods receipt reaches the capture button', async () => {
    setOrgTerms({ en: { stockReceipt: { singular: 'inbound note', plural: 'inbound notes' } } });
    expect(await captureButton('en', 'goods_receipt')).toHaveAccessibleName('Capture Inbound note');
  });
});
