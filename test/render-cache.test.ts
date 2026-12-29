import assert from 'node:assert/strict';
import test, { before } from 'node:test';

import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { landingFlagGeneration } from '../src/server/cache/landing.ts';
import {
  createRenderCache,
  landingReferralField,
  renderCacheMaxEntries,
  serveCachedRender,
  type RenderCacheLocals,
} from '../src/server/cache/render.ts';
import {
  campaignFlagKeys,
  campaignFlagRegistry,
} from '../src/server/flags/registry.ts';
import type { Flag } from '../src/server/flags/types.ts';
import {
  createReferralCaptureService,
  forwardedCaptureInputs,
  referralPrefill,
} from '../src/server/referral/capture.ts';
import { renderLanding } from './helpers/landing-render.mjs';

// QA gate 7 (G7-1-I4), founder decision 2026-11-14 on E11-01: the origin
// render cache for referral-link landings and the /leaderboard page.

const secret = 'landing-rendered-page-referral-secret';
const at = new Date('2026-11-14T09:00:00.000Z');
// The code defaults with referral and the leaderboard switched on: their code
// defaults are off (E4-05, E4-12), and these cases exercise the referral
// field and the leaderboard kill switch.
const switchedOn: readonly Flag['key'][] = [
  'referral.enabled',
  'leaderboard.public',
  // E5-18: the existing cases run with the payout figures on.
  'payout.figures',
];
const defaults: readonly Flag[] = campaignFlagKeys.map((key) => ({
  enabled: switchedOn.includes(key) ? true : campaignFlagRegistry[key],
  key,
}));
const referralOn: readonly Flag[] = [
  { key: 'referral.enabled', enabled: true },
];
interface RenderedPage {
  readonly body: string;
  readonly cacheControl: string | null;
  readonly flagGeneration: string | null;
  readonly setCookie: string | null;
  readonly vary: string | null;
}

/** The helper returns one page for one path and an array for several. */
async function renderPages(options: {
  readonly paths: readonly string[];
  readonly flags?: readonly Pick<Flag, 'key' | 'enabled'>[];
}): Promise<readonly RenderedPage[]> {
  // The JS helper's inferred option types read `flags` as `never[]`.
  return (await renderLanding(
    options as Parameters<typeof renderLanding>[0],
  )) as RenderedPage[];
}

const fieldPattern =
  /name="referral_capture"\s+type="hidden"\s+value="([^"]+)"/u;

function withFlag(
  flags: readonly Flag[],
  key: Flag['key'],
  enabled: boolean,
): readonly Flag[] {
  return flags.map((flag) => (flag.key === key ? { ...flag, enabled } : flag));
}

/**
 * A stand-in for the Astro page: it reads the same flags, signs the same
 * field, reports both through locals and counts its renders.
 */
function fakeSite(
  initialFlags: readonly Flag[],
  includePrefill = false,
  clock = () => at,
) {
  let flags = initialFlags;
  let tick = 0;
  // Each signature gets a later issue time, as each real request would.
  const referral = createReferralCaptureService(secret, {
    clock: () => new Date(at.getTime() + (tick += 1_000)),
  });
  const cache = createRenderCache();
  let renders = 0;
  async function request(path: string) {
    const url = new URL(path, 'https://velskins.com');
    const locals: RenderCacheLocals = {};
    return serveCachedRender(
      { method: 'GET', url, locals },
      async () => {
        renders += 1;
        const field = landingReferralField(referral, url, flags);
        const prefill = includePrefill
          ? referralPrefill(url.searchParams.get('ref'))
          : undefined;
        locals.renderCache = {
          generation: landingFlagGeneration(flags),
          field,
          ...(prefill === undefined ? {} : { prefill }),
        };
        const leaderboard = flags.find(
          (flag) => flag.key === 'leaderboard.public',
        )?.enabled;
        const payout = flags.find(
          (flag) => flag.key === 'payout.figures',
        )?.enabled;
        return new Response(
          `<main data-path="${url.pathname}" data-render="${renders}" data-leaderboard="${String(leaderboard)}" data-payout="${String(payout)}">${
            field === null
              ? ''
              : `<input name="referral_capture" type="hidden" value="${field}" />`
          }${
            prefill === undefined
              ? ''
              : `<input name="referral_code" value="${prefill}"><input name="referral_prefill" value="${prefill}">`
          }</main>`,
          {
            headers: {
              'Cache-Control': 'private, no-store',
              'Content-Type': 'text/html',
            },
          },
        );
      },
      { cache, clock, flags: async () => flags, referral },
    );
  }
  return {
    cache,
    request,
    referral,
    get renders() {
      return renders;
    },
    setFlags(next: readonly Flag[]) {
      flags = next;
    },
  };
}

