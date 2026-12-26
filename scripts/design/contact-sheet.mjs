import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';
import {
  atRestContext,
  checkPageLayout,
  designThemes,
  designWidths,
  openRoute,
  settlePage,
} from './layout-checks.mjs';

function option(name) {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
}

function safeName(value) {
  const safe = value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/gu, '-')
    .replace(/^-|-$/gu, '');
  if (!safe) throw new Error('Each route/state needs a filename-safe label.');
  return safe;
}

function escapeHtml(value) {
  return value.replace(
    /[&<>"']/gu,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ],
  );
}

export async function runContactSheetActions(page, actions = []) {
  for (const step of actions) {
    if (typeof step !== 'object' || step === null)
      throw new Error('Invalid contact-sheet action.');
    if (step.action === 'scroll' && Number.isFinite(step.y) && step.y >= 0) {
      await page.evaluate((y) => globalThis.scrollTo(0, y), step.y);
    } else if (typeof step.selector === 'string' && step.selector.length > 0) {
      const target = page.locator(step.selector);
      if (step.action === 'click') await target.click();
      else if (step.action === 'focus') await target.focus();
      else if (step.action === 'fill' && typeof step.value === 'string')
        await target.fill(step.value);
      else if (step.action === 'press' && typeof step.key === 'string')
        await target.press(step.key);
      else if (step.action === 'waitFor')
        await target.waitFor({ state: 'visible' });
      else throw new Error(`Unsupported contact-sheet action: ${step.action}`);
    } else throw new Error(`Unsupported contact-sheet action: ${step.action}`);
  }
}

// The index of a contact sheet: one card per capture, and the same list as
// JSON. A caller that captures a sheet in parts writes one index over all of
// them.
export async function writeContactSheetIndex(directory, captures) {
  const cards = captures
    .map(
      ({ state, width, theme, filename }) =>
        `<figure><img src="${escapeHtml(filename)}" alt="${escapeHtml(state)} at ${width}px in ${theme} theme" loading="lazy"><figcaption>${escapeHtml(state)} · ${width}px · ${theme}</figcaption></figure>`,
    )
    .join('\n');
  await writeFile(
    join(directory, 'index.html'),
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>Valstara design contact sheet</title><style>body{font:16px system-ui;margin:24px;background:#eee}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:24px}figure{margin:0}img{width:100%;height:auto}figcaption{padding:8px}</style><main>${cards}</main></html>`,
  );
  await writeFile(
    join(directory, 'index.json'),
    JSON.stringify(captures, null, 2),
  );
}

// The longest a failed capture waits to read the page's height for its error
// message. The read only describes the failure, so a page that cannot answer
// is reported as "unknown" rather than holding the run.
const failedCaptureHeightReadMilliseconds = 2_000;

async function scrollHeightOrUnknown(page) {
  let timer;
  try {
    const height = await Promise.race([
      page.evaluate(() => globalThis.document.documentElement.scrollHeight),
      new Promise((_resolve, reject) => {
        timer = globalThis.setTimeout(
          () => reject(new Error('The height read timed out.')),
          failedCaptureHeightReadMilliseconds,
        );
      }),
    ]);
    return Number.isFinite(height) ? `${height}px` : 'unknown';
  } catch {
    return 'unknown';
  } finally {
    globalThis.clearTimeout(timer);
  }
}

// A failed capture names what it was capturing, with Chromium's own error as
// its cause (E11.6-11a, founder decision D-035 Q2, 2026-11-20). The CI log of
// "Unable to capture screenshot" on 2026-11-19 named neither the state nor the
// page size (docs/testing/strategy.md#unable-to-capture-screenshot). It is
// thrown again: never retried, never skipped. A caller that runs its own
// browser container may pass `browserLog`, which returns the browser's recent
// log; the error then carries it under "Browser log:" (founder decision D-205,
// 2026-12-26, G3-3-B3). Without it, the message is unchanged.
async function captureFailure(
  error,
  page,
  { state, width, theme, fullPage },
  browserLog,
) {
  const height = await scrollHeightOrUnknown(page);
  const message = `Screenshot of ${state} at ${width}px in the ${theme} theme failed (fullPage: ${fullPage}, page scroll height: ${height}): ${error?.message ?? error}`;
  return new Error(
    browserLog === undefined
      ? message
      : `${message}\nBrowser log:\n${await browserLog()}`,
    { cause: error },
  );
}

export async function captureContactSheet({
  origin,
  entries,
  output,
  browserEndpoint,
  browserLog,
}) {
  if (browserLog !== undefined && typeof browserLog !== 'function')
    throw new Error('browserLog must be a function.');
  const base = new URL(origin);
  const directory = resolve(output);
  await mkdir(directory, { recursive: true });
  const browser = browserEndpoint
    ? await chromium.connect(browserEndpoint)
    : await chromium.launch();
  const captures = [];
  const labels = new Set();
  try {
    for (const entry of entries) {
      if (typeof entry.route !== 'string' || typeof entry.state !== 'string')
        throw new Error('Each manifest entry needs route and state strings.');
      const url = new URL(entry.route, base);
      if (url.origin !== base.origin)
        throw new Error('Contact-sheet routes must be same-origin.');
      // E11.5-12: an error page is captured at its own status (404, 500);
      // every other state must answer 2xx.
      if (entry.status !== undefined && !Number.isInteger(entry.status))
        throw new Error(`${entry.state}: status must be an integer.`);
      for (const hook of ['prepare', 'setup', 'run'])
        if (entry[hook] !== undefined && typeof entry[hook] !== 'function')
          throw new Error(`${entry.state}: ${hook} must be a function.`);
      // A state that exists only at some widths (the mobile sticky bar) names
      // them; every other state is captured at every design width.
      const widths = entry.widths ?? designWidths;
      if (
        !Array.isArray(widths) ||
        widths.length === 0 ||
        widths.some((width) => !designWidths.includes(width))
      )
        throw new Error(`${entry.state}: widths must be design widths.`);
      const label = safeName(entry.state);
      if (labels.has(label))
        throw new Error(`Duplicate contact-sheet state label: ${label}`);
      labels.add(label);
      // Programmatic callers only: `prepare` runs once before the entry's
      // captures (a flag change, say), `setup` on each new context before
      // the page opens (a Turnstile stand-in, an answered route) and `run`
      // after the declarative actions (a state no action list can reach).
      await entry.prepare?.();
      for (const width of widths) {
        for (const theme of designThemes) {
          // Screenshots are taken at rest, in a reduced-motion context
          // (E11.5-11i): nothing entering, revealing or cross-fading.
          const context = await browser.newContext({
            ...atRestContext,
            viewport: { width, height: 900 },
            colorScheme: theme,
            javaScriptEnabled: entry.javaScriptEnabled !== false,
          });
          try {
            await entry.setup?.(context);
            const page = await context.newPage();
            // Through the harness's opener, so the prerendered 500 page is
            // served at /500 exactly as the layout checks open it. Protected
            // forms keep Turnstile active after load, so it waits for the
            // load event, never for network silence.
            const response = await openRoute(
              page,
              `${url.pathname}${url.search}${url.hash}`,
              base,
            );
            const status = response?.status();
            if (
              entry.status === undefined
                ? !response?.ok()
                : status !== entry.status
            )
              throw new Error(
                `${entry.state} returned ${status ?? 'no response'}`,
              );
            await runContactSheetActions(page, entry.actions);
            await entry.run?.(page);
            // The screenshot and the checks take the same loaded, settled
            // state, including after an action that loads a new document.
            await settlePage(page);
            const filename = `${label}-${width}-${theme}.png`;
            // A state drawn over the viewport (a fixed bar) sets `fullPage:
            // false`, so the capture shows the viewport the bar sits in.
            const fullPage = entry.fullPage !== false;
            try {
              await page.screenshot({
                path: join(directory, filename),
                fullPage,
              });
            } catch (error) {
              throw await captureFailure(
                error,
                page,
                { state: entry.state, width, theme, fullPage },
                browserLog,
              );
            }
            const layoutIssues = await checkPageLayout(page);
            captures.push({
              state: entry.state,
              width,
              theme,
              filename,
              layoutIssues,
            });
          } finally {
            await context.close();
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
  await writeContactSheetIndex(directory, captures);
  return captures;
}

if (import.meta.url === new URL(process.argv[1], 'file:').href) {
  const origin = option('--origin') ?? 'http://127.0.0.1:4321';
  const output = option('--output') ?? '.design-contact-sheets/before';
  const manifest = option('--manifest');
  const entries = manifest
    ? JSON.parse(await readFile(manifest, 'utf8'))
    : [
        {
          route: option('--route') ?? '/',
          state: option('--state') ?? 'landing-before',
        },
      ];
  const captures = await captureContactSheet({
    origin,
    entries,
    output,
    browserEndpoint: option('--browser-ws'),
  });
  process.stdout.write(`Captured ${captures.length} views in ${output}\n`);
}
