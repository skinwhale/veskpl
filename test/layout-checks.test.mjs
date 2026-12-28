import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import test, { after, before } from 'node:test';
import { chromium } from 'playwright';

import {
  atRestContext,
  checkPageLayout,
  checkShellLayout,
  shellRegions,
  designThemes,
  designWidths,
  enforcedPages,
  settlePage,
} from '../scripts/design/layout-checks.mjs';
import {
  captureContactSheet,
  runContactSheetActions,
} from '../scripts/design/contact-sheet.mjs';
import { publishedPort, reserveListenPort } from './helpers/listen-port.mjs';
import { sourcePagePaths } from './helpers/page-inventory.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';

const execFileAsync = promisify(execFile);
const container = `velskins-design-layout-${process.pid}`;
const image =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const projectRoot = fileURLToPath(new URL('..', import.meta.url));
let server;
let browser;
let browserEndpoint;

before(async () => {
  await removeOrphanedContainers();
  server = spawn(
    'docker',
    [
      'run',
      ...containerOwnerArguments(),
      '--rm',
      '--name',
      container,
      // E11.5-11i: the contact-sheet test serves its fixture from the host.
      '--add-host',
      'host.docker.internal:host-gateway',
      '--publish',
      '127.0.0.1::3000',
      '--volume',
      `${projectRoot}:/work:ro`,
      '--workdir',
      '/work',
      image,
      '/work/node_modules/.bin/playwright',
      'run-server',
      '--host',
      '0.0.0.0',
      '--port',
      '3000',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  server.stdout.on('data', (chunk) => {
    output += chunk;
  });
  server.stderr.on('data', (chunk) => {
    output += chunk;
  });
  for (
    let attempt = 0;
    attempt < 240 && !output.includes('Listening on');
    attempt += 1
  ) {
    if (server.exitCode !== null)
      throw new Error(`Playwright server exited: ${output}`);
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
  }
  assert.match(output, /Listening on/u);
  browserEndpoint = `ws://127.0.0.1:${await publishedPort(container, 3000)}/`;
  browser = await chromium.connect(browserEndpoint);
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null) {
    await execFileAsync('docker', ['stop', container]);
    await once(server, 'exit');
  }
});

// E4-09 item 22 (b): every published rules version's route, read from the
// content directory.
const rulesVersionRoutes = readdirSync(
  new URL('../src/content/giveaway-rules/', import.meta.url),
)
  .filter((name) => name.endsWith('.md'))
  .map((name) => `/giveaway/rules/${name.slice(0, -3)}`)
  .sort();

const good =
  '<!doctype html><html><head><style>body{margin:0}.container{margin:0 16px}.target{display:block;width:44px;height:44px}</style></head><body><main class="container" data-design-container><button class="target" data-grid-align="start">Go</button></main></body></html>';

test('closed widths and themes, with the redesigned pages enforced', () => {
  assert.deepEqual(designWidths, [320, 360, 390, 768, 1024, 1280, 1440, 1920]);
  assert.deepEqual(designThemes, ['light', 'dark']);
  assert.deepEqual(enforcedPages, [
    '/',
    '/verify',
    '/me',
    '/leaderboard',
    '/terms',
    '/privacy',
    '/giveaway/rules',
    ...rulesVersionRoutes,
    '/unsubscribe',
    '/dsr',
    '/giveaway/award',
    // E4-09 item 18 (P-049): the draw proof page.
    '/giveaway/draw',
    '/partners',
    '/partners/apply',
    '/partners/dashboard',
    '/partners/signup',
    '/404',
    '/500',
  ]);
});

// E11.5-12: the enforced set and the E11-05 rendered-page inventory, compared
// both ways, so a page that is never checked and a check on a page that no
// longer renders each fail.
function enforcedSetDifference(enforced, inventory) {
  return {
    unchecked: inventory.filter((route) => !enforced.includes(route)),
    unrendered: enforced.filter((route) => !inventory.includes(route)),
  };
}

test('E11.5-12: the enforced layout-check set equals the E11-05 rendered-page inventory', async () => {
  const { routes } = await sourcePagePaths();
  assert.equal(new Set(enforcedPages).size, enforcedPages.length);
  assert.deepEqual(enforcedSetDifference(enforcedPages, routes), {
    unchecked: [],
    unrendered: [],
  });
  assert.deepEqual([...enforcedPages].sort(), routes);
  // Planted drift in either direction is reported, so the equality above
  // cannot pass over a gap.
  assert.deepEqual(
    enforcedSetDifference(
      enforcedPages.filter((route) => route !== '/dsr'),
      routes,
    ),
    { unchecked: ['/dsr'], unrendered: [] },
  );
  assert.deepEqual(
    enforcedSetDifference([...enforcedPages, '/retired'], routes),
    { unchecked: [], unrendered: ['/retired'] },
  );
});

test('a sound fixture passes every layout rule', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 600 } });
  try {
    await page.setContent(good);
    assert.deepEqual(await checkPageLayout(page), []);
  } finally {
    await page.close();
  }
});

