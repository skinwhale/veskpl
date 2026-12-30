import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import test, { before } from 'node:test';

import { giveaway1Copy } from '../src/copy/giveaway.ts';
import { landingCopy } from '../src/copy/landing.ts';
import { joinCopy, signupFormCopy } from '../src/copy/join.ts';
import { createReferralCaptureService } from '../src/server/referral/capture.ts';
import {
  landingCloseHeading,
  landingFaq,
} from '../src/server/referral/landing-presentation.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { renderLanding } from './helpers/landing-render.mjs';

// The retired brand name, read from the copy rules' term table
// (scripts/forbidden-copy.json), so that no test holds it.
const legacyName = JSON.parse(
  readFileSync(
    new URL('../scripts/forbidden-copy.json', import.meta.url),
    'utf8',
  ),
).entries.find(({ replacement }) => replacement === 'Velskins').term;
const LegacyName = legacyName[0].toUpperCase() + legacyName.slice(1);

// Astro escapes text content the way the HTML spec requires, so copy strings
// carrying an apostrophe or quote reach the page as entities. Assert against
// the escaped form rather than the raw source string.
function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function rendersCopy(body, value) {
  return body.includes(escapeHtml(value));
}
const signupOn = { enabled: true, key: 'signup.enabled' };
const signupOff = { enabled: false, key: 'signup.enabled' };
const giveawayShown = { enabled: true, key: 'giveaway.visible' };

before(async () => {
  await ensureAppBuild();
});

test('with signup.enabled on, the landing page renders the signup form and every section', async () => {
  const { body, setCookie } = await renderLanding({
    flags: [signupOn, giveawayShown],
    signedIn: true,
  });

  // The form posts to the signup route with no extra attributes, so the E1-11
  // slice's contract holds and E3-05 can later hydrate exactly this element.
  assert.equal(
    body.split('<form action="/api/signup" method="post">').length - 1,
    2,
    'the hero form and the closing form',
  );
  assert.match(body, /name="email"/u);

  // Every visible string comes from the copy layer, not from inline prose.
  assert.ok(rendersCopy(body, landingCopy.hero.heading));
  // The guarantee's name is a link in a sentence, so sentences that may name
  // it are compared without their links.
  const withoutLinks = body.replaceAll(/<\/?a\b[^>]*>/gu, '');
  // E5-13 item 3 (founder-authorised 2026-12-27): the closing panel's heading
  // renders once and its line renders (design spec §4.13).
  assert.equal(body.split(landingCloseHeading()).length - 1, 1);
  assert.ok(rendersCopy(body, landingCopy.close.line));
  assert.ok(rendersCopy(body, joinCopy.submit));
  // E5-04 named rewrite (founder-authorised 2026-12-27): How joining works.
  assert.ok(rendersCopy(body, landingCopy.joining.heading));
  assert.ok(rendersCopy(body, giveaway1Copy.heading));
  // E11.9-11 named rewrite (founder-authorised 2026-12-01): the questions
  // for the rendered flag state (giveaway.open off, its registered default).
  for (const item of landingFaq(true)) {
    assert.ok(rendersCopy(body, item.question));
    assert.ok(rendersCopy(withoutLinks, item.answer));
  }

  // The paused message is absent while signups are open.
  assert.ok(!rendersCopy(body, landingCopy.paused.heading));

  // A rendered page sets no cookie.
  assert.equal(setCookie, null);
});

test('sections and header targets follow the landing brief in DOM order', async () => {
  const { body } = await renderLanding({ flags: [giveawayShown] });
  // E5-04 named rewrite (founder-authorised 2026-12-27): #join sits inside
  // How joining works.
  const anchors = ['how-joining', 'join', 'giveaway', 'faq', 'join-close'];
  const positions = anchors.map((id) => body.indexOf(`id="${id}"`));
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual(
    positions,
    [...positions].sort((a, b) => a - b),
  );
  for (const anchor of ['#join', '#faq']) {
    assert.ok(body.includes(`href="${anchor}"`), anchor);
  }
  // E11.9-11 named rewrite (founder-authorised 2026-12-01): the "Get to know"
  // trust row is retired.
  assert.ok(!rendersCopy(body, `Get to know ${LegacyName}`));
  assert.doesNotMatch(body, /trust-links-title|landing-trust-/u);
  // The closing form is the last section, above the footer.
  const footer = body.indexOf('<footer class="site-footer"');
  assert.ok(footer > positions.at(-1));
  assert.ok(!body.slice(footer).includes('id="join-close"'));
});

