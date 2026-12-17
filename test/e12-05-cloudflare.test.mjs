import assert from 'node:assert/strict';
import test from 'node:test';

process.env.CLOUDFLARE_ZONE_NAME = 'velskins.test';
process.env.SITE_ORIGIN = 'https://velskins.test';

const {
  browserHeaders,
  cacheableControl,
  classifyDirectAttempt,
  pricePageKinds,
} = await import('../infra/cloudflare/assert-edge.mjs');
const { hostOf, pageFindings } =
  await import('../infra/cloudflare/assert-live-privacy.mjs');
const {
  cacheRule,
  rulePhases,
  signupRateLimitRule,
  describeRecord,
  planPhase,
  wwwRedirectRule,
  zoneSettings,
} = await import('../infra/cloudflare/zone.mjs');

// E12-05: the decisions the Cloudflare scripts make. The live runs against
// the zone and the site are the ticket's tests (docs/testing/e12-05-cloudflare.md);
// these prove the scripts would notice a broken zone.

const policy = {
  turnstileHost: 'challenges.cloudflare.com',
  turnstileKey: 'cf.turnstile.u',
  themeKey: 'valstara-theme',
};
const cleanPage = {
  requests: ['https://velskins.test/', 'https://velskins.test/_astro/a.css'],
  setCookies: [],
  cookies: [],
  storage: [],
  protectedForms: 0,
  html: '<html></html>',
};

test('the edge check expects the 10-second edge lifetime the pages send', () => {
  assert.equal(cacheableControl, 'public, max-age=0, s-maxage=10');
});

test('the edge check asks for HTML, as Cloudflare injects its beacon only into HTML requests', () => {
  assert.match(browserHeaders.accept, /^text\/html/u);
});

test('the cache rule makes extensionless HTML follow the origin, with the default key', () => {
  assert.equal(
    cacheRule.expression,
    '(http.host eq "velskins.test" and http.request.uri.path.extension eq "")',
  );
  assert.deepEqual(cacheRule.action_parameters, {
    cache: true,
    edge_ttl: { mode: 'bypass_by_default' },
    browser_ttl: { mode: 'respect_origin' },
  });
  // No custom key: Cloudflare's default holds no country, header or cookie.
  assert.equal('cache_key' in cacheRule.action_parameters, false);
});

test('www redirects permanently to the apex, keeping path and query', () => {
  assert.equal(
    wwwRedirectRule.expression,
    '(http.host eq "www.velskins.test")',
  );
  assert.deepEqual(wwwRedirectRule.action_parameters.from_value, {
    status_code: 301,
    target_url: {
      expression: 'concat("https://velskins.test", http.request.uri.path)',
    },
    preserve_query_string: true,
  });
});

test('the zone settings keep pages unmodified and TLS strict', () => {
  assert.deepEqual(zoneSettings, {
    ssl: 'strict',
    always_use_https: 'on',
    min_tls_version: '1.2',
    browser_cache_ttl: 0,
    email_obfuscation: 'off',
    rocket_loader: 'off',
    always_online: 'off',
    development_mode: 'off',
  });
});

test('a rule phase is kept when identical, replaced when ours differs, and never overwritten when it holds a foreign rule', () => {
  const stored = { ...cacheRule, id: 'abc', version: '3', last_updated: 'x' };
  assert.deepEqual(planPhase([stored], [cacheRule]), { action: 'keep' });
  assert.deepEqual(planPhase([], [cacheRule]), { action: 'replace' });
  // Cloudflare returns stored keys in its own order; that is not a change.
  const reordered = {
    enabled: true,
    action_parameters: {
      edge_ttl: { mode: 'bypass_by_default' },
      cache: true,
      browser_ttl: { mode: 'respect_origin' },
    },
    action: cacheRule.action,
    expression: cacheRule.expression,
    description: cacheRule.description,
  };
  assert.deepEqual(planPhase([reordered], [cacheRule]), { action: 'keep' });
  assert.deepEqual(
    planPhase(
      [{ ...stored, action_parameters: { cache: false } }],
      [cacheRule],
    ),
    { action: 'replace' },
  );
  const foreign = planPhase(
    [{ description: 'founder: cache images', expression: 'true' }],
    [cacheRule],
  );
  assert.equal(foreign.action, 'refuse');
  assert.match(foreign.reason, /founder: cache images/u);
});

