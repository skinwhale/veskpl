import assert from 'node:assert/strict';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { before } from 'node:test';
import { fileURLToPath } from 'node:url';

import { giveaway1Copy } from '../src/copy/giveaway.ts';
import { joinCopy } from '../src/copy/join.ts';
import { landingCopy } from '../src/copy/landing.ts';
import { leaderboardCopy } from '../src/copy/leaderboard.ts';
import { durationTokenMs } from '../src/islands/copy-link.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import { scanForbiddenCopy } from '../scripts/ci/security-gates.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { renderLanding } from './helpers/landing-render.mjs';

// The landing page's E5 sections, one block per section ticket, each read from
// the page the server renders against a real database (shared by E5-03 to
// E5-13, plan E5-03 Tests line).

const root = fileURLToPath(new URL('../', import.meta.url));
const policy = JSON.parse(
  await readFile(join(root, 'scripts/forbidden-copy.json'), 'utf8'),
);
const rules = await readFile(join(root, 'docs/brand/copy-rules.md'), 'utf8');

async function assertSourceCopyScanned(path) {
  const { term, replacement } = policy.entries[0];
  assert.deepEqual(scanForbiddenCopy([{ path, content: term }], policy), [
    {
      scan: 'forbidden-copy',
      path,
      message: `forbidden copy "${term}"; use "${replacement}"`,
    },
  ]);
  const content = await readFile(join(root, path), 'utf8');
  assert.deepEqual(scanForbiddenCopy([{ path, content }], policy), []);
}

const decode = (value) =>
  value
    .replace(/<[^>]+>/gu, '')
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replace(/\s+/gu, ' ')
    .trim();

// node:test starts every top-level before() hook at once, and concurrent
// migrations collide on the shared roles ("tuple concurrently updated"), so
// every render in this file waits for the app build and the render before it.
let renders;
const renderInTurn = (options) => {
  const rendered = (renders ?? ensureAppBuild()).then(() =>
    renderLanding(options),
  );
  renders = rendered.catch(() => {});
  return rendered;
};

let page;
// E5-18: the shared page renders with the payout figures on; the registered
// default (off) is rendered for its own cases.
const payoutOn = { key: 'payout.figures', enabled: true };
let payoutOffPage;

before(async () => {
  page = (await renderInTurn({ flags: [payoutOn] })).body;
  payoutOffPage = (await renderInTurn()).body;
});

// --- E5-18 The payout figures switch (P-009) -------------------------------

const sectionIds = (body) =>
  [...body.matchAll(/<section\b[^>]*\bid="([^"]+)"/gu)].map(([, id]) => id);

test('E5-18: payout.figures on, the comparison section renders after the traders section and the Fees links point at it', () => {
  assert.match(page, /<section\b[^>]*\bid="comparison"/u);
  assert.match(page, /\bkeep-card\b/u);
  const ids = sectionIds(page);
  assert.ok(ids.indexOf('comparison') > ids.indexOf('traders'));
  assert.ok((page.match(/href="#comparison"/gu) ?? []).length >= 3);
});

test('E5-18: payout.figures off (the default), no comparison section, no #comparison link and no What you keep card', () => {
  assert.doesNotMatch(payoutOffPage, /\bid="comparison"/u);
  assert.doesNotMatch(payoutOffPage, /href="\/?#comparison"/u);
  assert.doesNotMatch(payoutOffPage, /\bkeep-card\b|data-keep-row/u);
  assert.ok(!decode(payoutOffPage).includes(landingCopy.comparison.landed));
  assert.ok(!decode(payoutOffPage).includes(landingCopy.keepCard.landed));
  // Every other section stays, in the same order.
  assert.deepEqual(
    sectionIds(payoutOffPage),
    sectionIds(page).filter((id) => id !== 'comparison'),
  );
});

// --- E5-03 Trust strip (design spec §4.3, PL-OQ-12 a) ---------------------

function trustStrip(body) {
  const strips = [
    ...body.matchAll(/<div\b[^>]*\bdata-trust-strip\b[^>]*>([\s\S]*?<\/ul>)/gu),
  ];
  assert.equal(strips.length, 1, 'the page renders one trust strip');
  return strips[0];
}

test('E5-03: the trust strip renders the three answered statements, in order, each with a hidden line icon', () => {
  const [, inner] = trustStrip(page);
  const items = [...inner.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/gu)];
  assert.deepEqual(
    items.map(([, attributes, content]) => [
      /data-trust="([^"]+)"/u.exec(attributes)?.[1],
      decode(content),
    ]),
    [
      ['api-key', 'We will never ask for your Steam API key.'],
      ['verify-url', 'Verify the exact URL: velskins.com'],
      [
        'no-gambling',
        'No gambling, ever. No gambling sponsors, partners or features.',
      ],
    ],
  );
  for (const [, , content] of items) {
    assert.match(content, /<svg\b[^>]*aria-hidden="true"/u);
  }
});

test('E5-03: the trust copy is the copy rules\u2019 required trust-strip phrase and PL-OQ-12 a\u2019s wording', () => {
  const row = rules
    .split('\n')
    .find((line) => line.startsWith('|') && line.includes('trust strip'));
  assert.ok(row, 'copy rules §3 names a trust-strip phrase');
  assert.ok(row.includes(`"${landingCopy.trust.apiKey}"`));
  assert.equal(landingCopy.trust.noGambling, 'No gambling, ever.');
  assert.equal(
    landingCopy.trust.noGamblingMore,
    'No gambling sponsors, partners or features.',
  );
});

// E5-04 named rewrite (founder-authorised 2026-12-27): the join block moved
// into How joining works.
test('E5-03: the trust strip stands after the hero, before How joining works and its join block', () => {
  const strip = trustStrip(page).index;
  const hero = page.search(/<h1\b/u);
  const how = page.search(/<section\b[^>]*\bid="how-joining"/u);
  const join = page.search(/\bid="join"/u);
  assert.ok(hero >= 0 && join >= 0 && how >= 0);
  assert.ok(hero < strip && strip < how && how < join);
});

test('E5-03: the forbidden-word scan passes on the built trust strip', () => {
  const [html] = trustStrip(page);
  const asBuilt = { path: 'dist/client/index.html', content: html };
  assert.deepEqual(
    scanForbiddenCopy([asBuilt], policy, { builtHtml: true }),
    [],
  );
  // The scan reads this markup: a forbidden term in it is reported.
  const term = policy.entries[0].term;
  assert.equal(
    scanForbiddenCopy(
      [{ ...asBuilt, content: html.replace('</p>', ` ${term}</p>`) }],
      policy,
      { builtHtml: true },
    ).length,
    1,
  );
});

// --- E5-05 Built for traders who sell (design spec §4.5, PL-OQ-12 b) ------

const tradersSource = await readFile(
  join(root, 'src/components/landing/traders.astro'),
  'utf8',
);

function tradersSection(body) {
  const sections = [
    ...body.matchAll(
      /<section\b[^>]*\bid="traders"[^>]*>([\s\S]*?)<\/section>/gu,
    ),
  ];
  assert.equal(sections.length, 1, 'the page renders one traders section');
  return sections[0];
}

function tradersCards(inner) {
  return [
    ...inner.matchAll(
      /<li\b[^>]*data-trader-card="([^"]+)"[^>]*>([\s\S]*?)<\/li>/gu,
    ),
  ].map(([, key, content]) => ({ key, content }));
}

test('E5-05: the traders section renders its heading and the six cards in the design spec order', () => {
  const [, inner] = tradersSection(page);
  assert.equal(
    decode(/<h2\b[^>]*>([\s\S]*?)<\/h2>/u.exec(inner)[1]),
    'Built for traders who sell',
  );
  const { cards } = landingCopy.traders;
  assert.deepEqual(
    tradersCards(inner).map(({ key, content }) => [
      key,
      decode(/<h3\b[^>]*>([\s\S]*?)<\/h3>/u.exec(content)[1]),
    ]),
    [
      // The default `fees.*` settings (BP §5): 180, 0 and 50 basis points.
      ['fees', '1.8% to sell, 0% to buy'],
      ['inventory', cards.inventory.title],
      ['verified', cards.verified.title],
      ['payouts', cards.payouts.title],
      ['early', cards.early.title],
      ['no-api-key', cards.noApiKey.title],
    ],
  );
  const fees = tradersCards(inner)[0].content;
  assert.match(
    decode(fees),
    /Bank withdrawals at 0\.5%\. Fee figures are targets/u,
  );
});

