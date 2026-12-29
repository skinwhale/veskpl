import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import test from 'node:test';

import {
  captureUtm,
  carriedLinkQuery,
  carryLink,
  hasCarriedRef,
  isCapturePage,
  createReferralCaptureService,
  referralCaptureTtlMs,
  referralPrefill,
  submittedReferral,
} from '../src/server/referral/capture.ts';

const secret = 'referral-capture-test-secret';

test('a server-captured referral and UTM envelope verifies until its 24-hour expiry', () => {
  let now = new Date('2026-09-11T12:00:00.000Z');
  const service = createReferralCaptureService(secret, { clock: () => now });
  const capture = service.capture(
    new URL(
      'https://valstara.test/?ref=ABCDEF123456&utm_source=launch&utm_campaign=autumn',
    ),
  );
  const signed = service.signRef(capture);

  assert.deepEqual(service.verifyRef(signed), {
    ref: 'ABCDEF123456',
    utm: { campaign: 'autumn', source: 'launch' },
  });
  now = new Date(now.getTime() + referralCaptureTtlMs + 1);
  assert.equal(service.verifyRef(signed), null);
});

test('the original referral input can veto an untouched prefill but cannot authenticate it', () => {
  const form = new FormData();
  form.set('referral_code', ' maya ');
  form.set('referral_prefill', 'MAYA');
  assert.deepEqual(submittedReferral(form, null), {
    code: null,
    method: 'link',
  });
  assert.deepEqual(submittedReferral(form, { ref: 'MAYA', utm: null }), {
    code: 'MAYA',
    method: 'link',
  });
  form.set('referral_prefill', 'OTHER');
  assert.deepEqual(submittedReferral(form, { ref: 'MAYA', utm: null }), {
    code: 'MAYA',
    method: 'link',
  });
  form.set('referral_code', ' Brand123 ');
  assert.deepEqual(submittedReferral(form, { ref: 'MAYA', utm: null }), {
    code: 'BRAND123',
    method: 'code',
  });
  form.delete('referral_prefill');
  assert.deepEqual(submittedReferral(form, null), {
    code: null,
    method: 'link',
  });
  assert.equal(referralPrefill('aBcD1234'), 'ABCD1234');
  assert.equal(referralPrefill('MAYA"><input'), '');
  assert.equal(referralPrefill('a'.repeat(17)), '');
});

test('tampered, absent, and forged fields return null rather than throwing', () => {
  const service = createReferralCaptureService(secret);
  const signed = service.signRef({ ref: 'ABCDEF123456', utm: null });
  assert.equal(service.verifyRef(`${signed}x`), null);
  assert.equal(service.verifyRef(null), null);
  const forged = createReferralCaptureService(
    'public-information-only',
  ).signRef({
    ref: 'FORGED123456',
    utm: null,
  });
  assert.equal(service.verifyRef(forged), null);
});

test('UTM capture drops unknown, empty, control-character, and oversized values', () => {
  const params = new URLSearchParams({
    utm_source: '  newsletter  ',
    utm_medium: '',
    utm_campaign: `bad\nvalue`,
    utm_content: 'x'.repeat(129),
    utm_term: 'needle',
    utm_unknown: 'ignored',
  });
  assert.deepEqual(captureUtm(params), {
    source: 'newsletter',
    term: 'needle',
  });
});

test('UTM capture drops later values that would exceed the 512-byte serialized cap', () => {
  const params = new URLSearchParams({
    utm_source: 's'.repeat(128),
    utm_medium: 'm'.repeat(128),
    utm_campaign: 'c'.repeat(128),
    utm_content: 'x'.repeat(128),
    utm_term: 't'.repeat(128),
  });
  const utm = captureUtm(params);
  assert.ok(utm !== null);
  assert.ok(Buffer.byteLength(JSON.stringify(utm), 'utf8') <= 512);
  assert.equal(utm.term, undefined);
});

// E4-15: an invite code survives moving between pages.