test('the four read-only flags remove only their own landing surfaces', async () => {
  const giveawayOn = { key: 'giveaway.open', enabled: true };
  // The leaderboard's code default is off (E4-12); the variants that show its
  // link seed it on.
  const leaderboardOn = { key: 'leaderboard.public', enabled: true };
  const allOn = await renderLanding({ flags: [giveawayOn, leaderboardOn] });
  // E4-09 item 28: the giveaway card is deleted; E5-07 builds the Giveaway 1
  // section.
  assert.doesNotMatch(allOn.body, /data-giveaway-card/u);
  assert.match(allOn.body, /data-leaderboard-column/u);

  const referralOff = await renderLanding({
    flags: [
      giveawayOn,
      leaderboardOn,
      { key: 'referral.enabled', enabled: false },
    ],
  });
  assert.doesNotMatch(referralOff.body, /data-reward-row="referral"/u);
  assert.doesNotMatch(referralOff.body, /data-giveaway-card/u);
  assert.match(referralOff.body, /data-leaderboard-column/u);

  const giveawayOff = await renderLanding();
  assert.doesNotMatch(giveawayOff.body, /data-reward-row="giveaway"/u);

  const leaderboardOff = await renderLanding({
    flags: [giveawayOn, { key: 'leaderboard.public', enabled: false }],
  });
  assert.doesNotMatch(leaderboardOff.body, /data-leaderboard-column/u);
  assert.doesNotMatch(leaderboardOff.body, /data-giveaway-card/u);
});

// E4-09 item 28: the card's prize line, tiles, draw date and the
// changed-rules fixture it followed leave with the card.
test('with giveaway.open on, the landing renders no giveaway card', async () => {
  const flags = [{ key: 'giveaway.open', enabled: true }];
  const [baseline, rulesPage] = await renderLanding({
    flags,
    paths: ['/', '/giveaway/rules'],
  });
  assert.doesNotMatch(baseline.body, /data-giveaway-card/u);
  assert.doesNotMatch(
    baseline.body.replace(/<(script|style)\b[\s\S]*?<\/\1>/gu, ''),
    />[^<]*\bwave[ -]?1\b/iu,
  );
  assert.doesNotMatch(baseline.body, /move up an access wave|15% off/u);

  const article =
    /<article\b[^>]*data-rules-version="[^"]+"[^>]*data-rules-sha256="[a-f0-9]{64}"[^>]*>([\s\S]*?)<\/article>/u.exec(
      rulesPage.body,
    )?.[1];
  assert.ok(article, 'the current rules article is rendered');
});

test('with signup.enabled off, an honest paused message replaces the form', async () => {
  const { body, setCookie } = await renderLanding({
    flags: [signupOff],
    signedIn: true,
  });

  // The form is gone — not present-but-broken — so nothing can fail on submit.
  assert.ok(!/<form action="\/api\/signup"/u.test(body));
  assert.ok(!body.includes('name="email"'));
  assert.ok(
    !body.includes('data-dock'),
    'flag-off renders no sticky signup bar',
  );

  // The paused copy comes from the copy layer and names no machinery.
  assert.ok(rendersCopy(body, landingCopy.paused.heading));
  assert.ok(rendersCopy(body, landingCopy.paused.body));

  assert.equal(setCookie, null);
});