test('E5-05: teal appears only on the verified chip; the fee chip is the neutral outlined Target chip', () => {
  const [, inner] = tradersSection(page);
  const chips = tradersCards(inner).flatMap(({ key, content }) =>
    [
      ...content.matchAll(
        /<span\b[^>]*class="([^"]*\bpill\b[^"]*)"[^>]*>([\s\S]*?)<\/span>/gu,
      ),
    ].map(([, classes, text]) => [
      key,
      classes
        .split(/\s+/u)
        .filter((c) => c.startsWith('pill--') || c.startsWith('traders__chip')),
      decode(text),
    ]),
  );
  assert.deepEqual(
    chips.map(([key, classes, text]) => [key, classes.sort(), text]),
    [
      [
        'fees',
        ['pill--neutral', 'traders__chip', 'traders__chip--outlined'],
        'Target',
      ],
      ['verified', ['pill--verified', 'traders__chip'], 'Verified'],
    ],
  );
  // Only the verified pill is teal (`pill.astro`), and nothing else in the
  // section names a teal token.
  assert.equal((inner.match(/pill--verified/gu) ?? []).length, 1);
  assert.doesNotMatch(
    tradersSource,
    /teal/u,
    'the section sets no teal of its own',
  );
});

test('E5-05: every card claim has a source comment beside its copy key', async () => {
  const copy = await readFile(join(root, 'src/copy/landing.ts'), 'utf8');
  const block = copy.slice(
    copy.indexOf('  traders: {'),
    copy.indexOf('  close: {'),
  );
  for (const key of Object.keys(landingCopy.traders.cards)) {
    const at = block.indexOf(`      ${key}: {`);
    assert.ok(at > 0, `traders.cards.${key} exists`);
    const before = block.slice(0, at).trimEnd().split('\n').at(-1);
    assert.match(
      before,
      /\/\/ Source: (BP|BG) §/u,
      `traders.cards.${key} names its source`,
    );
  }
});

test('E5-05: the section stands after How joining works and before the comparison', () => {
  const traders = tradersSection(page).index;
  const how = page.search(/<section\b[^>]*\bid="how/u);
  assert.ok(how >= 0 && how < traders);
  const comparison = page.search(/<section\b[^>]*\bid="comparison"/u);
  if (comparison >= 0) assert.ok(traders < comparison);
});

test('E5-05: the forbidden-word scan passes on the built traders section, and no "instant payout" claim ships', () => {
  const [html] = tradersSection(page);
  assert.deepEqual(
    scanForbiddenCopy(
      [{ path: 'dist/client/index.html', content: html }],
      policy,
      { builtHtml: true },
    ),
    [],
  );
  assert.doesNotMatch(decode(html), /instant payout/iu);
});

// --- E5-04 How joining works (design spec §4.4, PL-OQ-12 h) ---------------

const signupOn = { key: 'signup.enabled', enabled: true };
const flagPair = (giveaway, referral) => [
  { key: 'giveaway.open', enabled: giveaway },
  { key: 'referral.enabled', enabled: referral },
];
// One rendered page per join state, each against its own real database. The
// four pages also cover the four flag combinations of founder decision
// 2026-12-27 item 2 (the default page: both off).
const joinStates = {};

before(async () => {
  // One after another: concurrent migrations collide on the shared roles.
  const signedIn = await renderInTurn({
    flags: [signupOn, ...flagPair(true, true)],
    signedIn: true,
  });
  const sent = await renderInTurn({
    flags: flagPair(true, false),
    memberStatus: 'pending',
  });
  const verified = await renderInTurn({
    flags: flagPair(false, true),
    memberStatus: 'verified',
  });
  Object.assign(joinStates, {
    'signed-out': { body: page, giveaway: false, referral: false },
    'signed-in-no-email': {
      body: signedIn.body,
      giveaway: true,
      referral: true,
    },
    'email-sent': { body: sent.body, giveaway: true, referral: false },
    verified: { body: verified.body, giveaway: false, referral: true },
  });
});

// The section with its closing tag found by depth, as the join block inside
// it holds sections of its own.
function howJoining(body) {
  const opening = /<section\b[^>]*\bid="how-joining"[^>]*>/gu;
  const starts = [...body.matchAll(opening)];
  assert.equal(starts.length, 1, 'the page renders one How joining works');
  const start = starts[0].index;
  const innerStart = start + starts[0][0].length;
  const tags = /<(\/?)section\b/gu;
  tags.lastIndex = innerStart;
  let depth = 1;
  for (let tag = tags.exec(body); tag; tag = tags.exec(body)) {
    depth += tag[1] === '/' ? -1 : 1;
    if (depth === 0) {
      const end = body.indexOf('>', tag.index) + 1;
      return [body.slice(start, end), body.slice(innerStart, tag.index)];
    }
  }
  assert.fail('How joining works is not closed');
}

function stepsOf(inner) {
  const list =
    /<ol\b[^>]*class="[^"]*\bsteps\b[^"]*"[^>]*>([\s\S]*?)<\/ol>/u.exec(inner);
  assert.ok(list, 'the section renders its step list');
  return {
    markup: list[0],
    steps: [
      ...list[1].matchAll(
        /<li\b[^>]*data-step="([^"]+)"[^>]*>([\s\S]*?)<\/li>/gu,
      ),
    ].map(([, key, content]) => ({
      key,
      badge: decode(
        /<span\b[^>]*class="[^"]*\bsteps__badge\b[^"]*"[^>]*>([\s\S]*?)<\/span>/u.exec(
          content,
        )?.[1] ?? '',
      ),
      title: decode(/<h3\b[^>]*>([\s\S]*?)<\/h3>/u.exec(content)[1]),
      line: decode(/<p\b[^>]*>([\s\S]*?)<\/p>/u.exec(content)[1]),
    })),
  };
}

const { joining } = landingCopy;

function expectedSteps(giveaway, referral) {
  const claim =
    giveaway && referral
      ? joining.steps.claim.both
      : giveaway
        ? joining.steps.claim.giveaway
        : referral
          ? joining.steps.claim.referral
          : null;
  return [
    { key: 'steam', badge: '01', ...joining.steps.steam },
    { key: 'email', badge: '02', ...joining.steps.email },
    ...(claim ? [{ key: 'claim', badge: '03', ...claim }] : []),
  ];
}

test('E5-04: step 03 and the subline name only what is switched on, for all four flag combinations', () => {
  assert.deepEqual(
    Object.values(joinStates).map(({ giveaway, referral }) => [
      giveaway,
      referral,
    ]),
    [
      [false, false],
      [true, true],
      [true, false],
      [false, true],
    ],
    'the four pages cover the four combinations',
  );
  for (const [state, { body, giveaway, referral }] of Object.entries(
    joinStates,
  )) {
    const [, inner] = howJoining(body);
    assert.equal(
      decode(/<h2\b[^>]*>([\s\S]*?)<\/h2>/u.exec(inner)[1]),
      'How joining works',
      state,
    );
    assert.equal(
      decode(/<\/h2>\s*<p\b[^>]*>([\s\S]*?)<\/p>/u.exec(inner)[1]),
      giveaway
        ? 'Join the waitlist for launch updates and the community draw.'
        : 'Join the waitlist for launch updates.',
      state,
    );
    assert.deepEqual(
      stepsOf(inner).steps,
      expectedSteps(giveaway, referral),
      state,
    );
  }
  // The spec's own words (design spec §4.4), word for word.
  const titles = Object.fromEntries(
    Object.values(joinStates).map(({ body, giveaway, referral }) => [
      `${giveaway}/${referral}`,
      stepsOf(howJoining(body)[1]).steps.find((step) => step.key === 'claim'),
    ]),
  );
  assert.equal(titles['false/false'], undefined);
  assert.deepEqual(
    [titles['true/true'].title, titles['true/true'].line],
    [
      'Get your giveaway entry and referral link',
      'Claim your entry to Giveaway 1 and your referral link.',
    ],
  );
  assert.deepEqual(
    [titles['true/false'].title, titles['true/false'].line],
    ['Get your giveaway entry', 'Claim your entry to Giveaway 1.'],
  );
  assert.deepEqual(
    [titles['false/true'].title, titles['false/true'].line],
    ['Get your referral link', 'Claim your referral link.'],
  );
});