before(async () => {
  await ensureAppBuild();
});

test('a cached and an uncached render are identical apart from the signed field', async () => {
  // A fresh server: each path's first request renders, the repeat is served
  // from the cache. Headers and body must match byte for byte once the
  // signed field is set aside.
  const paths = [
    '/?ref=ABCDEFGHJKMN&utm_source=newsletter',
    '/?ref=ABCDEFGHJKMN&utm_source=newsletter',
    '/',
    '/',
    '/leaderboard',
    '/leaderboard',
  ];
  // The referral landings render with referral on. The plain pages keep the
  // code defaults, under which the landing is publicly cacheable.
  const responses = [
    ...(await renderPages({ paths: paths.slice(0, 2), flags: referralOn })),
    ...(await renderPages({ paths: paths.slice(2) })),
  ];
  for (let index = 0; index < paths.length; index += 2) {
    const uncached = responses[index];
    const cached = responses[index + 1];
    assert.ok(uncached && cached);
    const strip = (body: string) =>
      body.replaceAll(
        new RegExp(fieldPattern, 'gu'),
        'name="referral_capture" type="hidden"',
      );
    assert.equal(
      strip(cached.body),
      strip(uncached.body),
      `${paths[index]} differs beyond the signed field`,
    );
    assert.equal(cached.cacheControl, uncached.cacheControl);
    assert.equal(cached.vary, uncached.vary);
    assert.equal(cached.flagGeneration, uncached.flagGeneration);
    assert.equal(cached.setCookie, null);
  }
  const [referred, referredAgain, plain, , page] = responses;
  assert.ok(referred && referredAgain && plain && page);
  const first = fieldPattern.exec(referred.body)?.[1];
  const second = fieldPattern.exec(referredAgain.body)?.[1];
  assert.ok(first && second, 'both referral landings carry the field');
  // Every Steam form on the landing carries the same field, in a fresh render
  // and in a cached one: the header's two (the bar and the menu, E5-01 item 3),
  // the hero's (E5-02 founder decision 2), the join block's two, the one
  // after the hero and the closing one, and the referral card's signed-out
  // Steam form (E5-08, named rewrite D-247).
  for (const { body } of [referred, referredAgain]) {
    const fields = [...body.matchAll(new RegExp(fieldPattern, 'gu'))].map(
      ([, field]) => field,
    );
    assert.equal(fields.length, 6);
    assert.equal(new Set(fields).size, 1);
  }
  const verifier = createReferralCaptureService(secret);
  for (const field of [first, second])
    assert.deepEqual(verifier.verifyRef(field), {
      ref: 'ABCDEFGHJKMN',
      utm: { source: 'newsletter' },
    });
  // The headers stay exactly as E12-05 set them.
  assert.equal(referred.cacheControl, 'private, no-store');
  assert.equal(plain.cacheControl, 'public, max-age=0, s-maxage=10');
  assert.equal(page.cacheControl, 'private, no-store');
  assert.doesNotMatch(plain.body, /name="referral_capture"/u);
});

test('requests with different codes each get their own valid field', async () => {
  const site = fakeSite(defaults);
  const codes = ['ABCDEFGHJKMN', 'PQRSTUVWXYZ2', 'ABCDEFGHJKM3'];
  const fields: string[] = [];
  for (const code of codes) {
    const response = await site.request(`/?ref=${code}&utm_campaign=${code}`);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const field = fieldPattern.exec(await response.text())?.[1];
    assert.ok(field, code);
    fields.push(field);
  }
  assert.equal(site.renders, 1, 'one render serves every referral code');
  assert.equal(new Set(fields).size, codes.length);
  codes.forEach((code, index) =>
    assert.deepEqual(site.referral.verifyRef(fields[index] ?? null), {
      ref: code,
      utm: { campaign: code },
    }),
  );

  // Rendered end to end too: two codes from one server, each verifying.
  const responses = await renderPages({
    paths: ['/?ref=ABCDEFGHJKMN', '/?ref=PQRSTUVWXYZ2'],
    flags: referralOn,
  });
  const verifier = createReferralCaptureService(secret);
  assert.deepEqual(
    verifier.verifyRef(
      fieldPattern.exec(responses[0]?.body ?? '')?.[1] ?? null,
    ),
    { ref: 'ABCDEFGHJKMN', utm: null },
  );
  assert.deepEqual(
    verifier.verifyRef(
      fieldPattern.exec(responses[1]?.body ?? '')?.[1] ?? null,
    ),
    { ref: 'PQRSTUVWXYZ2', utm: null },
  );
});

