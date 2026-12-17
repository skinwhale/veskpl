import assert from 'node:assert/strict';
import test from 'node:test';

import { chromium } from 'playwright';

import { startBrowserServer } from '../scripts/design/full-contact-sheet.mjs';
import { startPriceAuditServer } from './helpers/price-audit.mjs';

test('the price panel has no transition configured under reduced motion', async () => {
  const app = await startPriceAuditServer({
    label: 'Price tabs motion test',
    host: '0.0.0.0',
    flags: { 'prices.pages': true },
  });
  try {
    const server = await startBrowserServer(
      `velskins-price-motion-playwright-${process.pid}`,
    );
    try {
      const browser = await chromium.connect(server.endpoint);
      try {
        const page = await browser.newPage({
          reducedMotion: 'reduce',
          viewport: { width: 1440, height: 900 },
        });
        await page.route('https://challenges.cloudflare.com/**', (route) =>
          route.abort(),
        );
        const response = await page.goto(
          `http://host.docker.internal:${app.port}/prices/spotify`,
        );
        assert.equal(response.status(), 200);
        assert.equal(
          await page
            .locator('.price-tabs__panel')
            .evaluate(
              (panel) => globalThis.getComputedStyle(panel).transitionDuration,
            ),
          '0s',
        );
      } finally {
        await browser.close();
      }
    } finally {
      await server.stop();
    }
  } finally {
    await app.dispose();
  }
});