test('free-entry disclosure appears beside the signup action when the giveaway is open', async () => {
  const open = await renderLanding({
    flags: [signupOn, { enabled: true, key: 'giveaway.open' }],
    signedIn: true,
  });
  const disclosure = open.body.indexOf(signupFormCopy.freeEntryDisclosure);
  const button = open.body.lastIndexOf(joinCopy.submit, disclosure);
  const rulesLink = open.body.indexOf('href="/giveaway/rules"', disclosure);
  assert.ok(button >= 0);
  assert.ok(disclosure > button);
  assert.ok(rulesLink > disclosure);
  assert.ok(rulesLink - button < 600);
  // Beside the hero form, the mobile bar and the closing form.
  assert.equal(
    open.body.split(signupFormCopy.freeEntryDisclosure).length - 1,
    3,
  );
  assert.ok(rendersCopy(open.body, signupFormCopy.giveawayRulesLink));
  assert.equal(open.setCookie, null);

  const closed = await renderLanding({ flags: [signupOn], signedIn: true });
  assert.ok(!closed.body.includes(signupFormCopy.freeEntryDisclosure));
});

test('there is no separate AMOE POST route', async () => {
  const routes = await readdir(new URL('../src/pages/api/', import.meta.url));
  assert.ok(!routes.some((route) => /^amoe\./u.test(route)));
  await assert.rejects(
    readdir(new URL('../src/pages/api/amoe/', import.meta.url)),
    { code: 'ENOENT' },
  );
});

test('the landing page ships only the JoinBlock and Comparison islands', async () => {
  // The built landing page carries the JoinBlock, the first-party
  // page-view emitter (E10-01) and Cloudflare's Turnstile loader. The script
  // inventory also includes the structured data block.
  // E5-18 named rewrite (D-265): the Comparison island renders only while
  // payout.figures is on.
  const { body } = await renderLanding({
    flags: [signupOn, { key: 'payout.figures', enabled: true }],
    signedIn: true,
  });

  const scripts = [
    ...body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gu),
  ].map(([, attributes, content]) => ({ attributes, content }));
  const theme = scripts.filter((script) =>
    script.content.includes(`${legacyName}-theme`),
  );
  const signupIsland = scripts.filter((script) =>
    /JoinBlock\.astro[^"']*\.js/u.test(script.attributes),
  );
  const comparisonIsland = scripts.filter((script) =>
    /Comparison\.astro[^"']*\.js/u.test(script.attributes),
  );
  const turnstileLoader = scripts.filter((script) =>
    script.attributes.includes('challenges.cloudflare.com/turnstile'),
  );
  const nativeWidgets = scripts.filter(
    (script) =>
      /\bconst nativeWidgets = (?:true|false);/u.test(script.content) &&
      script.content.includes('window.turnstile.render('),
  );
  const pageView = scripts.filter((script) =>
    script.attributes.includes('src="/page-view.js"'),
  );
  const structuredData = scripts.filter((script) =>
    script.attributes.includes('type="application/ld+json"'),
  );

  assert.equal(theme.length, 0, 'no theme script ships');
  assert.equal(signupIsland.length, 1, 'exactly one JoinBlock island ships');
  assert.equal(
    comparisonIsland.length,
    1,
    'exactly one Comparison island ships',
  );
  assert.equal(turnstileLoader.length, 1, 'the Turnstile loader ships once');
  assert.deepEqual(
    nativeWidgets.map(
      (script) =>
        /\bconst nativeWidgets = (true|false);/u.exec(script.content)?.[1],
    ),
    ['true'],
    'one native widget initializer ships for the hero’s protected form',
  );
  assert.equal(
    pageView.length,
    1,
    'the first-party page-view emitter ships once',
  );
  assert.equal(
    structuredData.length,
    2,
    'the inert Organisation and FAQPage JSON-LD blocks ship',
  );
  assert.deepEqual(
    structuredData.map((script) => JSON.parse(script.content)['@type']),
    ['Organization', 'FAQPage'],
  );
  assert.equal(
    scripts.length,
    theme.length +
      signupIsland.length +
      comparisonIsland.length +
      turnstileLoader.length +
      nativeWidgets.length +
      pageView.length +
      structuredData.length,
    'no other script ships',
  );

  // No hydrated framework island is introduced, and no client directive leaks.
  assert.ok(!/client:(?:load|idle|visible|media|only)/u.test(body));
});

test('the landing cache header follows flag state and a ref, from the rendered page', async () => {
  // Default flag state, no ref: the page is edge-cacheable by flag generation.
  const [cacheable, referred] = await renderLanding({
    paths: ['/', '/?ref=signed-ref'],
  });
  assert.equal(cacheable.cacheControl, 'public, max-age=0, s-maxage=10');
  assert.equal(cacheable.vary, 'X-Velskins-Flag-Generation');
  assert.match(cacheable.flagGeneration ?? '', /^[a-f0-9]{16}$/u);

  // A signed referral is per-request and must never be served from cache.
  assert.equal(referred.cacheControl, 'private, no-store');

  // A non-default flag state must bypass the cache too — otherwise a stale edge
  // copy outlives a flag flip. `giveaway.open` defaults off, so turning it on is
  // a non-default state: this proves the
  // bypass is driven by the flag generation itself, and it fails if the page
  // stops consulting `hasNonDefaultFlagState`.
  const flagged = await renderLanding({
    flags: [{ enabled: true, key: 'giveaway.open' }],
  });
  assert.equal(flagged.cacheControl, 'private, no-store');
  const signedIn = await renderLanding({
    flags: [signupOn, { enabled: true, key: 'giveaway.open' }],
    signedIn: true,
  });
  assert.match(signedIn.body, /<form action="\/api\/signup" method="post">/u);
});

test('referral.enabled off omits the signed attribution field without pausing signup', async () => {
  const inputs = {
    flags: [signupOn, { enabled: false, key: 'referral.enabled' }],
    paths: ['/?ref=ABCDEF123456&utm_source=newsletter'],
  };
  const { body } = await renderLanding({ ...inputs, signedIn: true });
  const signedOut = await renderLanding(inputs);
  assert.equal(
    body.split('<form action="/api/signup" method="post">').length - 1,
    2,
    'the hero form and the closing form',
  );
  assert.doesNotMatch(body, /name="referral_capture"/u);
  assert.doesNotMatch(signedOut.body, /name="referral_capture"/u);
});

test('a landing ?ref= request renders a valid server-signed form field', async () => {
  // Referral's code default is off (E4-05); the landing signs only while on.
  const { body } = await renderLanding({
    flags: [{ key: 'referral.enabled', enabled: true }],
    paths: ['/?ref=ABCDEFGHJKMN&utm_source=newsletter'],
  });
  const signed =
    /name="referral_capture"\s+type="hidden"\s+value="([^"]+)"/u.exec(
      body,
    )?.[1];
  assert.ok(signed, 'the signed referral field is present');
  assert.deepEqual(
    createReferralCaptureService(
      'landing-rendered-page-referral-secret',
    ).verifyRef(signed),
    { ref: 'ABCDEFGHJKMN', utm: { source: 'newsletter' } },
  );
});