test('one cached hero render binds both signup prefills to the current signed request', async () => {
  const site = fakeSite(defaults, true);
  for (const [ref, expected] of [
    ['MAYA', 'MAYA'],
    ['2ndcode', '2NDCODE'],
    ['bad-ref', ''],
  ]) {
    const response = await site.request(`/?ref=${ref}`);
    const body = await response.text();
    assert.match(
      body,
      new RegExp(`name="referral_code" value="${expected}"`, 'u'),
    );
    assert.match(
      body,
      new RegExp(`name="referral_prefill" value="${expected}"`, 'u'),
    );
    assert.deepEqual(
      site.referral.verifyRef(fieldPattern.exec(body)?.[1] ?? null),
      {
        ref,
        utm: null,
      },
    );
  }
  assert.equal(site.renders, 1);
  assert.doesNotMatch(
    site.cache
      .get(`landing|field|ref|${landingFlagGeneration(defaults)}`)
      ?.parts.join('') ?? '',
    /MAYA|2NDCODE/u,
  );
});

// QA gate 7 run 2: the cache replays every stored response header, and the
// test above uses codes of equal length. A cache hit whose field is shorter or
// longer than the stored render's must still arrive complete, so a framing
// header carried over from the first render (Content-Length) cannot truncate
// or stall it.
test('a cache hit whose signed field differs in length arrives complete', async () => {
  const longCode = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const paths = [
    '/?ref=A',
    `/?ref=${longCode}&utm_source=a-much-longer-utm-source`,
    '/?ref=AB',
  ];
  const responses = await renderPages({ paths, flags: referralOn });
  const verifier = createReferralCaptureService(secret);
  const expected = [
    { ref: 'A', utm: null },
    { ref: longCode, utm: { source: 'a-much-longer-utm-source' } },
    { ref: 'AB', utm: null },
  ];
  const fields = responses.map((response, index) => {
    assert.match(
      response.body.trimEnd(),
      /<\/html>$/u,
      `${paths[index]} arrived complete`,
    );
    const field = fieldPattern.exec(response.body)?.[1] ?? null;
    assert.deepEqual(verifier.verifyRef(field), expected[index]);
    return field ?? '';
  });
  // The second and third requests are cache hits on the first one's render.
  assert.ok(
    new Set(fields.map((field) => field.length)).size === fields.length,
    'the three signed fields differ in length',
  );
});

test('a flag change re-renders', async () => {
  const site = fakeSite(defaults);
  const enabledBody = await (await site.request('/leaderboard')).text();
  await site.request('/leaderboard');
  assert.equal(site.renders, 1);
  assert.match(enabledBody, /data-leaderboard="true"/u);

  // The kill switch: a new generation renders afresh, never the old body.
  site.setFlags(withFlag(defaults, 'leaderboard.public', false));
  const disabled = await (await site.request('/leaderboard')).text();
  assert.equal(site.renders, 2);
  assert.match(disabled, /data-leaderboard="false"/u);
  await site.request('/leaderboard');
  assert.equal(site.renders, 2);

  // referral.enabled off: the landing drops the field, under its own key.
  await site.request('/?ref=ABCDEFGHJKMN');
  assert.equal(site.renders, 3);
  site.setFlags(
    withFlag(
      withFlag(defaults, 'leaderboard.public', false),
      'referral.enabled',
      false,
    ),
  );
  const unreferred = await (await site.request('/?ref=ABCDEFGHJKMN')).text();
  assert.equal(site.renders, 4);
  assert.doesNotMatch(unreferred, /referral_capture/u);

  // Back to the first state: its stored body serves again.
  site.setFlags(defaults);
  assert.equal(await (await site.request('/leaderboard')).text(), enabledBody);
  assert.equal(site.renders, 4);
});

