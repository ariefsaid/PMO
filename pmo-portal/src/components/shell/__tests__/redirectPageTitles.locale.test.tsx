import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import { Breadcrumb } from '../Breadcrumb';
import { breadcrumbForPath } from '../routeMatch';

const resources = (language: string) => Object.fromEntries(
  ['common', 'dashboard', 'financeHub'].map((namespace) => [namespace,
    JSON.parse(readFileSync(join(process.cwd(), 'public/locales', language, `${namespace}.json`), 'utf8'))]),
);

describe('redirected page titles', () => {
  it.each([
    ['/home', 'Dashboard', 'Dasbor'],
    ['/reports', 'Reports', 'Laporan'],
  ])('%s displays the destination title in English and Indonesian', async (path, english, indonesian) => {
    for (const [language, expected] of [['en', english], ['id', indonesian]]) {
      const instance = i18next.createInstance();
      await instance.init({ lng: language, fallbackLng: false, defaultNS: 'common', resources: { [language]: resources(language) } });
      const view = render(<I18nextProvider i18n={instance}><Breadcrumb parts={breadcrumbForPath(path)} /></I18nextProvider>);
      expect(view.container.querySelector('[aria-current="page"]')).toHaveTextContent(expected);
      view.unmount();
    }
    expect(breadcrumbForPath(path)[0].i18nKey).toMatch(/^(dashboard:|shell\.nav\.)/);
  });
});