test('planted overflow, 30px target and obscured focus fail the same harness', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 300 } });
  try {
    await page.setContent(
      good.replace('</main>', '<p style="width:400px">overflow</p></main>'),
    );
    assert.ok(
      (await checkPageLayout(page)).some((issue) =>
        issue.includes('horizontal overflow'),
      ),
    );
    await page.setContent(
      good.replace('width:44px;height:44px', 'width:30px;height:30px'),
    );
    assert.ok(
      (await checkPageLayout(page)).some((issue) =>
        issue.includes('small target'),
      ),
    );
    await page.setContent(
      good.replace(
        '</main>',
        '<div style="height:500px"></div><button class="target">Focus</button></main><div style="position:fixed;bottom:0;left:0;width:100%;height:80px;background:black"></div>',
      ),
    );
    assert.ok(
      (await checkPageLayout(page)).some((issue) =>
        issue.includes('focus obscured'),
      ),
    );
  } finally {
    await page.close();
  }
});

test('clipped text, missing image dimensions and a misaligned grid item fail', async () => {
  const page = await browser.newPage({ viewport: { width: 768, height: 600 } });
  try {
    await page.setContent(
      good.replace(
        '</main>',
        '<p style="width:40px;height:20px;overflow:hidden;white-space:nowrap">This text is clipped</p><img src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" alt="fixture"><img src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" alt="bad width" width="100%" height="1"><span data-grid-align="start" style="margin-left:8px">Offset</span></main>',
      ),
    );
    const issues = await checkPageLayout(page);
    assert.ok(issues.some((issue) => issue.includes('clipped text')));
    assert.equal(
      issues.filter((issue) =>
        issue.includes('image without intrinsic dimensions'),
      ).length,
      2,
    );
    assert.ok(issues.some((issue) => issue.includes('grid misalignment')));
  } finally {
    await page.close();
  }
});

test('visibly overflowing text fails the layout harness', async () => {
  const page = await browser.newPage({ viewport: { width: 768, height: 600 } });
  try {
    await page.setContent(
      good.replace(
        '</main>',
        '<p style="height:18px;overflow:visible">First line<br>Second line<br>Third line</p></main>',
      ),
    );
    assert.ok(
      (await checkPageLayout(page)).some((issue) =>
        issue.includes('overflowing text'),
      ),
    );
  } finally {
    await page.close();
  }
});

// A disclosure chevron turning 180° is wider than its box mid-turn. The
// checks measure the state the page comes to rest in, not a frame of a
// transition, so a check started mid-turn waits for it to end.
test('the layout checks measure the page at rest, after running transitions end', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 600 } });
  try {
    await page.setContent(
      good.replace(
        '</main>',
        '<p style="width:20px"><span data-turn style="display:inline-block;width:20px;height:20px;transition:transform 600ms linear">x</span></p></main>',
      ),
    );
    const at = await page.evaluate(() => {
      const turn = globalThis.document.querySelector('[data-turn]');
      turn.getBoundingClientRect();
      turn.style.transform = 'rotate(180deg)';
      return globalThis.performance.now();
    });
    // 150ms into the linear 600ms turn: 45°, its widest.
    await page.waitForTimeout(150);
    assert.deepEqual(await checkPageLayout(page), []);
    assert.ok(
      (await page.evaluate(() => globalThis.performance.now())) - at >= 550,
      'the check waited for the turn to end',
    );
    // A box that still overflows at rest still fails.
    await page.evaluate(() => {
      globalThis.document.querySelector('[data-turn]').style.width = '80px';
    });
    assert.ok(
      (await checkPageLayout(page)).some((issue) =>
        issue.includes('overflowing text'),
      ),
    );
  } finally {
    await page.close();
  }
});

