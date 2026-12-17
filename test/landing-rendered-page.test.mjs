import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  cp,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import test, { before } from 'node:test';

import { landingCopy } from '../src/copy/landing.ts';
import { signupFormCopy } from '../src/copy/signup.ts';
import { createReferralCaptureService } from '../src/server/referral/capture.ts';
import {
  landingFaq,
  landingHeroNote,
  landingLaunchLine,
} from '../src/server/referral/ladder-presentation.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { giveawayCard, renderLanding } from './helpers/landing-render.mjs';

const executeFile = promisify(execFile);
const projectRoot = new URL('../', import.meta.url).pathname;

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

before(async () => {
  await ensureAppBuild();
});

test('with signup.enabled on, the landing page renders the signup form and every section', async () => {
  const { body, setCookie } = await renderLanding({ flags: [signupOn] });

  // The form posts to the signup route with no extra attributes, so the E1-11
  // slice's contract holds and E3-05 can later hydrate exactly this element.
  assert.equal(
    body.split('<form action="/api/signup" method="post">').length - 1,
    2,
    'the hero form and the closing form',
  );
  assert.match(body, /name="email"/u);

  // Every visible string comes from the copy layer, not from inline prose.
  const hero = JSON.parse(
    await readFile(
      new URL('../src/content/landing-hero.json', import.meta.url),
      'utf8',
    ),
  );
  assert.ok(rendersCopy(body, landingCopy.hero.heading(hero.discount)));
  // The guarantee's name is a link in a sentence, so sentences that may name
  // it are compared without their links.
  const withoutLinks = body.replaceAll(/<\/?a\b[^>]*>/gu, '');
  assert.ok(
    rendersCopy(
      withoutLinks,
      landingCopy.hero.lead(landingCopy.hero.leadProviders, hero.more_products),
    ),
  );
  // The note stands above both forms, and the launch date beside the second.
  assert.equal(body.split(landingHeroNote(true)).length - 1, 2);
  assert.ok(rendersCopy(body, landingLaunchLine()));
  assert.ok(rendersCopy(body, landingCopy.form.submit));
  assert.ok(rendersCopy(body, landingCopy.catalogue.heading));
  assert.ok(rendersCopy(body, landingCopy.how.heading));
  assert.ok(rendersCopy(body, landingCopy.rewards.heading));
  assert.ok(rendersCopy(body, landingCopy.trust.heading));
  assert.ok(rendersCopy(body, landingCopy.trust.intro));
  for (const promise of landingCopy.trust.promises) {
    assert.ok(rendersCopy(body, promise.title));
    assert.ok(rendersCopy(body, promise.line));
  }
  // E11.9-11 named rewrite (founder-authorised 2026-12-01): the questions
  // for the flag states rendered (referral.enabled on and giveaway.open off,
  // their registered defaults).
  for (const item of landingFaq({
    referralEnabled: true,
    giveawayOpen: false,
    rules: null,
    boxPolicy: null,
  })) {
    assert.ok(rendersCopy(body, item.question));
    assert.ok(rendersCopy(withoutLinks, item.answer));
  }

  // The paused message is absent while signups are open.
  assert.ok(!rendersCopy(body, landingCopy.paused.heading));

  // A rendered page sets no cookie.
  assert.equal(setCookie, null);
});

test('sections and header targets follow the landing brief in DOM order', async () => {
  const { body } = await renderLanding();
  const anchors = [
    'join',
    'products',
    'seller',
    'guarantee',
    'how',
    'rewards',
    'faq',
    'join-close',
  ];
  const positions = anchors.map((id) => body.indexOf(`id="${id}"`));
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual(
    positions,
    [...positions].sort((a, b) => a - b),
  );
  assert.match(
    body.slice(positions[2], positions[3]),
    /^id="seller"[^>]*>(?:(?!<section\b)[\s\S])*?<\/section>\s*<section\b[^>]*$/u,
  );
  for (const anchor of [
    '#join',
    '#products',
    '#how',
    '#rewards',
    '#guarantee',
    '#faq',
  ]) {
    assert.ok(body.includes(`href="${anchor}"`), anchor);
  }
  // E11.9-11 named rewrite (founder-authorised 2026-12-01): the "Get to know
  // Valstara" trust row is retired; its destinations live in #faq.
  assert.ok(!rendersCopy(body, 'Get to know Valstara'));
  assert.doesNotMatch(body, /trust-links-title|landing-trust-/u);
  // The closing form is the last section, above the footer.
  const footer = body.indexOf('<footer class="site-footer"');
  assert.ok(footer > positions.at(-1));
  assert.ok(!body.slice(footer).includes('id="join-close"'));
});