// E5-18: the page cache separates the payout.figures states. A flip renders
// afresh under its own key, never the other state's body, and flipping back
// serves the first state's stored body again.
test('E5-18: payout.figures on and off are cached apart', async () => {
  const site = fakeSite(defaults);
  const on = await (await site.request('/?ref=ABCDEFGHJKMN')).text();
  assert.match(on, /data-payout="true"/u);
  site.setFlags(withFlag(defaults, 'payout.figures', false));
  const off = await (await site.request('/?ref=ABCDEFGHJKMN')).text();
  assert.equal(site.renders, 2);
  assert.match(off, /data-payout="false"/u);
  await site.request('/?ref=ABCDEFGHJKMN');
  assert.equal(site.renders, 2);
  site.setFlags(defaults);
  const again = await (await site.request('/?ref=ABCDEFGHJKMN')).text();
  assert.equal(site.renders, 2);
  assert.match(again, /data-payout="true"/u);
  assert.notEqual(
    landingFlagGeneration(defaults),
    landingFlagGeneration(withFlag(defaults, 'payout.figures', false)),
  );
});

test('E5-18: the rendered landing caches its card and comparison only in the payout.figures on state', async () => {
  const paths = ['/?ref=ABCDEFGHJKMN', '/?ref=ABCDEFGHJKMN'];
  const on = await renderPages({
    paths,
    flags: [...referralOn, { key: 'payout.figures', enabled: true }],
  });
  const off = await renderPages({ paths, flags: referralOn });
  const shows = (body: string) => ({
    card: /\bkeep-card\b/u.test(body),
    comparison: /\bid="comparison"/u.test(body),
    fees: /href="#comparison"/u.test(body),
  });
  for (const page of on)
    assert.deepEqual(shows(page.body), {
      card: true,
      comparison: true,
      fees: true,
    });
  for (const page of off)
    assert.deepEqual(shows(page.body), {
      card: false,
      comparison: false,
      fees: false,
    });
  assert.notEqual(on[0]?.flagGeneration, off[0]?.flagGeneration);
  assert.equal(on[1]?.flagGeneration, on[0]?.flagGeneration);
  assert.equal(off[1]?.flagGeneration, off[0]?.flagGeneration);
});

test('the cache does not grow with referral codes', async () => {
  const site = fakeSite(defaults);
  for (let index = 0; index < 500; index += 1) {
    const code = `CODE${String(index).padStart(8, '0')}`;
    await site.request(`/?ref=${code}&utm_content=${code}`);
  }
  await site.request('/');
  await site.request('/?ref=');
  await site.request('/?utm_source=newsletter');
  await site.request('/leaderboard');
  assert.equal(site.renders, 5);
  assert.equal(site.cache.size, 5);

  // Many flag generations still stay inside the fixed bound.
  for (const key of campaignFlagKeys) {
    for (const enabled of [true, false]) {
      site.setFlags(withFlag(defaults, key, enabled));
      await site.request('/?ref=ABCDEFGHJKMN');
      await site.request('/leaderboard');
    }
  }
  assert.ok(site.cache.size <= renderCacheMaxEntries);
});

test('comparison parameters pass through a warmed landing cache and never enter it', async () => {
  const site = fakeSite(withFlag(defaults, 'comparison.enabled', true));
  const warm = await (await site.request('/')).text();
  for (const key of ['price', 'competitor', 'shown']) {
    const path = `/?${key}=`;
    const first = await (await site.request(path)).text();
    assert.notEqual(first, warm, key);
    assert.notEqual(await (await site.request(path)).text(), first, key);
  }
  assert.equal(await (await site.request('/')).text(), warm);
  assert.equal(site.cache.size, 1);
  assert.equal(site.renders, 7);
});

test('the comparison-enabled landing cache rolls over at UTC midnight', async () => {
  let now = new Date('2026-12-26T23:59:59Z');
  const site = fakeSite(
    withFlag(defaults, 'comparison.enabled', true),
    false,
    () => now,
  );
  const before = await (await site.request('/')).text();
  assert.equal(await (await site.request('/')).text(), before);
  now = new Date('2026-12-27T00:00:00Z');
  const after = await (await site.request('/')).text();
  assert.notEqual(after, before);
  assert.equal(await (await site.request('/')).text(), after);
  assert.equal(site.renders, 2);
});

