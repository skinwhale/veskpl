/* global document, window, getComputedStyle */
import { readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { stubTurnstileScript } from './turnstile-script.mjs';

export const designWidths = Object.freeze([
  320, 360, 390, 768, 1024, 1280, 1440, 1920,
]);
export const designThemes = Object.freeze(['light', 'dark']);

// E4-09 item 22 (b): every published rules version's route, read from the
// content directory.
const rulesVersionRoutes = readdirSync(
  new URL('../../src/content/giveaway-rules/', import.meta.url),
)
  .filter((name) => name.endsWith('.md'))
  .map((name) => `/giveaway/rules/${name.slice(0, -3)}`)
  .sort();

// Pages enter this list in the ticket that redesigns them. E11.5-12 compares
// it to the complete rendered-page inventory.
export const enforcedPages = Object.freeze([
  '/',
  '/verify',
  '/me',
  '/leaderboard',
  // E11.5-09: the trust, legal and giveaway-rules pages, including every
  // published rules revision at its permanent URL.
  '/terms',
  '/privacy',
  '/giveaway/rules',
  ...rulesVersionRoutes,
  // E11.5-10: the task pages and the branded error pages.
  '/unsubscribe',
  '/dsr',
  '/giveaway/award',
  // E4-09 item 18 (P-049): the draw proof page.
  '/giveaway/draw',
  // E11.7-05: the partner programme page and the application.
  '/partners',
  '/partners/apply',
  '/partners/dashboard',
  '/partners/signup',
  '/404',
  '/500',
]);

// The prerendered 500 page has no URL of its own: the Node adapter serves its
// built file, byte for byte, as the body of any response whose render fails
// (E11.5-10). Browser checks open it at /500 by serving that same file.
export const builtErrorPages = Object.freeze({
  '/500': { status: 500, file: 'dist/client/500.html' },
});

const builtTypes = Object.freeze({
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
});

export async function openRoute(page, route, origin) {
  const target = new URL(route, origin);
  const built = builtErrorPages[route];
  if (built !== undefined) {
    const body = await readFile(
      new URL(`../../${built.file}`, import.meta.url),
    );
    // A document fulfilled by the test cannot load unrouted subresources in
    // the connected browser, so the page's assets come from the same build.
    await page.route('**/*', async (request) => {
      const url = new URL(request.request().url());
      if (url.origin !== target.origin) return request.fallback();
      if (url.href === target.href)
        return request.fulfill({
          status: built.status,
          contentType: 'text/html; charset=utf-8',
          body,
        });
      const type =
        builtTypes[url.pathname.slice(url.pathname.lastIndexOf('.'))];
      if (type === undefined) return request.continue();
      return request.fulfill({
        status: 200,
        contentType: type,
        body: await readFile(
          new URL(`../../dist/client${url.pathname}`, import.meta.url),
        ),
      });
    });
  }
  return page.goto(target.href);
}

// The site shell: BaseLayout's header and footer landmarks. E11.5-03 enforces
// the layout rules on these regions on every rendered page, while page bodies
// join `enforcedPages` in the ticket that redesigns them.
export const shellRegions = Object.freeze(['body > header', 'body > footer']);

export async function checkPageLayout(page) {
  return checkLayout(page, null);
}

export async function checkShellLayout(page) {
  return checkLayout(page, shellRegions);
}

// The same checks within named regions only, such as one landing section
// under a flag state the enforced page list does not render.
export async function checkRegionLayout(page, regions) {
  return checkLayout(page, regions);
}

// The checks, and the contact sheet's screenshots, take the state a page
// comes to rest in. A state reached by an action can be a new document (a
// form posted to a server-rendered page) whose content shows before it has
// loaded, so the load event comes first. A frame of a running transition is
// not a layout either: a disclosure chevron turning 180° is wider than its
// box mid-turn. So every running animation with an end is then let finish.
// Infinite ones (spinners) and paused ones (a test holding a frame) have no
// end to wait for and are measured as they stand.
export async function settlePage(page) {
  await page.waitForLoadState('load');
  await page.evaluate(async () => {
    const finite = () =>
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.playState === 'running' &&
            Number.isFinite(animation.effect?.getComputedTiming().endTime),
        );
    // An animation that ends can start another (a transition's end changing
    // a property), so this repeats until nothing with an end is running, a
    // bounded number of times so a self-restarting chain cannot hang a check.
    for (let pass = 0; pass < 10; pass += 1) {
      const pending = finite();
      if (pending.length === 0) break;
      await Promise.allSettled(pending.map((animation) => animation.finished));
    }
  });
}