function rewardRow(body, kind) {
  const row = new RegExp(
    `<article\\b[^>]*data-reward-row="${kind}"[^>]*>([\\s\\S]*?)</article>`,
    'u',
  ).exec(body)?.[1];
  assert.ok(row, `rendered ${kind} row`);
  return row;
}

test('the four read-only flags remove only their own landing surfaces', async () => {
  const giveawayOn = { key: 'giveaway.open', enabled: true };
  const allOn = await renderLanding({ flags: [giveawayOn] });
  assert.match(rewardRow(allOn.body, 'access'), /data-access-way="referrals"/u);
  assert.match(rewardRow(allOn.body, 'referral'), /Coupon, up to 30% off/u);
  assert.match(
    rewardRow(allOn.body, 'giveaway'),
    /5 bundles worth about €300 each/u,
  );
  assert.match(
    giveawayCard(allOn.body),
    /No purchase necessary · 18 and over/u,
  );
  assert.match(allOn.body, /href="\/leaderboard"/u);
  assert.match(
    allOn.body,
    /Everyone gets 40–\u206080% off retail prices\. Refer friends to get even more\./u,
  );

  const referralOff = await renderLanding({
    flags: [giveawayOn, { key: 'referral.enabled', enabled: false }],
  });
  assert.doesNotMatch(referralOff.body, /data-reward-row="referral"/u);
  assert.doesNotMatch(
    rewardRow(referralOff.body, 'access'),
    /data-access-way="referrals"|[Rr]efer/u,
  );
  assert.match(giveawayCard(referralOff.body), /1 entry when you verify\./u);
  assert.doesNotMatch(giveawayCard(referralOff.body), /each friend/u);
  assert.ok(rendersCopy(referralOff.body, 'Early access and a giveaway.'));
  assert.match(referralOff.body, /href="\/leaderboard"/u);

  const giveawayOff = await renderLanding();
  assert.doesNotMatch(giveawayOff.body, /data-reward-row="giveaway"/u);
  assert.ok(!giveawayOff.body.includes(landingCopy.rewards.freeEntry));
  assert.match(
    rewardRow(giveawayOff.body, 'referral'),
    /Coupon, up to 30% off/u,
  );

  const leaderboardOff = await renderLanding({
    flags: [giveawayOn, { key: 'leaderboard.public', enabled: false }],
  });
  assert.doesNotMatch(leaderboardOff.body, /href="\/leaderboard"/u);
  assert.match(
    rewardRow(leaderboardOff.body, 'referral'),
    /Coupon, up to 30% off/u,
  );
  assert.match(giveawayCard(leaderboardOff.body), /Read the giveaway rules/u);
});

