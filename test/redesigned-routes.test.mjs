import assert from 'node:assert/strict';
import test from 'node:test';

import { sourcePagePaths } from './helpers/page-inventory.mjs';
import { committedPriceData } from './helpers/price-audit.mjs';
import { redesignedRoutes } from './helpers/redesigned-routes.mjs';

function matchesPattern(route, pattern) {
  const parts = route.split('/');
  const segments = pattern.split('/');
  return (
    parts.length === segments.length &&
    segments.every((segment, index) =>
      segment.startsWith('[') ? parts[index] !== '' : segment === parts[index],
    )
  );
}

test('the reveal guard inventories every rendered route and every data route pattern', async () => {
  const inventory = await sourcePagePaths();
  const prices = await committedPriceData();
  const dataPaths = [...prices.routes.map(({ path }) => path), '/trust-ledger'];
  assert.deepEqual(
    redesignedRoutes.toSorted(),
    [...inventory.routes, ...dataPaths].sort(),
  );
  assert.equal(new Set(redesignedRoutes).size, redesignedRoutes.length);
  for (const pattern of inventory.dataRoutes) {
    assert.ok(
      dataPaths.some((path) => matchesPattern(path, pattern)),
      pattern,
    );
  }
  for (const path of dataPaths) {
    assert.ok(
      inventory.dataRoutes.some((pattern) => matchesPattern(path, pattern)),
      path,
    );
  }
});
