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
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { getViteConfig } from 'astro/config';
import { experimental_AstroContainer } from 'astro/container';
import { DomUtils, parseDocument } from 'htmlparser2';
import { build } from 'vite';

import { landingCopy } from '../src/copy/landing.ts';
import { layoutCopy } from '../src/copy/layout.ts';
import { createComparisonEngine } from '../src/server/comparison/index.ts';
import { getComparisonEngine } from '../src/server/comparison/index.ts';
import { createReferralCaptureService } from '../src/server/referral/capture.ts';
import { campaignSettingsSchema } from '../src/server/settings/schema.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { renderLanding } from './helpers/landing-render.mjs';

// E5-02: the hero (design spec §4.2). The component is rendered on its own
// from a compiled build, under a fixture `config/campaign.json`, so each
// setting it reads can be set; the landing page is then rendered by the app
// for the join block's place and the one signed field.

const heroPath = fileURLToPath(
  new URL('../src/components/landing/hero.astro', import.meta.url),
);
const outDir = fileURLToPath(
  new URL('../.astro/landing-hero-test', import.meta.url),
);
const launchAt = '2027-07-08T12:00:00Z';
const states = [
  'signed-out',
  'sign-in-paused',
  'email-paused',
  'signed-in-no-email',
  'email-sent',
  'verified',
];
// Design spec §8: the mock-up's receipt and countdown, which never ship.
const mockUpValues = [
  '€500',
  '500.00',
  '491.00',
  '488.55',
  '€9.00',
  '€2.45',
  '198',
  '14 : 32',
];

let campaign;