test('E5-04: with giveaway.open and referral.enabled off, the steps and subline promise no giveaway or referral', () => {
  const [, inner] = howJoining(joinStates['signed-out'].body);
  const beforeJoin = inner.slice(0, inner.search(/\bid="join"/u));
  assert.equal(stepsOf(inner).steps.length, 2);
  assert.doesNotMatch(decode(beforeJoin), /giveaway|referral|draw|entry/iu);
});

test('E5-04: the section holds the heading, the subline, the steps, then the #join block; the steps hold no form', () => {
  for (const [state, { body }] of Object.entries(joinStates)) {
    const [, inner] = howJoining(body);
    const heading = inner.search(/<h2\b/u);
    const subline = inner.search(/<\/h2>\s*<p\b/u);
    const steps = inner.search(/<ol\b[^>]*class="[^"]*\bsteps\b/u);
    const join = inner.search(/<div id="join"/u);
    const block = inner.search(/<velskins-join-block\b/u);
    assert.ok(
      heading >= 0 &&
        heading < subline &&
        subline < steps &&
        steps < join &&
        join < block,
      state,
    );
    assert.equal(body.split('id="join"').length - 1, 1, `${state}: one #join`);
    // Static cards: no control, no form and no state of their own.
    const { markup } = stepsOf(inner);
    assert.doesNotMatch(
      markup,
      /<(form|button|input|a)\b|data-join-state/u,
      state,
    );
  }
});

test('E5-04: the join block alone carries each state, rendered against the real database', () => {
  const blockOf = (body) => {
    const [, inner] = howJoining(body);
    const block =
      /<velskins-join-block\b[^>]*data-join-state="([^"]+)"[^>]*>([\s\S]*?)<\/velskins-join-block>/u.exec(
        inner.slice(inner.search(/<div id="join"/u)),
      );
    assert.ok(block, 'the join block is inside #join');
    return { state: block[1], content: block[2] };
  };
  for (const [state, { body }] of Object.entries(joinStates)) {
    assert.equal(blockOf(body).state, state);
  }
  // Signed out: the Steam sign-in form; signed in: the e-mail field.
  assert.match(blockOf(joinStates['signed-out'].body).content, /<form\b/u);
  assert.doesNotMatch(
    blockOf(joinStates['signed-out'].body).content,
    /type="email"/u,
  );
  assert.match(
    blockOf(joinStates['signed-in-no-email'].body).content,
    /<input\b[^>]*type="email"/u,
  );
  // Sent: the masked address once in the section, in the join block and not
  // in a step card, and the full address nowhere on the page.
  const sent = joinStates['email-sent'].body;
  assert.match(
    decode(blockOf(sent).content),
    new RegExp(`${joinCopy.sentAddress} j\\*\\*\\*@gmail\\.com\\.`, 'u'),
  );
  const [, sentSection] = howJoining(sent);
  assert.equal(
    sentSection.split('j***@gmail.com').length - 1,
    1,
    'one sent message in the section',
  );
  assert.ok(!stepsOf(sentSection).markup.includes('@'), 'no address in a step');
  assert.ok(!sent.includes('join@gmail.com'), 'no full e-mail address');
  // Verified: the verified line.
  assert.ok(
    decode(blockOf(joinStates.verified.body).content).includes(
      joinCopy.verified,
    ),
  );
});

test('E5-04: each step badge is an Ink-700 tile with a Bone number', async () => {
  const source = await readFile(
    join(root, 'src/components/landing/steps.astro'),
    'utf8',
  );
  const rule = /\.steps__badge \{([^}]*)\}/u.exec(source)?.[1] ?? '';
  assert.match(rule, /background-color: var\(--ink-700\);/u);
  assert.match(rule, /(^|\s)color: var\(--bone-50\);/u);
  assert.doesNotMatch(source, /crimson/u, 'no crimson badge (PL-OQ-12 h)');
  const [, inner] = howJoining(joinStates['signed-in-no-email'].body);
  assert.deepEqual(
    stepsOf(inner).steps.map((step) => step.badge),
    ['01', '02', '03'],
  );
  assert.equal(
    (
      inner.match(
        /class="[^"]*\bsteps__badge\b[^"]*"[^>]*aria-hidden="true"/gu,
      ) ?? []
    ).length,
    3,
  );
});

test('E5-04: no #how section or #how link is left on the page', () => {
  for (const [state, { body }] of Object.entries(joinStates)) {
    assert.doesNotMatch(body, /\bid="how"/u, state);
    assert.doesNotMatch(body, /href="[^"]*#how"/u, state);
    assert.match(
      body,
      /href="#how-joining"/u,
      `${state}: the nav links the section`,
    );
  }
});

test('E5-04: the forbidden-word scan passes on the built section', () => {
  for (const { body } of Object.values(joinStates)) {
    const [html] = howJoining(body);
    assert.deepEqual(
      scanForbiddenCopy(
        [{ path: 'dist/client/index.html', content: html }],
        policy,
        { builtHtml: true },
      ),
      [],
    );
  }
});

// --- E5-13 Closing call to action (design spec §4.13, D-230) --------------

// The closing panel, with its closing tag found by depth like How joining
// works, as the join block inside it holds sections of its own.
function closing(body) {
  const opening = /<section\b[^>]*\bid="join-close"[^>]*>/gu;
  const starts = [...body.matchAll(opening)];
  assert.equal(starts.length, 1, 'the page renders one closing panel');
  const start = starts[0].index;
  const tags = /<(\/?)section\b/gu;
  tags.lastIndex = start + starts[0][0].length;
  let depth = 1;
  for (let tag = tags.exec(body); tag; tag = tags.exec(body)) {
    depth += tag[1] === '/' ? -1 : 1;
    if (depth === 0) return body.slice(start, body.indexOf('>', tag.index) + 1);
  }
  assert.fail('the closing panel is not closed');
}

test('E5-13: no e-mail field before Steam sign-in; signed in, the closing panel asks for the e-mail', () => {
  const signedOut = closing(joinStates['signed-out'].body);
  assert.match(
    signedOut,
    /<form action="\/auth\/steam\/start" method="post">/u,
  );
  const button =
    /<button\b[^>]*\bid="signup-close-steam"[^>]*>([\s\S]*?)<\/button>/u.exec(
      signedOut,
    );
  assert.ok(button, 'the closing Steam button');
  assert.equal(decode(button[1]), landingCopy.close.steam);
  assert.doesNotMatch(signedOut, /type="email"/u, 'no e-mail input signed out');
  assert.doesNotMatch(signedOut, /\bname="email"/u);

  const signedIn = closing(joinStates['signed-in-no-email'].body);
  assert.match(signedIn, /<form action="\/api\/signup" method="post">/u);
  assert.match(signedIn, /<input\b[^>]*\bid="signup-close-email"[^>]*>/u);
  assert.match(signedIn, /type="email"/u);
  assert.doesNotMatch(signedIn, /id="signup-close-steam"/u);
});

// --- E5-10 Partner program (design spec §4.10, OQ-24) ---------------------

const partnersOn = { key: 'partners.enabled', enabled: true };
let partnerPages;

before(async () => {
  partnerPages = {
    on: (await renderInTurn({ flags: [partnersOn] })).body,
  };
});

function partnersSection(body) {
  const sections = [
    ...body.matchAll(
      /<section\b[^>]*\bid="partners"[^>]*>[\s\S]*?<\/section>/gu,
    ),
  ];
  assert.equal(sections.length, 1, 'the page renders one partner section');
  return sections[0][0];
}

function partnerCard(html, key) {
  const card = new RegExp(
    `<li\\b[^>]*\\bdata-partner-card="${key}"[^>]*>([\\s\\S]*?)<\\/li>`,
    'u',
  ).exec(html);
  assert.ok(card, `the ${key} card`);
  return card[1];
}