test('E12-06: the signup rule blocks one address past five signups in ten seconds, within the Free plan', () => {
  assert.deepEqual(rulePhases.http_ratelimit, [signupRateLimitRule]);
  assert.equal(
    signupRateLimitRule.expression,
    '(http.request.uri.path eq "/api/signup")',
  );
  assert.equal(signupRateLimitRule.action, 'block');
  assert.deepEqual(signupRateLimitRule.ratelimit, {
    characteristics: ['cf.colo.id', 'ip.src'],
    period: 10,
    requests_per_period: 5,
    mitigation_timeout: 10,
  });
  assert.equal(signupRateLimitRule.enabled, true);
});

test('E12-06: a stored rate-limit rule is kept when identical and replaced when its limit differs', () => {
  const stored = {
    id: 'r1',
    version: '1',
    enabled: true,
    ratelimit: {
      mitigation_timeout: 10,
      requests_per_period: 5,
      period: 10,
      characteristics: ['cf.colo.id', 'ip.src'],
    },
    action: 'block',
    expression: signupRateLimitRule.expression,
    description: signupRateLimitRule.description,
  };
  assert.deepEqual(planPhase([stored], [signupRateLimitRule]), {
    action: 'keep',
  });
  assert.deepEqual(
    planPhase(
      [
        {
          ...stored,
          ratelimit: { ...stored.ratelimit, requests_per_period: 50 },
        },
      ],
      [signupRateLimitRule],
    ),
    { action: 'replace' },
  );
});

test('DNS evidence never shows the origin address, and flags an unproxied record that would', () => {
  const origin = '198.51.100.7';
  const proxied = describeRecord(
    { type: 'A', name: 'velskins.test', content: origin, proxied: true },
    [origin],
  );
  assert.deepEqual(proxied, {
    type: 'A',
    name: 'velskins.test',
    proxied: true,
    target: '<origin>',
    exposesOrigin: false,
  });
  const exposed = describeRecord(
    {
      type: 'A',
      name: 'direct.velskins.test',
      content: origin,
      proxied: false,
    },
    [origin],
  );
  assert.equal(exposed.exposesOrigin, true);
  assert.equal(JSON.stringify(exposed).includes(origin), false);
  assert.equal(
    describeRecord(
      {
        type: 'AAAA',
        name: 'www.velskins.test',
        content: '100::',
        proxied: true,
      },
      [origin],
    ).target,
    '100::',
  );
  assert.equal(
    describeRecord(
      {
        type: 'A',
        name: 'x.velskins.test',
        content: '203.0.113.9',
        proxied: false,
      },
      [origin],
    ).target,
    '<other address>',
  );
  assert.equal(
    describeRecord(
      { type: 'TXT', name: 'velskins.test', content: 'v=spf1 -all' },
      [origin],
    ).target,
    'v=spf1 -all',
  );
});

test('only a dropped or refused direct connection counts as an unreachable origin', () => {
  for (const outcome of ['timeout', 'refused', 'unreachable'])
    assert.equal(classifyDirectAttempt(outcome), true, outcome);
  for (const outcome of ['connected', 'error ECONNRESET'])
    assert.equal(classifyDirectAttempt(outcome), false, outcome);
});

test('one route of each price page kind is picked from the sitemaps, English first', () => {
  const kinds = pricePageKinds([
    '/',
    '/de/prices/netflix/germany',
    '/prices',
    '/prices/netflix',
    '/prices/countries/germany',
    '/prices/netflix/germany',
    '/price-index',
    '/price-index/2026-11',
  ]);
  assert.deepEqual(kinds, {
    'prices hub': '/prices',
    'service hub': '/prices/netflix',
    'country hub': '/prices/countries/germany',
    'service × country page': '/prices/netflix/germany',
    'price index': '/price-index',
    'price index month': '/price-index/2026-11',
  });
});

test('a clean page has no privacy findings', () => {
  assert.deepEqual(pageFindings(cleanPage, policy), []);
});

test('the Web Analytics beacon, its endpoint and injected markup are each a finding', () => {
  const findings = pageFindings(
    {
      ...cleanPage,
      requests: [
        'https://static.cloudflareinsights.com/beacon.min.js',
        'https://velskins.test/cdn-cgi/rum?',
        'https://velskins.test/cdn-cgi/scripts/email-decode.min.js',
      ],
      html: '<script src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon="{}"></script>',
    },
    policy,
  );
  assert.deepEqual(findings, [
    'Web Analytics request https://static.cloudflareinsights.com/beacon.min.js',
    'Web Analytics request https://velskins.test/cdn-cgi/rum',
    'first-party Cloudflare path /cdn-cgi/scripts/email-decode.min.js',
    'HTML contains cloudflareinsights',
    'HTML contains data-cf-beacon',
  ]);
});

