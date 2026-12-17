import { enforcedPages } from '../../scripts/design/layout-checks.mjs';

export const redesignedRoutes = Object.freeze([...enforcedPages]);

export async function scrollRevealCount(page) {
  return page.locator('[data-reveal]').count();
}