test('E5-10: partners.enabled on, the section shows the heading, subline and two cards with their apply links', () => {
  const html = partnersSection(partnerPages.on);
  assert.match(html, /aria-labelledby="partners-title"/u);
  assert.equal(
    decode(/<h2\b[^>]*>([\s\S]*?)<\/h2>/u.exec(html)[1]),
    'Partner program',
  );
  assert.ok(
    decode(html).includes('For creators, communities and bulk vendors.'),
  );
  const creator = partnerCard(html, 'creator');
  const vendor = partnerCard(html, 'vendor');
  assert.match(creator, /<a\b[^>]*href="\/partners\/apply\?kind=creator"/u);
  assert.ok(decode(creator).includes('Apply as partner'));
  assert.match(vendor, /<a\b[^>]*href="\/partners\/apply\?kind=vendor"/u);
  assert.ok(decode(vendor).includes('Apply for vendor access'));
});

test('E5-10: the creator card reads its commission from partners.commissionBps', async () => {
  const { getCampaignSettings } =
    await import('../src/server/settings/index.ts');
  const { commissionBps } = getCampaignSettings().partners;
  const share = `${commissionBps / 100}%`;
  const paragraphs = [
    ...partnerCard(partnersSection(partnerPages.on), 'creator').matchAll(
      /<p\b[^>]*>([\s\S]*?)<\/p>/gu,
    ),
  ].map(([, text]) => decode(text));
  assert.deepEqual(paragraphs, [
    `Earn ${share} of the seller fee generated by your referred users, for life. Non-gambling partners only.`,
  ]);
  // The copy carries no figure of its own: the share is an argument.
  assert.ok(landingCopy.partners.creator.body('X%').startsWith('Earn X% of'));
  const source = await readFile(
    join(root, 'src/components/landing/partners.astro'),
    'utf8',
  );
  assert.doesNotMatch(source, /\b20\s*%|\b2000\b/u);
  assert.match(source, /partners\.commissionBps|\.partners;/u);
});

test('E5-10: the vendor card names MastersPanel, SkinDeck and CS2Dock as compatible at launch, and claims no live integration', () => {
  const html = partnersSection(partnerPages.on);
  const vendor = decode(partnerCard(html, 'vendor'));
  assert.ok(
    vendor.includes(
      'Compatible at launch with MastersPanel, SkinDeck and CS2Dock.',
    ),
  );
  // Plain text names, no logos (OQ-24, BG §5.1).
  assert.doesNotMatch(partnerCard(html, 'vendor'), /<img\b|<svg\b/u);
  const text = decode(html);
  for (const claim of [
    /\b(?:is|are) (?:now )?(?:live|available|integrated|supported)\b/iu,
    /\btoday\b/iu,
    /\bworks with\b/iu,
    /\balready\b/iu,
    /\binstant\b/iu,
    /\d+\s*–\s*\d+\s*%|\b(?:80|90)\s*%/u,
    /1\.5\s*%/u,
  ]) {
    assert.doesNotMatch(text, claim);
  }
});

test('E5-10: the section sits between the giveaway section and the FAQ, and passes the forbidden-word scan', () => {
  const body = partnerPages.on;
  const partners = body.search(/<section\b[^>]*\bid="partners"/u);
  const faq = body.search(/<section\b[^>]*\bid="faq"/u);
  assert.ok(partners >= 0 && faq >= 0 && partners < faq);
  const giveaway = body.search(/<section\b[^>]*\bid="giveaway"/u);
  if (giveaway >= 0) assert.ok(giveaway < partners);
  assert.deepEqual(
    scanForbiddenCopy(
      [{ path: 'dist/client/index.html', content: partnersSection(body) }],
      policy,
      { builtHtml: true },
    ),
    [],
  );
});

test('E5-10: partners.enabled off (the default), the page renders no partner section and no apply link', () => {
  assert.doesNotMatch(page, /\bid="partners"/u);
  assert.doesNotMatch(page, /data-partner-card/u);
  assert.doesNotMatch(page, /\/partners\/apply\?kind=/u);
  assert.ok(page.includes('id="faq"'), 'the rest of the page still renders');
});

// --- E5-11 How trading works at launch (design spec §4.11, OQ-07) ----------

function tradingSection(body) {
  const sections = [
    ...body.matchAll(
      /<section\b[^>]*\bid="trading"[^>]*>[\s\S]*?<\/section>/gu,
    ),
  ];
  assert.equal(sections.length, 1, 'the page renders one trading section');
  return sections[0][0];
}

test('E5-11: the section lists the five steps of a trade in order, under its heading', () => {
  const html = tradingSection(page);
  assert.match(html, /aria-labelledby="trading-title"/u);
  assert.equal(
    decode(/<h2\b[^>]*>([\s\S]*?)<\/h2>/u.exec(html)[1]),
    'How trading works at launch',
  );
  const steps = [
    ...html.matchAll(
      /<li\b[^>]*\bdata-trade-step="([a-z]+)"[^>]*>[\s\S]*?<h3\b[^>]*>([\s\S]*?)<\/h3>/gu,
    ),
  ].map(([, key, title]) => [key, decode(title)]);
  assert.deepEqual(steps, [
    ['pay', 'Buyer pays from on-site balance'],
    ['offer', 'Seller is notified and sends the Steam trade offer'],
    ['verify', 'Velskins verifies the trade on Steam'],
    ['protection', '7-day Trade Protection'],
    ['release', 'Automatic release'],
  ]);
  assert.match(html, /<ol\b[^>]*class="[^"]*trading__steps/u);
});

test('E5-11: the release wording follows OQ-07 — after the 7-day Trade Protection, on Steam’s confirmation, no hour or date', () => {
  const text = decode(tradingSection(page));
  assert.ok(text.includes('Steam protects every trade for 7 days.'));
  assert.ok(
    text.includes(
      'Once Trade Protection has ended and Steam confirms the trade, Velskins releases the money.',
    ),
  );
  for (const promise of [
    /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/u,
    /\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/u,
    /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d/u,
    /\b\d{1,2}:\d{2}\b/u,
    /\bCET\b|\bUTC\b/u,
    /\bReleases\b/u,
    /\bbusiness day/iu,
    /\bwithin\b/iu,
    /\bhours?\b/iu,
    /\binstant/iu,
    /\bbank\b/iu,
  ]) {
    assert.doesNotMatch(text, promise);
  }
});

test('E5-11: the two status bars are illustrative, each marked as an example', () => {
  const html = tradingSection(page);
  const bars = [
    ...html.matchAll(
      /<li\b[^>]*\bdata-trade-example="([a-z]+)"[^>]*>([\s\S]*?)<\/li>/gu,
    ),
  ].map(([, key, text]) => [key, decode(text)]);
  assert.deepEqual(bars, [
    ['pending', 'Example: Day 3 of 7 — pending Trade Protection'],
    ['released', 'Example: verified and released'],
  ]);
  assert.match(html, /aria-label="Example trade status"/u);
});

test('E5-11: each status bar carries its decorative icon (BG §6.5)', () => {
  const html = tradingSection(page);
  const icons = [
    ...html.matchAll(
      /<li\b[^>]*\bdata-trade-example="([a-z]+)"[^>]*>\s*<svg\b([^>]*)>/gu,
    ),
  ].map(([, key, attrs]) => [
    key,
    /\bicon--(clock|check-circle)\b/u.exec(attrs)?.[1],
    /aria-hidden="true"/u.test(attrs),
  ]);
  assert.deepEqual(icons, [
    ['pending', 'clock', true],
    ['released', 'check-circle', true],
  ]);
});

test('E5-11: the section sits before the FAQ and passes the forbidden-word scan', () => {
  const trading = page.search(/<section\b[^>]*\bid="trading"/u);
  const faq = page.search(/<section\b[^>]*\bid="faq"/u);
  assert.ok(trading >= 0 && faq >= 0 && trading < faq);
  const partners = page.search(/<section\b[^>]*\bid="partners"/u);
  if (partners >= 0) assert.ok(partners < trading);
  assert.deepEqual(
    scanForbiddenCopy(
      [{ path: 'dist/client/index.html', content: tradingSection(page) }],
      policy,
      { builtHtml: true },
    ),
    [],
  );
});

// --- E5-08 Referral program (design spec §4.8, D-246) ------