// E11.5-11i: by design rule 12 the reduced-motion layout is the at-rest
// layout, so every check measures with reduced motion requested: nothing
// is entering, revealing or mid-scroll. The page's own preference is put
// back afterwards, so a test can go on to exercise its motion.
export async function atRest(page, measure) {
  const reduced = await page.evaluate(
    () => globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  if (!reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    return await measure();
  } finally {
    if (!reduced) await page.emulateMedia({ reducedMotion: 'no-preference' });
  }
}

// Contexts the harness opens itself are reduced-motion contexts throughout.
export const atRestContext = Object.freeze({ reducedMotion: 'reduce' });

function checkLayout(page, regions) {
  return atRest(page, () => measureLayout(page, regions));
}

async function measureLayout(page, regions) {
  await settlePage(page);
  return page.evaluate((scopes) => {
    const issues = [];
    const viewportWidth = document.documentElement.clientWidth;
    const roots =
      scopes === null
        ? [document.body]
        : scopes.flatMap((scope) => {
            const found = [...document.querySelectorAll(scope)];
            if (found.length === 0) issues.push(`missing region: ${scope}`);
            return found;
          });
    const within = (selector) =>
      roots.flatMap((root) => [...root.querySelectorAll(selector)]);
    if (scopes === null) {
      if (document.documentElement.scrollWidth > viewportWidth + 1) {
        issues.push('horizontal overflow');
      }
    } else {
      for (const root of roots) {
        const box = root.getBoundingClientRect();
        if (
          root.scrollWidth > root.clientWidth + 1 ||
          box.left < -1 ||
          box.right > viewportWidth + 1
        ) {
          issues.push(`horizontal overflow: ${root.tagName.toLowerCase()}`);
        }
      }
    }

    const visible = (element) => {
      const style = getComputedStyle(element);
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        element.getClientRects().length > 0
      );
    };
    for (const element of within('*')) {
      if (!visible(element)) continue;
      const style = getComputedStyle(element);
      if (
        element.textContent?.trim() &&
        ((['hidden', 'clip', 'visible'].includes(style.overflowX) &&
          element.scrollWidth > element.clientWidth + 1) ||
          (['hidden', 'clip', 'visible'].includes(style.overflowY) &&
            element.scrollHeight > element.clientHeight + 1))
      ) {
        const clipped =
          ['hidden', 'clip'].includes(style.overflowX) ||
          ['hidden', 'clip'].includes(style.overflowY);
        issues.push(
          `${clipped ? 'clipped' : 'overflowing'} text: ${element.tagName.toLowerCase()}`,
        );
      }
    }

    if (viewportWidth < 768) {
      for (const element of within(
        'a[href],button,input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="link"]',
      )) {
        if (!visible(element) || element.disabled) continue;
        // The skip link is intentionally translated off screen until focused.
        if (element.matches('.skip-link:not(:focus-visible)')) continue;
        const rect = element.getBoundingClientRect();
        if (rect.width < 44 || rect.height < 44) {
          issues.push(
            `small target: ${element.tagName.toLowerCase()} ${Math.round(rect.width)}x${Math.round(rect.height)}`,
          );
        }
      }
    }

    for (const [imageIndex, image] of within('img').entries()) {
      const intrinsicWidth = Number(image.getAttribute('width'));
      const intrinsicHeight = Number(image.getAttribute('height'));
      if (
        !image.hasAttribute('width') ||
        !image.hasAttribute('height') ||
        !Number.isFinite(intrinsicWidth) ||
        !Number.isFinite(intrinsicHeight) ||
        intrinsicWidth <= 0 ||
        intrinsicHeight <= 0
      ) {
        issues.push(`image without intrinsic dimensions #${imageIndex + 1}`);
      }
    }

    if (scopes === null) {
      if (within('[data-design-container]').length === 0)
        issues.push('missing design container');
    } else {
      for (const root of roots) {
        if (root.querySelector('[data-design-container]') === null)
          issues.push(
            `missing design container: ${root.tagName.toLowerCase()}`,
          );
      }
    }
    for (const element of within('[data-grid-align]')) {
      const container = element.closest('[data-design-container]');
      if (!container) {
        issues.push('grid item outside container');
        continue;
      }
      const item = element.getBoundingClientRect();
      const grid = container.getBoundingClientRect();
      const edge = element.getAttribute('data-grid-align');
      if (
        (edge === 'start' && Math.abs(item.left - grid.left) > 1) ||
        (edge === 'end' && Math.abs(item.right - grid.right) > 1)
      ) {
        issues.push(`grid misalignment: ${edge}`);
      }
    }

    const focusables = within(
      'a[href],button,input:not([type="hidden"]),select,textarea,summary,[tabindex]:not([tabindex="-1"])',
    ).filter((element) => visible(element) && !element.disabled);
    for (const element of focusables) {
      element.focus({ preventScroll: true });
      element.scrollIntoView({ block: 'end', inline: 'nearest' });
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const x = Math.min(
        viewportWidth - 1,
        Math.max(0, rect.left + rect.width / 2),
      );
      const y = Math.min(
        window.innerHeight - 1,
        Math.max(0, rect.top + rect.height / 2),
      );
      const top = document.elementFromPoint(x, y);
      if (!top || element === top || element.contains(top)) continue;
      let overlay = top;
      while (overlay && overlay !== document.body) {
        const position = getComputedStyle(overlay).position;
        if (position === 'fixed' || position === 'sticky') {
          issues.push(`focus obscured: ${element.tagName.toLowerCase()}`);
          break;
        }
        overlay = overlay.parentElement;
      }
    }
    return [...new Set(issues)];
  }, regions);
}

export async function assertEnforcedPages(browser, origin) {
  for (const route of enforcedPages) {
    for (const width of designWidths) {
      for (const theme of designThemes) {
        const context = await browser.newContext({
          ...atRestContext,
          viewport: { width, height: 900 },
          colorScheme: theme,
        });
        try {
          const page = await context.newPage();
          await stubTurnstileScript(page);
          await openRoute(page, route, origin);
          const issues = await checkPageLayout(page);
          if (issues.length)
            throw new Error(
              `${route} ${width}px ${theme}: ${issues.join(', ')}`,
            );
        } finally {
          await context.close();
        }
      }
    }
  }
}

export async function assertShellLayout(browser, origin, routes) {
  for (const route of routes) {
    for (const width of designWidths) {
      for (const theme of designThemes) {
        const context = await browser.newContext({
          ...atRestContext,
          viewport: { width, height: 900 },
          colorScheme: theme,
        });
        try {
          const page = await context.newPage();
          await stubTurnstileScript(page);
          await openRoute(page, route, origin);
          const issues = await checkShellLayout(page);
          if (issues.length)
            throw new Error(
              `shell on ${route} ${width}px ${theme}: ${issues.join(', ')}`,
            );
        } finally {
          await context.close();
        }
      }
    }
  }
}