test('E4-15: only a ref in the registry format is carried, with the accepted utm values and nothing else', () => {
  assert.equal(
    carriedLinkQuery(
      new URLSearchParams(
        'ref=abcdefghjkmn&utm_source=news letter&utm_medium=&utm_unknown=x&other=y',
      ),
    ),
    'ref=abcdefghjkmn&utm_source=news+letter',
  );
  assert.equal(
    carriedLinkQuery(new URLSearchParams('ref=PQRSTUVWXYZ2')),
    'ref=PQRSTUVWXYZ2',
  );
  // Outside the registry format (ADR-005): too short, an excluded character
  // (0, 1, I, O), too long, markup, empty or missing. Nothing is carried,
  // the utm values neither.
  for (const query of [
    'ref=ABCDE&utm_source=a',
    'ref=ABCDEF123456&utm_source=a',
    'ref=ABCDEFGHIJKL',
    'ref=ABCDEFGHJKMNPQRST',
    'ref=ABCDEF%22%3E%3Cx&utm_source=a',
    'ref=&utm_source=a',
    'utm_source=a',
    '',
  ]) {
    const params = new URLSearchParams(query);
    assert.equal(hasCarriedRef(params), false, query);
    assert.equal(carriedLinkQuery(params), '', query);
  }
  // The values are URL-encoded: an attribute needs only its `&` escaped.
  assert.equal(
    carriedLinkQuery(
      new URLSearchParams('ref=ABCDEFGHJKMN&utm_campaign=a"b<c>\'d#e'),
    ),
    'ref=ABCDEFGHJKMN&utm_campaign=a%22b%3Cc%3E%27d%23e',
  );
});

test('E4-15: a link to a public page carries the query; any other link stays as it is', () => {
  const query = 'ref=ABCDEFGHJKMN&utm_source=a';
  for (const [href, expected] of [
    ['/', `/?${query}`],
    ['/#join', `/?${query}#join`],
    ['/partners', `/partners?${query}`],
    ['/partners/', `/partners/?${query}`],
    ['/partners/apply?kind=creator', `/partners/apply?kind=creator&${query}`],
    ['/leaderboard', `/leaderboard?${query}`],
    ['/privacy', `/privacy?${query}`],
    ['/terms', `/terms?${query}`],
    ['/giveaway/rules', `/giveaway/rules?${query}`],
    ['/giveaway/rules/v-20270101-r1', `/giveaway/rules/v-20270101-r1?${query}`],
    ['/giveaway/draw', `/giveaway/draw?${query}`],
    // Within the page, another site, or a page that takes no part.
    ['#join', '#join'],
    ['https://velskins.com/partners', 'https://velskins.com/partners'],
    ['//example.com/', '//example.com/'],
    ['mailto:hello@example.com', 'mailto:hello@example.com'],
    ['/me', '/me'],
    ['/me#me-steam-title', '/me#me-steam-title'],
    ['/verify', '/verify'],
    ['/dsr', '/dsr'],
    ['/dsr?operation=export', '/dsr?operation=export'],
    ['/unsubscribe', '/unsubscribe'],
    ['/giveaway/award', '/giveaway/award'],
    ['/partners/signup', '/partners/signup'],
    ['/partners/dashboard', '/partners/dashboard'],
    ['/auth/steam/start', '/auth/steam/start'],
    ['/api/leaderboard', '/api/leaderboard'],
    ['/favicon.svg', '/favicon.svg'],
  ] as const)
    assert.equal(carryLink(href, query), expected, href);
  // With nothing to carry, every link stays as it is.
  assert.equal(carryLink('/partners', ''), '/partners');
});

test('E4-15: every page file is either a page that carries the code or one the ticket leaves out', async () => {
  // Scope out: /me, admin, the partner dashboard and the e-mail token pages
  // (docs/security/threat-model.md, reverse-proxy logs); the prerendered
  // error pages are built without a request (E5-01 item 10).
  const leftOut = new Set([
    '/me',
    '/verify',
    '/dsr',
    '/unsubscribe',
    '/giveaway/award',
    '/partners/signup',
    '/partners/dashboard',
    '/404',
    '/500',
  ]);
  const root = new URL('../src/pages/', import.meta.url);
  const files = (await readdir(root, { recursive: true })).filter((file) =>
    file.endsWith('.astro'),
  );
  assert.ok(files.length > 10);
  for (const file of files) {
    const route =
      `/${file.replace(/\.astro$/u, '').replace(/(^|\/)index$/u, '')}`
        .replace(/\[[^\]]+\]$/u, 'v-20270101-r1')
        .replace(/\/$/u, '');
    const path = route === '' ? '/' : route;
    assert.equal(isCapturePage(path), !leftOut.has(path), path);
  }
});