const referralOn = { key: 'referral.enabled', enabled: true };
const ownCode = 'REFCD2345678';
let referralPages;

before(async () => {
  // One after another: concurrent migrations collide on the shared roles.
  // With a ref in the URL, so the page signs its one referral field.
  const signedOut = await renderInTurn({
    flags: [referralOn],
    paths: ['/?ref=FRNDC2345678'],
  });
  const verified = await renderInTurn({
    flags: [referralOn],
    memberStatus: 'verified',
    referral: { code: ownCode, completed: 2 },
  });
  const verifiedOff = await renderInTurn({
    memberStatus: 'verified',
    referral: { code: ownCode, completed: 2 },
  });
  referralPages = {
    off: page,
    verifiedOff: verifiedOff.body,
    signedOut: signedOut.body,
    // E5-04's signed-in page has referral.enabled on.
    notVerified: joinStates['signed-in-no-email'].body,
    verified: verified.body,
  };
});

function referralsSection(body) {
  const sections = [
    ...body.matchAll(
      /<section\b[^>]*\bid="referrals"[^>]*>[\s\S]*?<\/section>/gu,
    ),
  ];
  assert.equal(sections.length, 1, 'the page renders one referrals section');
  return sections[0];
}

const referralCard = (section) =>
  /<article\b[^>]*data-referral-card="([a-z-]+)"[^>]*>([\s\S]*?)<\/article>/u.exec(
    section,
  );
// The CopyLink island's markup, or its script inline or bundled. Its
// stylesheet may ship with the page's CSS, which runs nothing.
const copyLinkShips = (body) =>
  /<velskins-copy-link\b|data-copy-link/u.test(body) ||
  [...body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gu)].some(
    ([, attributes, content]) =>
      /CopyLink\.astro/u.test(attributes) ||
      content.includes('velskins-copy-link'),
  );

test('E5-08: the heading and the subline render in every flag state', () => {
  for (const [name, body] of Object.entries(referralPages)) {
    const [section] = referralsSection(body);
    const heading = /<h2\b[^>]*>([\s\S]*?)<\/h2>/u.exec(section);
    assert.equal(
      decode(heading?.[1] ?? ''),
      landingCopy.referrals.heading,
      name,
    );
    assert.ok(
      decode(section).includes(landingCopy.referrals.subline),
      `${name}: the subline`,
    );
  }
});

test('E5-08: referral.enabled off, no referral-link card, link or CopyLink renders, signed out or verified', () => {
  for (const body of [referralPages.off, referralPages.verifiedOff]) {
    const [section] = referralsSection(body);
    assert.equal(referralCard(section), null);
    assert.doesNotMatch(section, /referrals-link|data-referrals-chip/u);
    assert.doesNotMatch(body, new RegExp(ownCode, 'u'));
    assert.equal(copyLinkShips(body), false, 'no CopyLink markup or script');
    assert.ok(!decode(section).includes(landingCopy.referrals.attributed));
  }
});

test('E5-08: referral.enabled on and signed out, the card shows the disabled field, the Steam button and the neutral chip', () => {
  const [section] = referralsSection(referralPages.signedOut);
  const [, state, card] = referralCard(section);
  assert.equal(state, 'signed-out');
  assert.equal(
    decode(/<h3\b[^>]*>([\s\S]*?)<\/h3>/u.exec(card)[1]),
    landingCopy.referrals.title,
  );
  const field = /<input\b[^>]*data-referrals-disabled[^>]*>/u.exec(card)?.[0];
  assert.ok(field, 'the disabled field');
  assert.match(field, /\sdisabled\b/u);
  assert.match(
    field,
    new RegExp(`placeholder="${landingCopy.referrals.signedOut}"`, 'u'),
  );
  assert.match(card, /<label\b[^>]*for="referrals-link"/u);
  const steam =
    /<form\b[^>]*action="\/auth\/steam\/start"[^>]*method="post"[^>]*>([\s\S]*?)<\/form>/u.exec(
      card,
    );
  assert.ok(steam, 'the Steam button');
  assert.equal(decode(steam[1]), landingCopy.referrals.signIn);
  // The page's one signed referral field, as the hero's form carries it.
  const captured = /name="referral_capture" type="hidden" value="([^"]+)"/u;
  const signedField = captured.exec(steam[1])?.[1];
  assert.ok(signedField, 'the Steam form carries the signed field');
  const hero =
    /<form\b[^>]*class="landing-hero__steam"[^>]*>([\s\S]*?)<\/form>/u.exec(
      referralPages.signedOut,
    );
  assert.equal(captured.exec(hero?.[1] ?? '')?.[1], signedField);
  const chip = /<span\b[^>]*data-referrals-chip[^>]*>/u.exec(card)?.[0];
  assert.ok(chip);
  assert.match(chip, /\bpill--neutral\b/u);
  assert.ok(decode(card).includes(landingCopy.referrals.attributed));
  assert.doesNotMatch(section, /pill--verified/u, 'no teal chip');
  assert.doesNotMatch(card, /velskins-copy-link/u);
});

test('E5-08: referral.enabled on, signed in but not verified, the card asks for the e-mail and shows no link', () => {
  const [section] = referralsSection(referralPages.notVerified);
  const [, state, card] = referralCard(section);
  assert.equal(state, 'not-verified');
  const field = /<input\b[^>]*data-referrals-disabled[^>]*>/u.exec(card)?.[0];
  assert.match(field, /\sdisabled\b/u);
  assert.match(
    field,
    new RegExp(`placeholder="${landingCopy.referrals.notVerified}"`, 'u'),
  );
  assert.doesNotMatch(card, /auth\/steam\/start|velskins-copy-link|ref=/u);
  assert.ok(decode(card).includes(landingCopy.referrals.attributed));
});

test('E5-08: referral.enabled on and verified, the card shows the member’s own /?ref= link in CopyLink, the code and the completed referrals', () => {
  const [section] = referralsSection(referralPages.verified);
  const [, state, card] = referralCard(section);
  assert.equal(state, 'verified');
  const island =
    /<velskins-copy-link\b[^>]*>([\s\S]*?)<\/velskins-copy-link>/u.exec(card);
  assert.ok(island, 'CopyLink wraps the link');
  assert.match(
    island[0],
    new RegExp(`data-copied="${landingCopy.copyLink.copied}"`, 'u'),
  );
  const field = /<input\b[^>]*id="referrals-link"[^>]*>/u.exec(island[1])?.[0];
  assert.ok(field);
  assert.match(field, /\sreadonly\b/u);
  assert.doesNotMatch(field, /\sdisabled\b/u);
  // Founder decision 2026-12-28 item 1: referralLandingUrl, not /r/.
  const { canonicalHost } = getCampaignSettings().site;
  assert.match(
    field,
    new RegExp(
      `value="https://${canonicalHost.replaceAll('.', '\\.')}/\\?ref=${ownCode}"`,
      'u',
    ),
  );
  assert.doesNotMatch(section, /\/r\//u);
  // Without JavaScript the button stays hidden and the field is the fallback.
  assert.match(island[1], /data-copy-link-action[^>]*\shidden\b/u);
  assert.equal(
    decode(
      /<dd\b[^>]*data-referrals-code[^>]*>([\s\S]*?)<\/dd>/u.exec(card)[1],
    ),
    ownCode,
  );
  assert.equal(
    decode(
      /<dd\b[^>]*data-referrals-completed[^>]*>([\s\S]*?)<\/dd>/u.exec(card)[1],
    ),
    '2',
  );
  assert.ok(decode(card).includes(landingCopy.referrals.completed));
  assert.ok(decode(card).includes(landingCopy.referrals.attributed));
  assert.doesNotMatch(card, /data-referrals-disabled|auth\/steam\/start/u);
  assert.equal(copyLinkShips(referralPages.verified), true);
  // The landing card, the join block and the closing join block.
  assert.equal(
    [...referralPages.verified.matchAll(/<velskins-copy-link\b/gu)].length,
    3,
  );
});

// Founder decision 2026-12-29 (PL-OQ-08 amended): the competition is ranked.
test('no draw is left: neither section names Giveaway 2, a draw, a drawn place or an entry', () => {
  for (const [name, body] of Object.entries({
    ...referralPages,
    ...competitionPages,
  })) {
    for (const [html] of [referralsSection(body), competitionSection(body)]) {
      const text = decode(
        html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gu, ''),
      );
      assert.doesNotMatch(
        text,
        /giveaway|\bdraw|\braffle|\brandom|\bentry\b|\bentries\b|\bodds\b/iu,
        name,
      );
    }
  }
});