// E11.6-11a, flake (d). On 2026-11-02 every test in
// test/landing-hero-rendered.test.mjs failed at once with "listen EADDRINUSE:
// address already in use 127.0.0.1:62001": the render helper started its
// server on a fixed port, counting up from 62001 in each test process, with no
// check that the port was free. Another listener there (an orphaned server
// from a stopped run, a container port Docker published, or the same helper
// in a concurrent run) failed the whole file. The helper now takes a reserved
// port and retries a lost bind race (test/helpers/listen-port.mjs).
test('the landing render server starts while another process holds the fixed ports it once used', async () => {
  // The old counter lived for the whole test process, so by the time this test
  // ran it had already moved past 62001 by one port per earlier render. Hold
  // every port it could reach in this file (it renders about twenty times, far
  // below a hundred), so the test fails against the old helper whatever order
  // the file's tests run in. Each holder closes every connection, as a server
  // for some other purpose would answer the helper's requests.
  const holders = [];
  try {
    for (let port = 62_001; port <= 62_100; port += 1) {
      const holder = createServer((socket) => socket.destroy());
      holders.push(holder);
      holder.listen(port, '127.0.0.1');
      const [error] = await Promise.race([
        once(holder, 'listening').then(() => [undefined]),
        once(holder, 'error'),
      ]);
      // Held by someone else already serves the test just as well.
      if (error !== undefined && error.code !== 'EADDRINUSE') throw error;
    }
    const { body } = await renderLanding({ flags: [signupOn] });
    assert.match(body, /<main\b/u);
  } finally {
    for (const holder of holders) {
      if (holder.listening) {
        holder.close();
        await once(holder, 'close');
      }
    }
  }
});