// A contact-sheet state reached by posting a form is a new document. Its
// content can show while a subresource is still loading, so the screenshot
// and the checks wait for its load event, not just for the content.
test('a state reached by an action that loads a new document settles once that document has loaded', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 600 } });
  try {
    await page.route('http://sheet.test/**', async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/slow.png') {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 1_500));
        return route.fulfill({ contentType: 'image/png', body: '' });
      }
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body:
          pathname === '/done'
            ? '<!doctype html><main class="done"><p>Done</p><img src="/slow.png" width="1" height="1" alt=""></main>'
            : '<!doctype html><form method="post" action="/done"><button>Confirm</button></form>',
      });
    });
    await page.goto('http://sheet.test/');
    await runContactSheetActions(page, [
      { action: 'click', selector: 'button' },
      { action: 'waitFor', selector: '.done' },
    ]);
    await settlePage(page);
    assert.equal(
      await page.evaluate(() => globalThis.document.readyState),
      'complete',
    );
  } finally {
    await page.close();
  }
});

test('the layout checks do not wait on infinite or paused animations', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 600 } });
  try {
    await page.setContent(
      good.replace(
        '</main>',
        '<style>@keyframes spin{to{transform:rotate(1turn)}}</style><span data-spin style="display:inline-block;width:16px;height:16px;animation:spin 1s linear infinite"></span><span data-held style="display:inline-block;width:16px;height:16px;animation:spin 60s linear 1"></span></main>',
      ),
    );
    await page.evaluate(() => {
      for (const animation of globalThis.document
        .querySelector('[data-held]')
        .getAnimations())
        animation.pause();
    });
    const started = Date.now();
    assert.deepEqual(await checkPageLayout(page), []);
    assert.ok(Date.now() - started < 5_000, 'the check did not wait');
  } finally {
    await page.close();
  }
});

test('contact-sheet actions can reach a named interactive state without serialising input', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 300 } });
  try {
    await page.setContent(
      '<input id="entry"><button id="show" onclick="document.getElementById(\'result\').hidden=false">Show</button><p id="result" hidden>Done</p><div style="height:800px"></div>',
    );
    await runContactSheetActions(page, [
      { action: 'fill', selector: '#entry', value: 'fixture-only' },
      { action: 'press', selector: '#entry', key: 'Tab' },
      { action: 'click', selector: '#show' },
      { action: 'waitFor', selector: '#result' },
      { action: 'scroll', y: 500 },
    ]);
    assert.equal(await page.locator('#result').isVisible(), true);
    assert.equal(await page.locator('#entry').inputValue(), 'fixture-only');
    assert.ok(await page.evaluate(() => globalThis.scrollY > 0));
    await assert.rejects(
      runContactSheetActions(page, [{ action: 'evaluate', selector: '#show' }]),
    );
  } finally {
    await page.close();
  }
});

// E11.5-03: the shell check applies the same rules to the header and footer.
const shell = (header, main, footer) =>
  `<!doctype html><html><head><style>body{margin:0}.c{margin:0 16px}.t{display:block;width:44px;height:44px}</style></head><body><header><div class="c" data-design-container>${header}</div></header><main>${main}</main><footer><div class="c" data-design-container>${footer}</div></footer></body></html>`;
const target = '<a class="t" href="#">Go</a>';

test('the shell check covers exactly the header and footer landmarks', async () => {
  assert.deepEqual(shellRegions, ['body > header', 'body > footer']);
  const page = await browser.newPage({ viewport: { width: 320, height: 600 } });
  try {
    await page.setContent(shell(target, target, target));
    assert.deepEqual(await checkShellLayout(page), []);

    // A body defect is outside the shell, so the shell check leaves it to the
    // page's own enforcement, while the full-page check still sees it.
    await page.setContent(
      shell(
        target,
        '<a href="#" style="display:block;width:30px;height:30px">x</a><p style="width:400px">wide</p>',
        target,
      ),
    );
    assert.deepEqual(await checkShellLayout(page), []);
    const fullPage = await checkPageLayout(page);
    assert.ok(fullPage.some((issue) => issue.includes('small target')));
    assert.ok(fullPage.includes('horizontal overflow'));
  } finally {
    await page.close();
  }
});