test('with comparison off, the original landing key and hits survive UTC midnight', async () => {
  let now = new Date('2026-12-26T23:59:59Z');
  const site = fakeSite(defaults, false, () => now);
  const before = await (await site.request('/')).text();
  const originalKey = `landing|plain|no-ref|${landingFlagGeneration(defaults)}`;
  assert.ok(site.cache.get(originalKey));
  now = new Date('2026-12-27T00:00:00Z');
  assert.equal(await (await site.request('/')).text(), before);
  assert.equal(site.renders, 1);
});

// GATE-3 run 2 (pass 7): R1-B1 binds the comparison forms' carried `ref` and
// `utm_*` inputs per request. This proves the landing that carries them is
// still stored and served from the cache, each request with its own inputs
// and none of an earlier visitor's, instead of every such landing silently
// rendering afresh because the store refused it.
test('GATE-3 run 2: a landing whose comparison forms carry ref and utm is cached once and binds each request its own', async () => {
  const flags = withFlag(defaults, 'comparison.enabled', true);
  const referral = createReferralCaptureService(secret, { clock: () => at });
  const cache = createRenderCache();
  let renders = 0;
  async function request(path: string) {
    const url = new URL(path, 'https://velskins.com');
    const locals: RenderCacheLocals = {};
    const response = await serveCachedRender(
      { method: 'GET', url, locals },
      async () => {
        renders += 1;
        const field = landingReferralField(referral, url, flags);
        locals.renderCache = {
          generation: landingFlagGeneration(flags),
          field,
        };
        // As comparison.astro renders it: the same markup in both forms.
        const carried = forwardedCaptureInputs(url.searchParams);
        return new Response(
          `<main>${
            field === null
              ? ''
              : `<input name="referral_capture" type="hidden" value="${field}" />`
          }<form method="get" action="/#comparison">${carried}<input type="hidden" name="shown" value="300"></form><form method="get" action="/#comparison">${carried}<input type="hidden" name="shown" value="300"></form></main>`,
          {
            headers: {
              'Cache-Control': 'private, no-store',
              'Content-Type': 'text/html',
            },
          },
        );
      },
      { cache, clock: () => at, flags: async () => flags, referral },
    );
    const body = await response.text();
    return [
      ...body.matchAll(
        /<input type="hidden" name="(ref|utm_[a-z]+)" value="([^"]*)">/gu,
      ),
    ].map(([, name, value]) => `${name}=${value}`);
  }

  const cases: readonly (readonly [string, readonly string[], number])[] = [
    [
      '/?ref=ABCDEFGHJKMN&utm_source=alpha',
      ['ref=ABCDEFGHJKMN', 'utm_source=alpha'],
      1,
    ],
    [
      '/?ref=PQRSTUVWXYZ2&utm_source=beta&utm_campaign=b%22%3E',
      ['ref=PQRSTUVWXYZ2', 'utm_source=beta', 'utm_campaign=b&quot;&gt;'],
      1,
    ],
    ['/?ref=ABCDEFGHJKMN', ['ref=ABCDEFGHJKMN'], 1],
    // A ref outside the carried shape: same `ref` key, nothing carried.
    ['/?ref=not-a-code', [], 1],
    ['/?utm_source=gamma', ['utm_source=gamma'], 2],
    ['/?utm_medium=delta', ['utm_medium=delta'], 2],
  ];
  for (const [path, expected, rendersAfter] of cases) {
    const carried = await request(path);
    assert.deepEqual(carried, [...expected, ...expected], path);
    assert.equal(renders, rendersAfter, `${path} is served from the cache`);
  }
  // The stored bodies hold a slot, never a visitor's values.
  const day = at.toISOString().slice(0, 10);
  const generation = landingFlagGeneration(flags);
  for (const key of [
    ['landing', 'field', 'ref', generation, day].join('|'),
    ['landing', 'field', 'no-ref', generation, day].join('|'),
  ]) {
    const entry = cache.get(key);
    assert.ok(entry, key);
    const stored = entry.parts.join('');
    for (const value of [
      'ABCDEFGHJKMN',
      'PQRSTUVWXYZ2',
      'alpha',
      'beta',
      'gamma',
      'delta',
    ])
      assert.ok(!stored.includes(value), `${key} stores ${value}`);
  }
});
