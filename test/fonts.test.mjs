import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const executeFile = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const tokens = new URL('../src/styles/tokens.css', import.meta.url);
const layout = new URL('../src/layouts/BaseLayout.astro', import.meta.url);
const playwrightImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';

const families = ['Schibsted Grotesk', 'IBM Plex Sans', 'IBM Plex Mono'];

test('every shipped web font face swaps and uses only same-origin font sources', async () => {
  const css = await readFile(tokens, 'utf8');
  const served = new Map();
  for (const [, block] of css.matchAll(/@font-face\s*\{([^}]+)\}/gu)) {
    const family = /font-family:\s*'([^']+)'/u.exec(block)?.[1];
    const urls = [...block.matchAll(/url\(\s*['"]?([^\s'")]+)/gu)].map(
      (match) => match[1],
    );
    if (urls.length === 0) continue;
    assert.match(block, /font-display:\s*swap;/u);
    assert.match(block, /unicode-range:/u);
    assert.ok(families.includes(family), family);
    for (const url of urls) {
      assert.match(url, /^\/fonts\/[a-z0-9-]+\.woff2?$/u);
    }
    served.set(family, [...(served.get(family) ?? []), ...urls]);
  }
  assert.deepEqual(
    [...served.entries()].map(([family, urls]) => [
      family,
      urls.filter((url) => url.endsWith('.woff2')).length,
    ]),
    families.map((family) => [family, 2]),
  );
});

test('Chromium renders all three local families and equal-width digits', async () => {
  const source = await readFile(layout, 'utf8');
  const [body, headings] = ['body', ':where(h1, h2, h3, h4, h5, h6)'].map(
    (selector) => {
      const rule = source.split(`:global(${selector}) {`)[1]?.split('}')[0];
      assert.ok(rule, `missing layout rule for ${selector}`);
      return `${selector} {${rule}}`;
    },
  );

  // The same pinned browser image as the rendered landing suite. Loopback
  // and interception keep this typography fixture independent of DB setup.
  const script = `
    import assert from 'node:assert/strict';
    import { readFile } from 'node:fs/promises';
    import { chromium } from 'playwright';
    const origin = 'http://127.0.0.1';
    const families = ${JSON.stringify(families)};
    const css = await readFile('src/styles/tokens.css', 'utf8');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const fontRequests = new Set();
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.href === origin + '/') {
          const glyphs = 'ÀäÖøåß ąęłńśźż';
          await route.fulfill({ contentType: 'text/html; charset=utf-8', body:
            '<style>' + css + ${JSON.stringify(body + headings)} +
            '</style><h1 id="display">' + glyphs + '</h1><p id="body">' + glyphs +
            '</p><p class="tabular-figure" id="mono">' + glyphs + '</p>'
          });
        } else if (route.request().resourceType() === 'font') {
          fontRequests.add(url.href);
          if (url.origin === origin && /^\\/fonts\\/[a-z0-9-]+\\.woff2$/.test(url.pathname)) {
            await route.fulfill({ path: 'public' + url.pathname, contentType: 'font/woff2' });
          } else {
            await route.abort();
          }
        } else {
          await route.abort();
        }
      });
      await page.goto(origin);
      const measurements = await page.evaluate(async () => {
        await document.fonts.ready;
        return ['display', 'body', 'mono'].map((id) => {
          const node = document.getElementById(id);
          const widths = Array.from('0123456789', (digit) => {
            const sample = document.createElement('span');
            sample.style.display = 'inline-block';
            sample.textContent = digit.repeat(16);
            node.append(sample);
            return sample.getBoundingClientRect().width;
          });
          return { widths, variant: getComputedStyle(node).fontVariantNumeric };
        });
      });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const { root } = await cdp.send('DOM.getDocument');
      for (const [index, id] of ['display', 'body', 'mono'].entries()) {
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#' + id });
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
        assert.ok(fonts.length > 0, id);
        assert.ok(fonts.every((font) => font.isCustomFont && font.familyName.startsWith(families[index])), JSON.stringify(fonts));
        assert.equal(measurements[index].variant, 'tabular-nums', id);
        assert.equal(new Set(measurements[index].widths).size, 1, id);
      }
      assert.deepEqual([...fontRequests].sort(), families.flatMap((family) =>
        ['latin', 'latin-ext'].map((subset) =>
          origin + '/fonts/' + family.toLowerCase().replaceAll(' ', '-') + '-' + subset + '-wght-normal.woff2'
        )
      ).sort());
    } finally {
      await browser.close();
    }
  `;
  await executeFile('docker', [
    'run',
    '--rm',
    '--network',
    'none',
    '--volume',
    `${root}:/work:ro`,
    '--workdir',
    '/work',
    playwrightImage,
    'node',
    '--input-type=module',
    '-e',
    script,
  ]);
});
