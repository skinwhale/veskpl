import { enforcedPages } from '../../scripts/design/layout-checks.mjs';

export const trustLedgerRoute = '/trust-ledger';

// The Ledger uses its existing content fixture when the production build
// contains no published entry. /500 uses the prerendered error document.
export const redesignedRoutes = Object.freeze([
  ...enforcedPages,
  trustLedgerRoute,
]);

// The landing's Triple Guarantee rises into view (founder, 2026-12-03). No
// other redesigned section reveals on scroll.
export async function scrollRevealCount(page) {
  return page.locator('[data-reveal]:not(#guarantee [data-reveal])').count();
}