before(async () => {
  campaign = JSON.parse(
    await readFile(new URL('../config/campaign.json', import.meta.url), 'utf8'),
  );
  const buildConfig = await getViteConfig(
    {
      logLevel: 'silent',
      build: {
        outDir,
        copyPublicDir: false,
        ssr: true,
        rolldownOptions: {
          input: { hero: `${heroPath}?container` },
          preserveEntrySignatures: 'strict',
        },
      },
    },
    { configFile: false, logLevel: 'silent' },
  )({ mode: 'test', command: 'build' });
  // Vite's build sets NODE_ENV to production when it is unset; the app
  // servers this file starts must not inherit it.
  const nodeEnvironment = process.env.NODE_ENV;
  try {
    await build(buildConfig);
  } finally {
    if (nodeEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = nodeEnvironment;
  }
});

async function campaignRoot(t, settings) {
  const fixture = await mkdtemp(join(tmpdir(), 'velskins-landing-hero-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  await mkdir(join(fixture, 'config'));
  await writeFile(
    join(fixture, 'config/campaign.json'),
    JSON.stringify(settings),
  );
  return fixture;
}

// Settings variants import the bundle under distinct literal URLs so each
// gets its own settings cache. Unmodified settings can share one instance.
async function heroRenderer(
  t,
  settings = campaign,
  loadHero = () => import('../.astro/landing-hero-test/hero.js'),
) {
  const fixture = await campaignRoot(t, settings);
  // The bundle reads both files when it loads (src/server/config.ts).
  await writeFile(
    join(fixture, 'config/comparison.json'),
    await readFile(new URL('../config/comparison.json', import.meta.url)),
  );
  // The bundle caches its settings when it first loads, since a shared link
  // component imports the server config (E4-15), so each instance loads
  // under its fixture.
  const cwd = process.cwd();
  let Hero;
  try {
    process.chdir(fixture);
    ({ default: Hero } = await loadHero());
  } finally {
    process.chdir(cwd);
  }
  // The engine as the page builds it, from the same settings.
  const engine = createComparisonEngine({
    settings: campaignSettingsSchema.parse(settings),
    marketplaces: [],
  });
  const comparison = await engine.atPrice();
  const container = await experimental_AstroContainer.create();
  const render = async (props = {}) => {
    const cwd = process.cwd();
    try {
      process.chdir(fixture);
      return parseDocument(
        await container.renderToString(Hero, {
          props: {
            state: 'signed-out',
            steamSignIn: true,
            referralField: null,
            // E5-18: the existing cases render with payout.figures on.
            payoutFigures: true,
            comparison,
            ...props,
          },
        }),
      );
    } finally {
      process.chdir(cwd);
    }
  };
  return { render, comparison, settings };
}

const all = (root, test) => DomUtils.findAll(test, root.children);
const one = (root, test) => DomUtils.findOne(test, root.children);
const byClass = (name) => (element) =>
  (element.attribs.class ?? '').split(/\s+/u).includes(name);
const byTag = (name) => (element) => element.name === name;
const text = (node) =>
  DomUtils.textContent(node).replaceAll(/\s+/gu, ' ').trim();

// The receipt's rows, as label and value.
function keepRows(document) {
  return all(document, (element) =>
    Object.hasOwn(element.attribs, 'data-keep-row'),
  ).map((row) => [text(one(row, byTag('dt'))), text(one(row, byTag('dd')))]);
}

// The engine's figures as the card must show them, formatted here on their
// own from the minor units: two decimals, a minus for each fee.
function expectedRows({ velskins }) {
  const euro = (minor) =>
    `€${(minor / 100n).toLocaleString('en')}.${String(minor % 100n).padStart(2, '0')}`;
  const percent = (bps) => `${bps / 100}%`;
  return [
    [landingCopy.keepCard.listAt, euro(velskins.listPriceMinor)],
    [
      landingCopy.keepCard.sellerFee(percent(velskins.sellerFeeBps)),
      `\u2212${euro(velskins.sellerFeeMinor)}`,
    ],
    [landingCopy.keepCard.net, euro(velskins.netMinor)],
    [
      landingCopy.keepCard.withdrawal(percent(velskins.withdrawalFeeBps)),
      `\u2212${euro(velskins.withdrawalFeeMinor)}`,
    ],
    [landingCopy.keepCard.landed, euro(velskins.landedMinor)],
  ];
}

test('the receipt shows the engine’s figures for the default price, and none of the mock-up’s', async (t) => {
  const { render, comparison } = await heroRenderer(t);
  const document = await render();
  assert.deepEqual(keepRows(document), expectedRows(comparison));
  // The registered defaults: €100 at 1.8% and 0.5%, as E4-11 computes them.
  assert.deepEqual(
    keepRows(document).map(([, value]) => value),
    ['€100.00', '\u2212€1.80', '€98.20', '\u2212€0.49', '€97.71'],
  );
  const html = DomUtils.getOuterHTML(document);
  for (const value of mockUpValues)
    assert.ok(!html.includes(value), `no mock-up value ${value}`);
  assert.equal(
    text(one(document, byClass('keep-card__title'))),
    landingCopy.keepCard.heading,
  );
  assert.equal(
    text(one(document, byClass('keep-card__note'))),
    `${landingCopy.keepCard.targets} ${landingCopy.keepCard.noBuyerFee}`,
  );
});

test('the receipt, its fee labels and the subline follow the settings, not fixed figures', async (t) => {
  const settings = {
    ...campaign,
    launch: { ...campaign.launch, month: '2027-09' },
    fees: {
      ...campaign.fees,
      sellerFeeBps: 250,
      buyerFeeBps: 100,
      withdrawalFeeBps: 75,
    },
    comparison: { ...campaign.comparison, defaultPriceMinor: '31415' },
  };
  const { render, comparison } = await heroRenderer(
    t,
    settings,
    () => import('../.astro/landing-hero-test/hero.js?scenario=receipt'),
  );
  const document = await render();
  assert.deepEqual(keepRows(document), expectedRows(comparison));
  assert.deepEqual(
    keepRows(document).map(([, value]) => value),
    ['€314.15', '\u2212€7.85', '€306.30', '\u2212€2.29', '€304.01'],
  );
  // A buyer fee is set, so the card does not say there is none.
  assert.equal(
    text(one(document, byClass('keep-card__note'))),
    landingCopy.keepCard.targets,
  );
  assert.equal(
    text(one(document, byClass('landing-hero__subline'))),
    `${landingCopy.hero.subline('2.5%', 'September 2027')} ${landingCopy.hero.sublineMore}`,
  );
  assert.deepEqual(all(document, byTag('li')).map(text), [
    landingCopy.hero.launchPill('September 2027'),
    landingCopy.hero.marketPill,
  ]);
});

test('the hero carries the heading, the calls to action and the required phrases from the copy layer', async (t) => {
  const { render } = await heroRenderer(t);
  const document = await render();
  const section = one(document, byTag('section'));
  assert.equal(section.attribs.id, undefined, 'the hero is not #join');
  assert.equal(section.attribs['aria-labelledby'], 'landing-title');
  const heading = all(document, byTag('h1'));
  assert.equal(heading.length, 1);
  assert.equal(heading[0].attribs.id, 'landing-title');
  assert.equal(text(heading[0]), landingCopy.hero.heading);
  const subline = one(document, byClass('landing-hero__subline'));
  assert.equal(
    text(subline),
    `${landingCopy.hero.subline('1.8%', 'July 2027')} ${landingCopy.hero.sublineMore}`,
  );
  const feeTarget = DomUtils.nextElementSibling(subline);
  assert.equal(text(feeTarget), layoutCopy.feeTargetNote);
  const join = one(document, (element) => element.attribs.href === '#join');
  assert.equal(text(join), layoutCopy.joinLabel);
  assert.ok(Object.hasOwn(join.attribs, 'data-focus-signup'));
  assert.match(join.attribs.class, /\bbutton--primary\b/u);
  assert.equal(
    text(one(document, byClass('landing-hero__safety'))),
    `${landingCopy.hero.verifyUrl} · ${landingCopy.hero.apiKey}`,
  );
  // The hero's own entrance is gone (E5-02 founder decisions 3 and 7).
  assert.equal(
    all(document, (element) => Object.hasOwn(element.attribs, 'data-enter'))
      .length,
    0,
  );
});

function steamForms(document) {
  return all(
    document,
    (element) =>
      element.name === 'form' && element.attribs.action === '/auth/steam/start',
  );
}

test('the hero’s Steam form shows only signed out with auth.steam on, in every state', async (t) => {
  const { render } = await heroRenderer(t);
  for (const steamSignIn of [true, false]) {
    for (const state of states) {
      const where = `${state}, auth.steam ${steamSignIn ? 'on' : 'off'}`;
      const document = await render({
        state,
        steamSignIn,
        referralField: 'signed.field',
      });
      const forms = steamForms(document);
      const shown = state === 'signed-out' && steamSignIn;
      assert.equal(forms.length, shown ? 1 : 0, where);
      // "Join the waitlist" shows in every state.
      assert.equal(
        all(document, (element) => element.attribs.href === '#join').length,
        1,
        where,
      );
      if (shown) {
        const [form] = forms;
        assert.equal(form.attribs.method, 'post', where);
        assert.equal(
          text(one(form, byTag('button'))),
          layoutCopy.signInLabel,
          where,
        );
        assert.match(
          one(form, byTag('button')).attribs.class,
          /\bbutton--secondary\b/u,
          where,
        );
        const fields = all(form, byTag('input'));
        assert.deepEqual(
          fields.map((field) => [
            field.attribs.name,
            field.attribs.type,
            field.attribs.value,
          ]),
          [['referral_capture', 'hidden', 'signed.field']],
          where,
        );
      } else {
        assert.equal(
          all(
            document,
            (element) => element.attribs.name === 'referral_capture',
          ).length,
          0,
          where,
        );
      }
    }
  }
  // Without a signed value (referral.enabled off) the form carries none.
  const plain = steamForms(await render({ referralField: null }));
  assert.equal(plain.length, 1);
  assert.equal(all(plain[0], byTag('input')).length, 0);
});

test('with launch.at empty no countdown renders, and with it set the countdown renders its server values', async (t) => {
  const empty = await heroRenderer(t);
  const none = await empty.render();
  assert.equal(all(none, byTag('velskins-countdown')).length, 0);
  assert.equal(all(none, byTag('script')).length, 0, 'no island script');
  // "Launching July 2027" stands alone.
  assert.equal(
    all(none, byTag('li')).map(text)[0],
    landingCopy.hero.launchPill('July 2027'),
  );

  const running = await heroRenderer(
    t,
    { ...campaign, launch: { ...campaign.launch, at: launchAt } },
    () => import('../.astro/landing-hero-test/hero.js?scenario=countdown'),
  );
  const document = await running.render({
    clock: () => Date.parse('2027-07-06T08:55:55Z'),
  });
  const countdown = all(document, byTag('velskins-countdown'));
  assert.equal(countdown.length, 1);
  assert.equal(countdown[0].attribs['data-launch-at'], launchAt);
  assert.deepEqual(
    all(countdown[0], (element) =>
      Object.hasOwn(element.attribs, 'data-countdown-value'),
    ).map(text),
    ['2', '3', '4', '5'],
  );
});

test('with hero.imagePath empty no image is requested, and with it set the render is decorative', async (t) => {
  const empty = await heroRenderer(t);
  const none = await empty.render();
  assert.equal(all(none, byTag('img')).length, 0);
  assert.equal(all(none, byTag('picture')).length, 0);
  assert.equal(all(none, byTag('source')).length, 0);
  assert.ok(!DomUtils.getOuterHTML(none).includes('/images/items/'));
  // The receipt stays in its column.
  assert.equal(all(none, byClass('keep-card')).length, 1);

  const set = await heroRenderer(
    t,
    { ...campaign, hero: { imagePath: 'public/images/items/hero-item.webp' } },
    () => import('../.astro/landing-hero-test/hero.js?scenario=image'),
  );
  const images = all(await set.render(), byTag('img'));
  assert.equal(images.length, 1);
  assert.equal(images[0].attribs.src, '/images/items/hero-item.webp');
  assert.equal(images[0].attribs.alt, '');
});

// The landing page through the app: the join block's place after the hero,
// the receipt from the engine, and the one signed field on every Steam form.

const referralOn = [
  { key: 'signup.enabled', enabled: true },
  { key: 'referral.enabled', enabled: true },
  // E5-18: the existing cases render with the payout figures on.
  { key: 'payout.figures', enabled: true },
];

function referralFields(html) {
  return [...html.matchAll(/<input\b[^>]*name="referral_capture"[^>]*>/gu)].map(
    (match) => /\bvalue="([^"]*)"/u.exec(match[0])?.[1] ?? '',
  );
}

const sliceOf = (html, start, end) => {
  const from = html.indexOf(start);
  assert.ok(from >= 0, start);
  const to = html.indexOf(end, from);
  assert.ok(to > from, end);
  return html.slice(from, to);
};

test('on a referral landing the hero’s field equals the header’s and the join block’s', async () => {
  await ensureAppBuild();
  const { body } = await renderLanding({
    flags: referralOn,
    paths: ['/?ref=ABCDEFGHJKMN&utm_source=newsletter'],
  });
  const header = sliceOf(body, '<header', '</header>');
  const hero = sliceOf(body, '<section class="landing-hero"', '</section>');
  const joinBlock = sliceOf(body, '<div id="join"', '</velskins-join-block>');
  const [heroField] = referralFields(hero);
  assert.ok(heroField, 'the hero form carries the field');
  assert.deepEqual(referralFields(hero), [heroField]);
  assert.deepEqual(referralFields(header), [heroField, heroField]);
  assert.deepEqual(referralFields(joinBlock), [heroField]);
  // Six forms in all, one value, signing this request's own referral: the
  // header's two, the hero's, the join block's two and the referral card's
  // signed-out Steam form (E5-08, named rewrite D-247).
  assert.equal(referralFields(body).length, 6);
  assert.equal(new Set(referralFields(body)).size, 1);
  assert.deepEqual(
    createReferralCaptureService(
      'landing-rendered-page-referral-secret',
    ).verifyRef(heroField),
    { ref: 'ABCDEFGHJKMN', utm: { source: 'newsletter' } },
  );
});

// E5-04 named rewrite (founder-authorised 2026-12-27): the trust strip
// follows the hero, and #join sits inside How joining works.
test('the rendered landing follows the hero with the trust strip, keeps the join block in How joining works and shows the engine’s receipt', async () => {
  await ensureAppBuild();
  const { body } = await renderLanding({ flags: referralOn });
  const hero = body.indexOf('<section class="landing-hero"');
  const heroEnd = body.indexOf('</section>', hero) + '</section>'.length;
  assert.ok(hero >= 0);
  assert.match(body.slice(heroEnd), /^\s*<div\b[^>]*\bdata-trust-strip\b/u);
  assert.ok(!body.slice(hero, heroEnd).includes('id="join"'));
  const howJoining = body.search(/<section\b[^>]*\bid="how-joining"/u);
  const howJoiningEnd = body.indexOf('</section>', howJoining);
  const join = body.indexOf('id="join"');
  assert.ok(howJoining >= 0 && howJoining < join && join < howJoiningEnd);
  assert.ok(
    !body.slice(hero, heroEnd).includes('<velskins-join-block'),
    'the join block is not in the hero',
  );
  assert.equal(body.split('id="landing-title"').length - 1, 1);
  const document = parseDocument(body.slice(hero, heroEnd));
  assert.deepEqual(
    keepRows(document),
    expectedRows(await getComparisonEngine().atPrice()),
  );
  // The registered settings leave launch.at and hero.imagePath empty.
  assert.equal(all(document, byTag('velskins-countdown')).length, 0);
  assert.equal(all(document, byTag('img')).length, 0);
  for (const value of mockUpValues)
    assert.ok(
      !body.slice(hero, heroEnd).includes(value),
      `no mock-up value ${value}`,
    );
});

test('the rendered landing uses the configured comparison default price', async (t) => {
  await ensureAppBuild();
  const settings = {
    ...campaign,
    comparison: { ...campaign.comparison, defaultPriceMinor: '31415' },
  };
  const root = await campaignRoot(t, settings);
  await symlink(
    fileURLToPath(new URL('../dist', import.meta.url)),
    join(root, 'dist'),
  );
  await symlink(
    fileURLToPath(new URL('../config/comparison.json', import.meta.url)),
    join(root, 'config/comparison.json'),
  );
  const { body } = await renderLanding({ root, flags: referralOn });
  const hero = sliceOf(body, '<section class="landing-hero"', '</section>');
  const engine = createComparisonEngine({
    settings: campaignSettingsSchema.parse(settings),
    marketplaces: [],
  });
  assert.deepEqual(
    keepRows(parseDocument(hero)),
    expectedRows(await engine.atPrice(31415n)),
  );
});

// E5-18: with payout.figures off no figure that lands in the bank shows.

// Every amount or share that lands in the bank at the default price and at
// each preset, as the receipt and the comparison format them.
async function bankFigures(engine) {
  const euro = (minor) =>
    `€${(minor / 100n).toLocaleString('en')}.${String(minor % 100n).padStart(2, '0')}`;
  const results = [await engine.atPrice(), ...(await engine.presets())];
  return [
    ...new Set(
      results.flatMap(({ velskins }) => [
        euro(velskins.netMinor),
        euro(velskins.landedMinor),
        `${Number((velskins.landedMinor * 10000n) / velskins.listPriceMinor) / 100}%`,
      ]),
    ),
  ];
}

test('E5-18: payout.figures off, the hero renders without the card and its panel, and the text column stays', async (t) => {
  const { render } = await heroRenderer(t);
  const on = await render();
  const off = await render({ payoutFigures: false });
  assert.equal(all(on, byClass('landing-hero__panel')).length, 1);
  assert.equal(all(off, byClass('landing-hero__panel')).length, 0);
  assert.equal(all(off, byClass('keep-card')).length, 0);
  assert.deepEqual(keepRows(off), []);
  // The text column is the grid's one child, with the same content.
  const grid = one(off, byClass('landing-hero__grid'));
  assert.deepEqual(
    grid.children
      .filter((node) => node.type === 'tag')
      .map((node) => node.attribs.class.split(/\s+/u)[0]),
    ['landing-hero__copy'],
  );
  assert.equal(
    DomUtils.getOuterHTML(one(off, byClass('landing-hero__copy'))),
    DomUtils.getOuterHTML(one(on, byClass('landing-hero__copy'))),
  );
  const html = DomUtils.getOuterHTML(off);
  for (const figure of await bankFigures(getComparisonEngine()))
    assert.ok(!html.includes(figure), `no bank figure ${figure}`);
  // The fee targets may still show as targets (the ticket's Scope out).
  assert.match(text(one(off, byClass('landing-hero__subline'))), /1\.8%/u);
});

test('E5-18: with the registered defaults the rendered landing shows no payout amount, no card and no #comparison link', async () => {
  await ensureAppBuild();
  const { body } = await renderLanding({
    flags: [
      { key: 'signup.enabled', enabled: true },
      { key: 'referral.enabled', enabled: true },
      // comparison.enabled keeps its meaning and does not bring them back.
      { key: 'comparison.enabled', enabled: true },
    ],
  });
  assert.doesNotMatch(body, /\bkeep-card\b|landing-hero__panel|data-keep-row/u);
  assert.doesNotMatch(body, /id="comparison"/u);
  assert.doesNotMatch(body, /href="\/?#comparison"/u);
  for (const figure of await bankFigures(getComparisonEngine()))
    assert.ok(!body.includes(figure), `no bank figure ${figure}`);
  assert.ok(body.includes('class="landing-hero__copy"'));
});