test('Turnstile is allowed only on a page with a protected form, and any other host never', () => {
  const turnstile = {
    ...cleanPage,
    requests: ['https://challenges.cloudflare.com/turnstile/v0/api.js'],
    storage: [
      {
        method: 'getItem',
        key: 'cf.turnstile.u',
        origin: 'https://challenges.cloudflare.com',
      },
    ],
  };
  assert.deepEqual(
    pageFindings({ ...turnstile, protectedForms: 1 }, policy),
    [],
  );
  assert.deepEqual(pageFindings({ ...turnstile, protectedForms: 0 }, policy), [
    'off-origin request to challenges.cloudflare.com',
    'storage getItem cf.turnstile.u on https://challenges.cloudflare.com',
  ]);
  assert.deepEqual(
    pageFindings(
      {
        ...cleanPage,
        protectedForms: 1,
        requests: ['https://fonts.example.net/a.woff2'],
      },
      policy,
    ),
    ['off-origin request to fonts.example.net'],
  );
});

test('any cookie, Set-Cookie or storage key beyond the theme key is a finding', () => {
  assert.deepEqual(
    pageFindings(
      {
        ...cleanPage,
        setCookies: ['__cf_bm=abc; path=/'],
        cookies: [{ name: 'cf_clearance', domain: '.velskins.test' }],
        storage: [
          {
            method: 'getItem',
            key: 'valstara-theme',
            origin: 'https://velskins.test',
          },
          {
            method: 'setItem',
            key: 'visitor',
            origin: 'https://velskins.test',
          },
        ],
      },
      policy,
    ),
    [
      'Set-Cookie __cf_bm',
      'cookie cf_clearance on .velskins.test',
      'storage setItem visitor on https://velskins.test',
    ],
  );
});

test('an opaque-origin frame neither crashes the check nor passes off a form page', () => {
  assert.equal(hostOf('null'), null);
  assert.equal(
    hostOf('https://challenges.cloudflare.com'),
    'challenges.cloudflare.com',
  );
  const opaque = {
    ...cleanPage,
    storage: [{ method: 'cookie.get', key: null, origin: 'null' }],
  };
  assert.deepEqual(pageFindings({ ...opaque, protectedForms: 0 }, policy), [
    'storage cookie.get (all keys) on null',
  ]);
  assert.deepEqual(pageFindings({ ...opaque, protectedForms: 1 }, policy), []);
});

// Founder decision 2026-12-11 (E12-05, item 5).
test("Turnstile's challenge path passes on a form page when it leaves nothing but cf.turnstile.u behind", () => {
  const challenge = {
    ...cleanPage,
    protectedForms: 1,
    requests: [
      'https://challenges.cloudflare.com/turnstile/v0/api.js',
      'https://brunhild.challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/x',
    ],
    storage: [
      {
        method: 'setItem',
        key: '0.3756',
        origin: 'https://challenges.cloudflare.com',
      },
      {
        method: 'removeItem',
        key: '0.3756',
        origin: 'https://challenges.cloudflare.com',
      },
      {
        method: 'cookie.get',
        key: null,
        origin: 'https://challenges.cloudflare.com',
      },
    ],
    persisted: [
      {
        origin: 'https://challenges.cloudflare.com',
        area: 'local',
        key: 'cf.turnstile.u',
      },
      { origin: 'https://velskins.test', area: 'local', key: 'valstara-theme' },
    ],
  };
  assert.deepEqual(pageFindings(challenge, policy), []);
  assert.deepEqual(
    pageFindings(
      {
        ...challenge,
        persisted: [
          ...challenge.persisted,
          {
            origin: 'https://challenges.cloudflare.com',
            area: 'local',
            key: '0.3756',
          },
        ],
      },
      policy,
    ),
    ['left stored local 0.3756 on https://challenges.cloudflare.com'],
  );
  assert.deepEqual(
    pageFindings(
      { ...challenge, protectedForms: 0, storage: [], persisted: [] },
      policy,
    ),
    [
      'off-origin request to challenges.cloudflare.com',
      'off-origin request to brunhild.challenges.cloudflare.com',
    ],
  );
});

test('a look-alike host is not Turnstile, and the site may leave only its theme key', () => {
  assert.deepEqual(
    pageFindings(
      {
        ...cleanPage,
        protectedForms: 1,
        requests: ['https://evilchallenges.cloudflare.com.example.net/x'],
        persisted: [
          { origin: 'https://velskins.test', area: 'session', key: 'visit' },
        ],
      },
      policy,
    ),
    [
      'off-origin request to evilchallenges.cloudflare.com.example.net',
      'left stored session visit on https://velskins.test',
    ],
  );
});
