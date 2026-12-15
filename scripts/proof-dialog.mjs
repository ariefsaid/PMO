#!/usr/bin/env node
// Manual Chromium proof. No product data or running server required.
import { createRequire } from 'node:module';
import { blockingFindings, freePort, liveFindings, renderPlan } from './proof.mjs';

const { chromium } = createRequire(new URL('../pmo-portal/package.json', import.meta.url))('@playwright/test');
const plant = process.argv.includes('--plant-dark-defect');
const port = await freePort();
const browser = await chromium.launch({ args: [`--remote-debugging-port=${port}`] });
try {
  for (const { side, theme, width, size, zoom } of renderPlan()) {
    if (side !== 'app') continue;
    const page = await browser.newPage({ viewport: { width, height: 844 }, colorScheme: theme });
    await page.setContent(`<style>
      html { color-scheme: light dark; zoom: ${zoom} }
      dialog { padding: 24px; border: none }
      #summary { padding: 16px; border: 1px solid #ccc; border-radius: 8px }
      ${plant ? '@media (prefers-color-scheme: dark) { #summary { border: none; border-left: 4px solid #e11 } }' : ''}
      </style><main><dialog open aria-label="Order"><div id="summary">Items awaiting review</div></dialog></main>`);
    await page.getByRole('dialog').waitFor();
    const detect = liveFindings(port, 'about:blank');
    const failures = blockingFindings({ detect });
    console.log(JSON.stringify({ theme, width, size, state: 'dialog', detect, failures }));
    if (failures.length) process.exitCode = 1;
    await page.close();
  }
} finally { await browser.close(); }