test('E5-08: regular users are not told that they earn commission (OQ-14)', () => {
  for (const body of Object.values(referralPages)) {
    const text = decode(referralsSection(body)[0]);
    assert.doesNotMatch(text, /commission|\bearn|for life|reward/iu);
  }
  for (const value of Object.values(landingCopy.referrals))
    assert.doesNotMatch(String(value), /commission|\bearn|for life/iu);
});

test('E5-08: the section sits after the giveaway section and before the partner program, and passes the forbidden-word scan', async () => {
  const { body } = await renderInTurn({
    flags: [referralOn, { key: 'giveaway.visible', enabled: true }],
    memberStatus: 'verified',
    referral: { code: ownCode, completed: 2 },
  });
  const [html, ,] = referralsSection(body);
  const referrals = body.indexOf(html);
  const giveaway = body.search(/<section\b[^>]*\bid="giveaway"/u);
  const trading = body.search(/<section\b[^>]*\bid="trading"/u);
  assert.ok(giveaway >= 0 && trading >= 0);
  assert.ok(giveaway < referrals && referrals < trading);
  const partnersPage = partnerPages.on;
  assert.ok(
    referralsSection(partnersPage).index <
      partnersPage.indexOf(partnersSection(partnersPage)),
  );
  assert.match(
    body,
    /<a\b[^>]*href="\/#referrals"|<a\b[^>]*href="#referrals"/u,
  );
  const asBuilt = { path: 'dist/client/index.html', content: html };
  assert.deepEqual(
    scanForbiddenCopy([asBuilt], policy, { builtHtml: true }),
    [],
  );
  await assertSourceCopyScanned('src/components/landing/referrals.astro');
  await assertSourceCopyScanned('src/islands/CopyLink.astro');
});

test('E5-08: the CopyLink hold reads the duration token in milliseconds', () => {
  assert.equal(durationTokenMs('2s'), 2_000);
  assert.equal(durationTokenMs(' 150ms '), 150);
  assert.equal(durationTokenMs('0.5s'), 500);
  assert.equal(durationTokenMs(''), 0);
  assert.equal(durationTokenMs('soon'), 0);
});

// --- E5-09 Referral competition (design spec §4.9, PL-OQ-07, PL-OQ-08) ----

const leaderboardOn = { key: 'leaderboard.public', enabled: true };
let competitionPages;

// A root whose config/campaign.json empties the competition's optional
// settings and its prizes; the app build and the comparison data are the
// repository's own (as test/landing-hero.test.mjs does for the hero).
async function emptiedCompetitionRoot() {
  const campaign = JSON.parse(
    await readFile(join(root, 'config/campaign.json'), 'utf8'),
  );
  const fixture = await mkdtemp(join(tmpdir(), 'velskins-competition-'));
  await mkdir(join(fixture, 'config'));
  await writeFile(
    join(fixture, 'config/campaign.json'),
    JSON.stringify({
      ...campaign,
      campaign: {
        ...campaign.campaign,
        competition: {
          ...campaign.campaign.competition,
          poolMinor: null,
          prizes: [],
        },
      },
    }),
  );
  await symlink(join(root, 'dist'), join(fixture, 'dist'));
  await symlink(
    join(root, 'config/comparison.json'),
    join(fixture, 'config/comparison.json'),
  );
  return fixture;
}

before(async () => {
  const on = await renderInTurn({ flags: [leaderboardOn] });
  // The empty-settings render waits its turn too, then builds its root.
  const emptied = await (renders ?? Promise.resolve())
    .then(() => emptiedCompetitionRoot())
    .then(async (fixture) => {
      try {
        return await renderInTurn({ root: fixture, flags: [leaderboardOn] });
      } finally {
        await rm(fixture, { recursive: true, force: true });
      }
    });
  competitionPages = { off: page, on: on.body, emptied: emptied.body };
});

function competitionSection(body) {
  const sections = [
    ...body.matchAll(
      /<section\b[^>]*\bid="competition"[^>]*>[\s\S]*?<\/section>/gu,
    ),
  ];
  assert.equal(sections.length, 1, 'the page renders one competition section');
  return sections[0];
}

const expectedDistinction =
  'A referral competition is planned for launch. The rules and dates will be published before it starts. All places are ranked by net fee revenue: the more your referred users generate, the higher you finish. If two people are level, whoever got there first finishes higher. It starts at launch and ends 3 months later, for all places. Joining the waitlist does not enter you in the competition. One prize per person.';
const leaderboardScripts = (body) =>
  [...body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gu)].filter(
    ([, attributes, content]) =>
      /Leaderboard\.astro/u.test(attributes) ||
      content.includes('velskins-leaderboard'),
  );

test('E5-09: the heading, subline, distinction line, ladder and footer render in both leaderboard.public states', () => {
  for (const name of ['off', 'on']) {
    const [section] = competitionSection(competitionPages[name]);
    assert.match(section, /aria-labelledby="competition-title"/u);
    assert.equal(
      decode(/<h2\b[^>]*>([\s\S]*?)<\/h2>/u.exec(section)[1]),
      'Referral competition',
      name,
    );
    assert.equal(
      decode(
        /<p\b[^>]*data-competition-subline[^>]*>([\s\S]*?)<\/p>/u.exec(
          section,
        )[1],
      ),
      'Top 10 referrers share $19,600 in prizes.',
      name,
    );
    assert.equal(
      decode(
        /<p\b[^>]*data-competition-distinction[^>]*>([\s\S]*?)<\/p>/u.exec(
          section,
        )[1],
      ),
      expectedDistinction,
      name,
    );
    assert.match(section, /data-competition-ladder/u, name);
    assert.equal(
      decode(
        /<p\b[^>]*data-competition-footer[^>]*>([\s\S]*?)<\/p>/u.exec(
          section,
        )[1],
      ),
      '37-day hold on prizes. Winners must pass identity verification.',
      name,
    );
  }
});

test('E5-09: every configured place renders, in the order campaign.competition.prizes holds them', () => {
  const { prizes } = getCampaignSettings().campaign.competition;
  const [section] = competitionSection(competitionPages.on);
  const cards = [
    ...section.matchAll(
      /<article\b([^>]*)data-competition-prize="(\d+)"([^>]*)>([\s\S]*?)<\/article>/gu,
    ),
  ].map(([, before, key, after, html]) => ({
    key,
    first: /data-competition-first/u.test(before + after),
    place: decode(/<h3\b[^>]*>([\s\S]*?)<\/h3>/u.exec(html)[1]),
    name: decode(
      /<span\b[^>]*data-competition-name[^>]*>([\s\S]*?)<\/span>/u.exec(
        html,
      )?.[1] ?? '',
    ),
    tile: /data-competition-tile/u.test(html),
    image: /<img\b/u.test(html),
    value: decode(
      /<p\b[^>]*data-competition-value[^>]*>([\s\S]*?)<\/p>/u.exec(html)?.[1] ??
        '',
    ),
  }));
  // PL-OQ-08: the large first card, then 2nd and 3rd (2nd named by the founder, E4-16; 3rd keeps the P-046 label).
  assert.deepEqual(cards, [
    {
      key: '1',
      first: true,
      place: '1st place',
      name: prizes[0].label,
      tile: true,
      image: false,
      value: 'About $10,000',
    },
    {
      key: '2',
      first: false,
      place: '2nd place',
      name: prizes[1].label,
      tile: true,
      image: false,
      value: 'About $5,000',
    },
    {
      key: '3',
      first: false,
      place: '3rd place',
      name: prizes[2].label,
      tile: true,
      image: false,
      value: 'About $2,500',
    },
  ]);
  const balance =
    /<div\b[^>]*data-competition-balance="4"[^>]*>([\s\S]*?)<\/div>/u.exec(
      section,
    );
  assert.ok(balance, 'the 4th-10th row');
  assert.deepEqual(
    [...balance[1].matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gu)].map(([, text]) =>
      decode(text),
    ),
    [
      '4th–10th: $300 on-site balance each',
      'On-site balance buys items. It cannot be withdrawn.',
    ],
  );
  // Exactly the setting: one card or row per prize, nothing invented.
  assert.equal(cards.length + 1, prizes.length);
  assert.doesNotMatch(section, /data-competition-empty/u);
  // Design spec §8: no mock-up leaderboard handle, count or prize figure.
  for (const value of [
    '@Anomaly',
    '@TradeLink',
    '@Skins_EU',
    '@Kev_CS2',
    '@NeedleTr',
    '$15,000',
    '$1,842.50',
    'Pre-launch Referral Competition',
  ])
    assert.ok(!decode(section).includes(value), value);
});

