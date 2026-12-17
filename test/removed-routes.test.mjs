import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchRoutes, startPriceAuditServer } from './helpers/price-audit.mjs';

test('the price index, price routes and their children return 404', async (t) => {
  const app = await startPriceAuditServer({ label: 'Removed routes' });
  t.after(app.dispose);
  const paths = [
    '/prices',
    '/prices/spotify',
    '/prices/countries/sweden',
    '/prices/spotify/sweden',
    '/prices/spotify/sweden?ref=ABCDEFGHJKMN',
    '/price-index',
    '/price-index/2026-11',
    '/de/prices/spotify/sweden',
    '/de/price-index/2026-11',
    '/sitemaps/prices-service-market.xml',
    '/sitemaps/prices-index.xml',
    '/sitemaps/prices-service-hubs.xml',
    '/sitemaps/prices-market-hubs.xml',
    '/sitemaps/price-index-monthly.xml',
  ];
  const responses = await fetchRoutes(app.port, ['/', ...paths]);
  assert.equal(responses.get('/').status, 200);
  for (const path of paths) assert.equal(responses.get(path).status, 404, path);
});