test('planted shell defects fail the shell check in the header and in the footer', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 300 } });
  try {
    const small =
      '<a href="#" style="display:block;width:30px;height:30px">x</a>';
    await page.setContent(shell(small, '', target));
    assert.ok(
      (await checkShellLayout(page)).some((issue) =>
        issue.includes('small target'),
      ),
    );
    await page.setContent(shell(target, '', small));
    assert.ok(
      (await checkShellLayout(page)).some((issue) =>
        issue.includes('small target'),
      ),
    );
    await page.setContent(
      shell(`${target}<p style="width:400px">wide</p>`, '', target),
    );
    assert.ok(
      (await checkShellLayout(page)).includes('horizontal overflow: header'),
    );
    await page.setContent(
      shell(
        target,
        '<div style="height:900px"></div>',
        `${target}<div style="position:fixed;bottom:0;left:0;width:100%;height:120px;background:black"></div>`,
      ).replace(
        '</footer>',
        '<div style="height:600px"></div><a class="t" href="#">Late</a></footer>',
      ),
    );
    assert.ok(
      (await checkShellLayout(page)).some((issue) =>
        issue.includes('focus obscured'),
      ),
    );
    await page.setContent(
      shell(target, '', target).replace(' data-design-container', ''),
    );
    assert.ok(
      (await checkShellLayout(page)).includes(
        'missing design container: header',
      ),
    );
    await page.setContent(
      '<!doctype html><html><body><main><a class="t" href="#">Go</a></main></body></html>',
    );
    assert.deepEqual(await checkShellLayout(page), [
      'missing region: body > header',
      'missing region: body > footer',
    ]);
  } finally {
    await page.close();
  }
});

// E11.5-11i: by design rule 12 the reduced-motion layout is the at-rest
// layout. A page whose motion would overflow while it moves passes, because
// the checks measure it at rest, and the page keeps its own preference.
const movingWhileAnimated = good.replace(
  '</main>',
  '<style>@media (prefers-reduced-motion: no-preference) { .moving { translate: 400px 0; } }</style><p class="moving">Moving text</p></main>',
);

test('the layout checks measure in the reduced-motion context, and put the page preference back', async () => {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const page = await browser.newPage({
      viewport: { width: 320, height: 600 },
      reducedMotion,
    });
    try {
      await page.setContent(movingWhileAnimated);
      const overflows = () =>
        page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth >
            globalThis.document.documentElement.clientWidth,
        );
      assert.equal(await overflows(), reducedMotion === 'no-preference');
      assert.deepEqual(await checkPageLayout(page), [], reducedMotion);
      assert.deepEqual(await checkShellLayout(page), [
        'missing region: body > header',
        'missing region: body > footer',
      ]);
      assert.equal(
        await page.evaluate(
          () =>
            globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches,
        ),
        reducedMotion === 'reduce',
        `${reducedMotion} is restored`,
      );
      assert.equal(await overflows(), reducedMotion === 'no-preference');
    } finally {
      await page.close();
    }
  }
  // A defect that is there at rest still fails.
  const page = await browser.newPage({ viewport: { width: 320, height: 600 } });
  try {
    await page.setContent(
      movingWhileAnimated.replace(
        'no-preference) { .moving',
        'reduce) { .moving',
      ),
    );
    assert.ok((await checkPageLayout(page)).includes('horizontal overflow'));
  } finally {
    await page.close();
  }
});

test('the contact sheet screenshots every width and theme at rest, in a reduced-motion context', async () => {
  assert.deepEqual(atRestContext, { reducedMotion: 'reduce' });
  const fixture = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(movingWhileAnimated);
  });
  // On 0.0.0.0 below the ephemeral range, as the app server listens, so the
  // browser container can reach it through host.docker.internal.
  fixture.listen(await reserveListenPort(), '0.0.0.0');
  await once(fixture, 'listening');
  const origin = `http://host.docker.internal:${fixture.address().port}`;
  // On a WSL host a new listener is reachable from the container only once
  // the host's port forwarding has picked it up, so wait for it, bounded.
  const probe = await browser.newPage();
  try {
    for (let attempt = 0; ; attempt += 1) {
      const reached = await probe
        .goto(origin)
        .then((response) => response?.ok())
        .catch(() => false);
      if (reached) break;
      assert.ok(attempt < 120, 'the fixture server is reachable');
      await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
    }
  } finally {
    await probe.close();
  }
  const output = await mkdtemp(join(tmpdir(), 'velskins-contact-sheet-'));
  try {
    const captures = await captureContactSheet({
      origin,
      entries: [{ route: '/', state: 'motion-at-rest' }],
      output,
      browserEndpoint,
    });
    assert.equal(captures.length, designWidths.length * designThemes.length);
    for (const capture of captures) {
      assert.deepEqual(capture.layoutIssues, [], capture.filename);
      // A full-page screenshot is as wide as the page's scrollable area, so
      // a frame taken while the text is moved 400px right would be wider.
      const png = await readFile(join(output, capture.filename));
      assert.equal(png.readUInt32BE(16), capture.width, capture.filename);
    }
  } finally {
    fixture.close();
    await rm(output, { force: true, recursive: true });
  }
});