test('E5-09: leaderboard.public on, the table sits beside the ladder with <th scope> headers, Rank, Name and Completed referrals', () => {
  const [section] = competitionSection(competitionPages.on);
  const column =
    /<div\b[^>]*data-leaderboard-column[^>]*>([\s\S]*?<\/velskins-leaderboard>)/u.exec(
      section,
    );
  assert.ok(column, 'the table column');
  assert.ok(
    section.indexOf('data-competition-ladder') <
      section.indexOf('data-leaderboard-column'),
    'the ladder comes first, above the table below lg',
  );
  const headers = [
    ...column[1].matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/gu),
  ].map(([, attributes, text]) => [
    /scope="col"/u.exec(attributes)?.[0] ?? attributes,
    decode(text),
  ]);
  assert.deepEqual(headers, [
    ['scope="col"', leaderboardCopy.columns.rank],
    ['scope="col"', leaderboardCopy.columns.name],
    ['scope="col"', leaderboardCopy.columns.referrals],
  ]);
  assert.deepEqual(Object.values(leaderboardCopy.columns), [
    'Rank',
    'Name',
    'Completed referrals',
  ]);
  // Server HTML: the loading skeleton, one row per public row, no spinner.
  const { publicRows } = getCampaignSettings().leaderboard;
  const skeleton =
    /<tbody\b[^>]*class="leaderboard-skeleton"[^>]*>([\s\S]*?)<\/tbody>/u.exec(
      column[1],
    );
  assert.equal(
    [...skeleton[1].matchAll(/<tr\b/gu)].length,
    publicRows,
    'a skeleton of the final size',
  );
  assert.match(column[1], /data-state="loading"/u);
  assert.doesNotMatch(
    competitionPages.on,
    /leaderboard-spinner|leaderboard-spin/u,
  );
  assert.equal(leaderboardScripts(competitionPages.on).length, 1);
  // The §4.9 empty and error wording.
  assert.equal(
    leaderboardCopy.empty,
    'The leaderboard fills as referrals are confirmed.',
  );
  assert.equal(
    leaderboardCopy.unavailable,
    'The leaderboard is unavailable right now.',
  );
  assert.equal(leaderboardCopy.updated('{time}'), 'Updated {time}');
});

test('E5-09: leaderboard.public off (the default), no table, notice or Leaderboard island ships; the ladder takes the full width', () => {
  const [section] = competitionSection(competitionPages.off);
  assert.doesNotMatch(
    section,
    /data-leaderboard-column|velskins-leaderboard|<table\b|data-leaderboard-paused/u,
  );
  assert.ok(!decode(section).includes(leaderboardCopy.paused));
  assert.ok(!decode(section).includes(leaderboardCopy.unavailable));
  assert.doesNotMatch(competitionPages.off, /<velskins-leaderboard\b/u);
  assert.equal(
    leaderboardScripts(competitionPages.off).length,
    0,
    'no Leaderboard island ships on /',
  );
  // The landing shows no leaderboard link while the flag is off.
  assert.doesNotMatch(section, /href="\/leaderboard"/u);
});

test('E5-09: with the competition settings empty, the ladder says prizes are announced with the rules, and the subline is left out', () => {
  const [section] = competitionSection(competitionPages.emptied);
  assert.equal(
    decode(
      /<p\b[^>]*data-competition-empty[^>]*>([\s\S]*?)<\/p>/u.exec(section)[1],
    ),
    'Prizes are announced with the rules.',
  );
  assert.doesNotMatch(
    section,
    /data-competition-subline|data-competition-prize|data-competition-balance/u,
  );
  // The distinction line needs no setting.
  assert.equal(
    decode(
      /<p\b[^>]*data-competition-distinction[^>]*>([\s\S]*?)<\/p>/u.exec(
        section,
      )[1],
    ),
    expectedDistinction,
  );
  assert.match(section, /data-competition-footer/u);
  // The visible text only: the table's island script ships inline here.
  assert.doesNotMatch(
    decode(section.replace(/<script\b[\s\S]*?<\/script>/gu, '')),
    /\$/u,
    'no figure without a setting',
  );
});

test('E5-09: the section sits after the referral section and before the partner program, and passes the forbidden-word scan', async () => {
  for (const body of [competitionPages.on, competitionPages.off]) {
    const [html] = competitionSection(body);
    const competition = body.indexOf(html);
    const referrals = body.search(/<section\b[^>]*\bid="referrals"/u);
    const trading = body.search(/<section\b[^>]*\bid="trading"/u);
    assert.ok(referrals >= 0 && trading >= 0);
    assert.ok(referrals < competition && competition < trading);
    const asBuilt = { path: 'dist/client/index.html', content: html };
    assert.deepEqual(
      scanForbiddenCopy([asBuilt], policy, { builtHtml: true }),
      [],
    );
  }
  const partnersPage = partnerPages.on;
  assert.ok(
    partnersPage.indexOf(competitionSection(partnersPage)[0]) <
      partnersPage.indexOf(partnersSection(partnersPage)),
  );
  await assertSourceCopyScanned('src/components/landing/competition.astro');
});

const giveawayOpen = { key: 'giveaway.open', enabled: true };
const socialOn = { key: 'giveaway.social_entries', enabled: true };
const dashboardOn = { key: 'member.dashboard', enabled: true };
const giveawaySection = (body) => {
  const section =
    /<section\b[^>]*\bid="giveaway"[^>]*>[\s\S]*?<\/section>/u.exec(body)?.[0];
  assert.ok(section);
  return section;
};
const giveawayRow = (body, kind) =>
  new RegExp(`<li\\b[^>]*data-entries-row="${kind}"[^>]*>`, 'u').exec(
    body,
  )?.[0];
const giveawayCopy = giveaway1Copy.entries;

test('E5-07: flag off gives the neutral prize and rules-publication notice', async () => {
  const { body } = await renderInTurn({
    flags: [{ key: 'giveaway.visible', enabled: true }],
  });
  const section = giveawaySection(body);
  assert.ok(decode(section).includes(giveaway1Copy.heading));
  assert.ok(decode(section).includes(giveaway1Copy.prize.notSet));
  assert.ok(decode(section).includes(giveawayCopy.notOpen));
  assert.doesNotMatch(
    section,
    /data-entries-row|data-entries-count|data-entries-rules|<img\b/u,
  );
  assert.deepEqual(
    scanForbiddenCopy(
      [{ path: 'dist/client/index.html', content: section }],
      policy,
      { builtHtml: true },
    ),
    [],
  );
});

