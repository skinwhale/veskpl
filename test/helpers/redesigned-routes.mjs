import { enforcedPages } from '../../scripts/design/layout-checks.mjs';
import { committedPriceData } from './price-audit.mjs';

export const trustLedgerRoute = '/trust-ledger';

const { routes: prices } = await committedPriceData();
export const redesignPriceRoutes = Object.freeze(
  prices.map(({ path }) => path),
);

// The Ledger uses its existing content fixture when the production build
// contains no published entry. /500 uses the prerendered error document.
export const redesignedRoutes = Object.freeze([
  ...enforcedPages,
  ...redesignPriceRoutes,
  trustLedgerRoute,
]);

// The landing's Triple Guarantee rises into view (founder, 2026-12-03). No
// other redesigned section reveals on scroll.
export async function scrollRevealCount(page) {
  return page.locator('[data-reveal]:not(#guarantee [data-reveal])').count();
}