test('a failed capture names its state, width, theme, full-page flag and page height, with the original error as cause', async () => {
  // E11.6-11a (founder decision D-035 Q2, 2026-11-20). The fault is injected
  // through the `run` hook, which receives the page just before its capture.
  const pageHeight = 2345;
  const fixture = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(
      `<!doctype html><html lang="en"><title>Tall</title><body style="margin:0"><main class="container" style="height:${pageHeight}px"></main></body></html>`,
    );
  });
  fixture.listen(await reserveListenPort(), '0.0.0.0');
  await once(fixture, 'listening');
  const origin = `http://host.docker.internal:${fixture.address().port}`;
  // On a WSL host a new listener is reachable from the container only once
  // the host's port forwarding has picked it up, so wait for it, bounded.
  const probe = await browser.newPage();
  try {
    for (let attempt = 0; ; attempt += 1) {
      const reached = await probe
        .goto(origin)
        .then((response) => response?.ok())
        .catch(() => false);
      if (reached) break;
      assert.ok(attempt < 120, 'the fixture server is reachable');
      await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
    }
  } finally {
    await probe.close();
  }
  const output = await mkdtemp(join(tmpdir(), 'velskins-contact-sheet-'));
  const [width] = designWidths;
  const [theme] = designThemes;
  const capture = (state, fault, fullPage, browserLog) =>
    captureContactSheet({
      origin,
      entries: [
        {
          route: '/',
          state,
          widths: [width],
          ...(fullPage === undefined ? {} : { fullPage }),
          run: (page) => {
            page.screenshot = async () => fault(page);
          },
        },
      ],
      output,
      browserEndpoint,
      ...(browserLog === undefined ? {} : { browserLog }),
    });
  try {
    const unableToCapture = new Error(
      'page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot',
    );
    const failure = await capture('capture-fault', () => {
      throw unableToCapture;
    }).then(
      () => assert.fail('the capture failure is thrown'),
      (error) => error,
    );
    assert.equal(failure.cause, unableToCapture);
    assert.equal(
      failure.message,
      `Screenshot of capture-fault at ${width}px in the ${theme} theme failed (fullPage: true, page scroll height: ${pageHeight}px): ${unableToCapture.message}`,
    );

    // A page that cannot answer the height read is reported as "unknown",
    // within the read's time limit, and the original error is still thrown.
    const stillUnable = new Error('Unable to capture screenshot');
    const unanswered = await capture(
      'capture-fault-unanswered',
      (page) => {
        page.evaluate = () => new Promise(() => {});
        throw stillUnable;
      },
      false,
    ).then(
      () => assert.fail('the capture failure is thrown'),
      (error) => error,
    );
    assert.equal(unanswered.cause, stillUnable);
    assert.equal(
      unanswered.message,
      `Screenshot of capture-fault-unanswered at ${width}px in the ${theme} theme failed (fullPage: false, page scroll height: unknown): ${stillUnable.message}`,
    );

    // A caller that supplies the browser's log gets it under "Browser log:",
    // with Chromium's error still the cause (founder decision D-205,
    // 2026-12-26, G3-3-B3).
    const browserLogTail = [
      'pw:browser <launching> chromium',
      'pw:browser [pid=42][err] a line from the browser',
    ];
    const logged = await capture(
      'capture-fault-logged',
      () => {
        throw unableToCapture;
      },
      undefined,
      () => browserLogTail.join('\n'),
    ).then(
      () => assert.fail('the capture failure is thrown'),
      (error) => error,
    );
    assert.equal(logged.cause, unableToCapture);
    assert.equal(
      logged.message,
      `Screenshot of capture-fault-logged at ${width}px in the ${theme} theme failed (fullPage: true, page scroll height: ${pageHeight}px): ${unableToCapture.message}\nBrowser log:\n${browserLogTail.join('\n')}`,
    );
  } finally {
    fixture.close();
    await rm(output, { force: true, recursive: true });
  }
});