test('E5-07: only a verified session receives its count and individual ticks on both pages', async () => {
  const flags = [giveawayOpen, socialOn, dashboardOn];
  const out = giveawaySection((await renderInTurn({ flags })).body);
  assert.ok(decode(out).includes(giveawayCopy.signedOut));
  assert.match(out, /href="\/giveaway\/rules"/u);
  assert.match(out, /data-entries-row="x"/u);
  // E4-13: joining the Discord earns no entry, so the checklist has no row.
  assert.doesNotMatch(out, /data-entries-row="discord"/u);
  assert.doesNotMatch(
    out,
    /data-entries-count|data-entries-ticked|data-me-social-action/u,
  );

  for (const memberCase of [
    {},
    { memberStatus: 'pending' },
    { noMember: true },
  ]) {
    const [landing, me] = await renderInTurn({
      flags,
      signedIn: true,
      ...memberCase,
      paths: ['/', '/me'],
    });
    for (const body of [giveawaySection(landing.body), me.body]) {
      assert.match(body, /data-entries-row="join"/u);
      assert.doesNotMatch(
        body,
        /data-entries-count|data-entries-ticked|data-me-social-action/u,
      );
      assert.equal(
        decode(body).includes(giveawayCopy.confirmEmail),
        memberCase.noMember !== true,
      );
    }
  }

  const [landing, me] = await renderInTurn({
    flags,
    memberStatus: 'verified',
    entries: { referrals: 2, social: ['x_share'] },
    paths: ['/', '/me'],
  });
  for (const result of [landing, me]) {
    const body =
      result === landing ? giveawaySection(result.body) : result.body;
    assert.equal(result.cacheControl, 'private, no-store');
    assert.ok(decode(body).includes(giveawayCopy.count(4, 10)));
    for (const kind of ['join', 'referral', 'x']) {
      assert.match(giveawayRow(body, kind), /data-entries-ticked/u, kind);
    }
    assert.ok(decode(body).includes(giveawayCopy.referralCount(2, 3)));
    // The X entry is held, so no dialog is offered; there is no Discord row.
    assert.doesNotMatch(body, /id="me-social-x-dialog"/u);
    assert.doesNotMatch(
      body,
      /data-entries-row="discord"|me-social-discord-dialog/u,
    );
  }

  // Without the X entry, its row opens its dialog.
  const [openLanding, openMe] = await renderInTurn({
    flags,
    memberStatus: 'verified',
    entries: { referrals: 0, social: [] },
    paths: ['/', '/me'],
  });
  for (const body of [giveawaySection(openLanding.body), openMe.body]) {
    assert.doesNotMatch(giveawayRow(body, 'x'), /data-entries-ticked/u);
    assert.match(body, /commandfor="me-social-x-dialog"/u);
    assert.match(body, /id="me-social-x-dialog"/u);
  }
});

test('E5-07: a limited member sees disabled social actions and the re-check link', async () => {
  const profileOn = { key: 'steam.profile', enabled: true };
  const limitedMember = {
    memberStatus: 'verified',
    limited: true,
    paths: ['/', '/me'],
  };
  const [landing, me] = await renderInTurn({
    ...limitedMember,
    flags: [giveawayOpen, socialOn, dashboardOn, profileOn],
  });
  const section = giveawaySection(landing.body);
  assert.ok(decode(section).includes(giveawayCopy.notEligible));
  assert.match(section, /href="\/me#me-steam-title"/u);
  assert.match(me.body, /href="#me-steam-title"/u);
  assert.match(me.body, /id="me-steam-title"/u);
  assert.match(
    me.body,
    /<form\b[^>]*action="\/api\/me\/steam-recheck"[^>]*data-me-steam-recheck/u,
  );
  const action = /<button\b[^>]*data-me-social-action="x"[^>]*>/u.exec(
    section,
  )?.[0];
  assert.match(action, /\sdisabled(?:[\s>])/u);
  assert.doesNotMatch(section, /data-me-social-action="discord"/u);
  assert.doesNotMatch(section, /commandfor=|<dialog/u);

  for (const [paused, other] of [
    [profileOn, dashboardOn],
    [dashboardOn, profileOn],
  ]) {
    const [pausedLanding, pausedMe] = await renderInTurn({
      ...limitedMember,
      flags: [giveawayOpen, socialOn, other, { ...paused, enabled: false }],
    });
    const pausedSection = giveawaySection(pausedLanding.body);
    assert.ok(decode(pausedSection).includes(giveawayCopy.notEligible));
    assert.doesNotMatch(pausedSection, /data-entries-recheck/u, paused.key);
    assert.doesNotMatch(
      pausedMe.body,
      /data-entries-recheck|data-me-steam-recheck/u,
      paused.key,
    );
    if (paused === profileOn) {
      assert.match(pausedMe.body, /data-entries-not-eligible/u);
    }
  }
});

async function giveawaySettingsRoot(t, prize, launchAt) {
  const campaign = JSON.parse(
    await readFile(join(root, 'config/campaign.json'), 'utf8'),
  );
  const fixture = await mkdtemp(join(tmpdir(), 'velskins-giveaway-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  await mkdir(join(fixture, 'config'));
  Object.assign(campaign.campaign.giveaway1, prize);
  if (launchAt !== undefined) campaign.launch.at = launchAt;
  await writeFile(
    join(fixture, 'config/campaign.json'),
    JSON.stringify(campaign),
  );
  await symlink(join(root, 'dist'), join(fixture, 'dist'));
  await symlink(
    join(root, 'config/comparison.json'),
    join(fixture, 'config/comparison.json'),
  );
  return fixture;
}

test('E5-07: after the freeze the member keeps the count and ticks without actions', async (t) => {
  const { body } = await renderInTurn({
    root: await giveawaySettingsRoot(t, {}, '2024-01-02T00:00:00Z'),
    flags: [giveawayOpen, socialOn],
    memberStatus: 'verified',
    entries: { referrals: 0, social: ['x_share'] },
  });
  const section = giveawaySection(body);
  assert.match(section, /data-entries="closed"/u);
  assert.ok(decode(section).includes(giveawayCopy.closed));
  assert.ok(decode(section).includes(giveawayCopy.count(2, 10)));
  assert.match(giveawayRow(section, 'x'), /data-entries-ticked/u);
  assert.doesNotMatch(
    section,
    /data-me-social-action|<dialog|data-entries-drawn/u,
  );
});

test('E5-07: a published draw replaces the checklist with the nameless proof link', async () => {
  const [landing, me] = await renderInTurn({
    flags: [giveawayOpen, socialOn, dashboardOn],
    publishedDraw: true,
    memberStatus: 'verified',
    paths: ['/', '/me'],
  });
  for (const body of [giveawaySection(landing.body), me.body]) {
    assert.match(body, /data-entries="drawn"/u);
    assert.ok(decode(body).includes(giveawayCopy.drawn));
    assert.match(body, /href="\/giveaway\/draw"/u);
    assert.doesNotMatch(
      body,
      /Test Draw Winner|76561198000404001|winner@example\.test|data-entries-count|data-entries-row|data-me-social-action/u,
    );
  }
});

test('E5-07: the signed-out landing sees a new proof without a flag change', async () => {
  const [beforeDraw, afterDraw] = await renderInTurn({
    flags: [giveawayOpen],
    publishedDraw: 'after-first-response',
    paths: ['/', '/'],
  });
  assert.match(giveawaySection(beforeDraw.body), /data-entries="open"/u);
  assert.match(giveawaySection(afterDraw.body), /data-entries="drawn"/u);
  assert.equal(afterDraw.flagGeneration, beforeDraw.flagGeneration);
});

test('E5-07: partial prize settings show only the configured prize facts', async (t) => {
  for (const prize of [
    { prizeValueMinor: '81234' },
    {
      prizeValueMinor: '81234',
      currency: 'USD',
      imagePath: 'public/images/items/test-draw-item.webp',
    },
    {
      prizeName: 'Configured prize name',
      prizeValueMinor: '81234',
      drawAt: '2027-07-01T16:42:00Z',
    },
    {
      prizeName: 'Configured prize name',
      prizeValueMinor: '81234',
      currency: 'USD',
    },
  ]) {
    const { body } = await renderInTurn({
      root: await giveawaySettingsRoot(t, prize),
      flags: [giveawayOpen],
    });
    const section = giveawaySection(body);
    assert.match(section, /data-giveaway-prize-tile/u);
    assert.doesNotMatch(
      section,
      /data-giveaway-prize-empty|card--rarity|StatTrak|Souvenir|data-entries-row="(?:x|discord)"/u,
    );
    assert.equal(
      section.includes('Configured prize name'),
      prize.prizeName !== undefined,
    );
    assert.equal(section.includes('$812.34'), prize.currency !== undefined);
    assert.equal(section.includes('July 1, 2027'), prize.drawAt !== undefined);
    const subline = /<p\b[^>]*data-giveaway-subline[^>]*>([^<]*)<\/p>/u.exec(
      section,
    )?.[1];
    assert.ok(subline);
    assert.equal(
      decode(subline).includes('16:42 UTC'),
      prize.drawAt !== undefined,
    );
    assert.equal(
      section.includes('src="/images/items/test-draw-item.webp"'),
      prize.imagePath !== undefined,
    );
  }
});