test(
  'the rendered reward rows follow changed ladder and current-rules fixtures',
  { timeout: 150_000 },
  async () => {
    const flags = [{ key: 'giveaway.open', enabled: true }];
    const [baseline, rulesPage] = await renderLanding({
      flags,
      paths: ['/', '/giveaway/rules'],
    });
    assert.match(
      giveawayCard(baseline.body),
      /5 bundles worth about €300 each/u,
    );
    assert.match(
      rewardRow(baseline.body, 'access'),
      /Be one of the first 1,000 members[\s\S]*Refer 3 friends/u,
    );
    assert.match(rewardRow(baseline.body, 'referral'), /Up to 30% extra off/u);
    assert.doesNotMatch(
      baseline.body.replace(/<(script|style)\b[\s\S]*?<\/\1>/gu, ''),
      />[^<]*\bwave[ -]?1\b/iu,
    );
    assert.equal(
      [...giveawayCard(baseline.body).matchAll(/data-prize-tile/gu)].length,
      5,
    );
    assert.match(giveawayCard(baseline.body), /Draw on 1 September 2027/u);
    assert.ok(
      baseline.body.includes('Early access opens on 12 September 2027.'),
    );
    assert.doesNotMatch(baseline.body, /move up an access wave|15% off/u);

    const article =
      /<article\b[^>]*data-rules-version="[^"]+"[^>]*data-rules-sha256="[a-f0-9]{64}"[^>]*>([\s\S]*?)<\/article>/u.exec(
        rulesPage.body,
      )?.[1];
    assert.ok(article, 'the current rules article is rendered');
    const revisedArticle = article
      .replace('5 prizes', '4 prizes')
      .replace('€300', '€350')
      .replace('€1,500', '€1,400');
    assert.notEqual(revisedArticle, article);
    const revisedHash = createHash('sha256')
      .update(revisedArticle, 'utf8')
      .digest('hex');
    const root = await mkdtemp(join(tmpdir(), 'valstara-landing-'));
    try {
      // E11.6-10: the price pages bundle the price data and the price-index
      // package's site-importable parts, so the build reads them too.
      for (const path of [
        'src',
        'public',
        'config',
        'data/price-index',
        'packages/price-index/src/publish',
        'packages/price-index/src/schema',
      ]) {
        await cp(join(projectRoot, path), join(root, path), {
          recursive: true,
        });
      }
      for (const path of [
        'astro.config.mjs',
        'package.json',
        'tsconfig.json',
      ]) {
        await cp(join(projectRoot, path), join(root, path));
      }
      await symlink(
        join(projectRoot, 'node_modules'),
        join(root, 'node_modules'),
      );
      const rulesPath = join(
        root,
        'src/content/giveaway-rules/VAL-GW-LAUNCH-20261126-r1.md',
      );
      const rules = await readFile(rulesPath, 'utf8');
      const revisedRules = rules
        .replace('prizeCount: 5', 'prizeCount: 4')
        .replace(
          'prizeApproxRetailValueEur: 300',
          'prizeApproxRetailValueEur: 350',
        )
        .replace('5 prizes', '4 prizes')
        .replace('€300', '€350')
        .replace('€1,500', '€1,400')
        .replace(/sha256: '[a-f0-9]{64}'/u, `sha256: '${revisedHash}'`);
      assert.notEqual(revisedRules, rules);
      await writeFile(rulesPath, revisedRules);
      const configPath = join(root, 'src/server/referral/config.ts');
      // E11.7-04: the ladder's first unlock, its step, the wave-1 threshold
      // are configuration.
      const config = await readFile(configPath, 'utf8');
      let changedConfig = config;
      for (const [from, to] of [
        [
          'unlocks: Object.freeze([3, 21, 39])',
          'unlocks: Object.freeze([4, 21, 39])',
        ],
        ['maximumPercent: 30,', 'maximumPercent: 25,'],
        ['waveOneReferralThreshold = 3;', 'waveOneReferralThreshold = 7;'],
        [
          'maximumVerificationOrder: 1_000,',
          'maximumVerificationOrder: 1_250,',
        ],
      ]) {
        assert.equal(
          changedConfig.split(from).length,
          2,
          `exactly one "${from}"`,
        );
        changedConfig = changedConfig.replace(from, to);
      }
      await writeFile(configPath, changedConfig);
      await executeFile(
        join(projectRoot, 'node_modules/.bin/astro'),
        ['build'],
        {
          cwd: root,
          env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
          timeout: 120_000,
        },
      );
      const changed = await renderLanding({ flags, root });
      assert.match(
        giveawayCard(changed.body),
        /4 bundles worth about €350 each/u,
      );
      assert.doesNotMatch(
        giveawayCard(changed.body),
        /5 bundles worth about €300 each/u,
      );
      assert.equal(
        [...giveawayCard(changed.body).matchAll(/data-prize-tile/gu)].length,
        4,
      );
      assert.match(
        giveawayCard(changed.body),
        /No purchase necessary · 18 and over/u,
      );
      assert.match(
        rewardRow(changed.body, 'access'),
        /Be one of the first 1,250 members[\s\S]*Refer 7 friends/u,
      );
      assert.match(
        rewardRow(changed.body, 'referral'),
        /Up to 25% extra off[\s\S]*Coupon, up to 25% off/u,
      );
      // The coupon question carries the ladder's own figures.
      assert.match(changed.body, /4 confirmed referrals earn Coupon 1/u);
      assert.ok(
        changed.body.includes('Early access opens on 12 September 2027.'),
      );
      assert.doesNotMatch(
        rewardRow(changed.body, 'referral'),
        /Up to 30%|move up an access wave|15% off/u,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

test('with signup.enabled off, an honest paused message replaces the form', async () => {
  const { body, setCookie } = await renderLanding({ flags: [signupOff] });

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
  });
  const disclosure = open.body.indexOf(signupFormCopy.freeEntryDisclosure);
  const button = open.body.lastIndexOf(landingCopy.form.submit, disclosure);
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

  const closed = await renderLanding({ flags: [signupOn] });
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

test('the landing page ships only the theme toggle and signup form islands', async () => {
  // Measured from the built-and-served output. The landing page carries two
  // islands — the theme toggle (its inline bootstrap plus its island script) and
  // the signup form (E3-05) — plus the first-party page-view emitter (E10-01)
  // and Cloudflare's Turnstile loader. Every script must fit an approved
  // source; a third island or a stray script fails.
  const { body } = await renderLanding({ flags: [signupOn] });

  const scripts = [
    ...body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gu),
  ].map(([, attributes, content]) => ({ attributes, content }));
  const theme = scripts.filter((script) =>
    script.content.includes('valstara-theme'),
  );
  const signupIsland = scripts.filter((script) =>
    /SignupForm\.astro[^"']*\.js/u.test(script.attributes),
  );
  const turnstileLoader = scripts.filter((script) =>
    script.attributes.includes('challenges.cloudflare.com/turnstile'),
  );
  const pageView = scripts.filter((script) =>
    script.attributes.includes('src="/page-view.js"'),
  );
  const structuredData = scripts.filter((script) =>
    script.attributes.includes('type="application/ld+json"'),
  );

  assert.equal(theme.length, 2, 'the two theme-toggle scripts ship');
  assert.equal(signupIsland.length, 1, 'exactly one signup form island ships');
  assert.equal(turnstileLoader.length, 1, 'the Turnstile loader ships once');
  assert.equal(
    pageView.length,
    1,
    'the first-party page-view emitter ships once',
  );
  assert.equal(
    structuredData.length,
    1,
    'one inert Organisation JSON-LD block ships',
  );
  assert.equal(JSON.parse(structuredData[0].content)['@type'], 'Organization');
  assert.equal(
    scripts.length,
    theme.length +
      signupIsland.length +
      turnstileLoader.length +
      pageView.length +
      structuredData.length,
    'no other script ships (no third island)',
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
  assert.match(flagged.body, /<form action="\/api\/signup" method="post">/u);
});

test('referral.enabled off omits the signed attribution field without pausing signup', async () => {
  const { body } = await renderLanding({
    flags: [signupOn, { enabled: false, key: 'referral.enabled' }],
    paths: ['/?ref=ABCDEF123456&utm_source=newsletter'],
  });
  assert.equal(
    body.split('<form action="/api/signup" method="post">').length - 1,
    2,
    'the hero form and the closing form',
  );
  assert.doesNotMatch(body, /name="referral_capture"/u);
});

test('a landing ?ref= request renders a valid server-signed form field', async () => {
  const { body } = await renderLanding({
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
