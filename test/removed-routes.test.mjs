import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';

import {
  fetchRoutes,
  fixtureAdminHeaders,
  startRenderedSiteServer,
} from './helpers/rendered-site.mjs';

test('the price index, price routes and their children return 404', async (t) => {
  const app = await startRenderedSiteServer({ label: 'Removed routes' });
  t.after(app.dispose);
  const priceCard = `/images/og/${Buffer.from('/de/prices/spotify/sweden').toString('base64url')}.png`;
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
    priceCard,
    '/sitemaps/prices-service-market.xml',
    '/sitemaps/prices-index.xml',
    '/sitemaps/prices-service-hubs.xml',
    '/sitemaps/prices-market-hubs.xml',
    '/sitemaps/price-index-monthly.xml',
  ];
  const responses = await fetchRoutes(app.port, ['/', ...paths]);
  assert.equal(responses.get('/').status, 200);
  for (const path of paths) assert.equal(responses.get(path).status, 404, path);
  assert.match(
    responses.get(priceCard).headers.get('content-type') ?? '',
    /^text\/html\b/u,
    priceCard,
  );
});

test('the removed trust pages, sitemap and admin endpoint return 404, and a registered admin route still requires authentication', async (t) => {
  const app = await startRenderedSiteServer({
    label: 'Removed trust routes',
    flags: { 'site.languages': true },
  });
  t.after(app.dispose);
  const publicPaths = [
    '/trust-ledger',
    '/legit',
    '/guarantee',
    '/about',
    '/sitemaps/trust-ledger.xml',
    ...['de', 'es', 'fr', 'it', 'pl', 'sv'].flatMap((language) =>
      ['/trust-ledger', '/legit', '/guarantee', '/about'].map(
        (path) => `/${language}${path}`,
      ),
    ),
  ];
  const responses = await fetchRoutes(app.port, ['/', ...publicPaths]);
  assert.equal(responses.get('/').status, 200);
  for (const path of publicPaths) {
    assert.equal(responses.get(path).status, 404, path);
  }

  const adminBase = `http://127.0.0.1:${app.port}/api/admin`;
  const endpoint = `${adminBase}/trust-ledger/waitlist`;
  const anonymous = await globalThis.fetch(endpoint);
  assert.equal(anonymous.status, 404);
  const admin = await globalThis.fetch(endpoint, {
    headers: fixtureAdminHeaders(new Date()),
  });
  assert.equal(admin.status, 404);

  const health = `${adminBase}/health`;
  const anonymousHealth = await globalThis.fetch(health);
  assert.equal(anonymousHealth.status, 401);
  const adminHealth = await globalThis.fetch(health, {
    headers: fixtureAdminHeaders(new Date()),
  });
  assert.equal(adminHealth.status, 200);
});

test('the former partner flyer returns 404', async (t) => {
  const app = await startRenderedSiteServer({
    label: 'Removed partner route',
    flags: { 'partners.enabled': true, 'site.languages': true },
  });
  t.after(app.dispose);
  const paths = ['/partners/dashboard/flyer', '/de/partners/dashboard/flyer'];
  const responses = await fetchRoutes(app.port, [
    '/partners/dashboard',
    ...paths,
  ]);
  assert.equal(responses.get('/partners/dashboard').status, 200);
  for (const path of paths) assert.equal(responses.get(path).status, 404, path);
});

test('the former survey endpoint rejects POST with 404', async (t) => {
  const app = await startRenderedSiteServer({ label: 'Removed survey route' });
  t.after(app.dispose);
  const response = await globalThis.fetch(
    `http://127.0.0.1:${app.port}/api/survey`,
    { method: 'POST' },
  );
  assert.equal(response.status, 404);
});
