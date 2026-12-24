// E12-05: configure and record the Cloudflare zone through the
// API (founder decision 2026-12-11, item 2).
//
//   node infra/cloudflare/zone.mjs status   read every setting and print it
//   node infra/cloudflare/zone.mjs apply    make the ticket's changes, then status
//
// The API token is read from CLOUDFLARE_API_TOKEN_FILE (default
// ~/.config/velskins/cloudflare-api-token), a 0600 file outside the
// repository, and is never printed. `apply` reads the origin's IPv4 address
// from ORIGIN_IPV4; no output ever contains it, because the repository is
// public and the origin must stay hidden behind Cloudflare.
import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import console from 'node:console';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { siteOrigin, wwwName, zoneName } from './config.mjs';

export { wwwName, zoneName };
const apiBase = 'https://api.cloudflare.com/client/v4';
const rulePrefix = 'E12-05:';
// Rules this script writes carry one of these prefixes; any other rule in a
// phase it manages makes it refuse to write that phase.
const ownedPrefixes = Object.freeze([rulePrefix, 'E12-06:']);
// A redirect-only hostname needs a proxied record but no origin: Cloudflare
// documents the IPv6 discard prefix for this, so www traffic never leaves
// Cloudflare.
export const redirectOnlyAddress = '100::';

// Zone settings this ticket sets. Each one either keeps the origin's HTML
// byte for byte (nothing injected) or keeps TLS end to end.
export const zoneSettings = Object.freeze({
  ssl: 'strict',
  always_use_https: 'on',
  min_tls_version: '1.2',
  // 0 = respect the origin's Cache-Control in browsers. Any other value
  // raises a shorter origin max-age, which would turn the landing's
  // max-age=0 into hours in a visitor's browser.
  browser_cache_ttl: 0,
  // Each of these injects a /cdn-cgi script into pages when on.
  email_obfuscation: 'off',
  rocket_loader: 'off',
  // No stale copy is served while the origin is down (D-163, 2026-12-09).
  always_online: 'off',
  // Development mode bypasses the cache the spike plan depends on.
  development_mode: 'off',
});

// Settings recorded as evidence but not changed by this ticket.
export const recordedSettings = Object.freeze([
  'tls_1_3',
  'http3',
  'ipv6',
  'automatic_https_rewrites',
  'security_level',
  'browser_check',
  'server_side_exclude',
  'cache_level',
  '0rtt',
]);

// HTML (any path without an extension) becomes eligible for Cloudflare's
// cache, with the edge lifetime taken from the origin's Cache-Control and no
// caching at all when the origin sends none. The cache key is Cloudflare's
// default (scheme, host, path and query string): no country, no header, no
// cookie. Files with an extension keep Cloudflare's default static caching.
export const cacheRule = Object.freeze({
  description: `${rulePrefix} HTML follows the origin Cache-Control; none means no cache`,
  expression: `(http.host eq "${zoneName}" and http.request.uri.path.extension eq "" and not http.cookie contains "__Host-velskins_session=")`,
  action: 'set_cache_settings',
  action_parameters: {
    cache: true,
    edge_ttl: { mode: 'bypass_by_default' },
    browser_ttl: { mode: 'respect_origin' },
  },
  enabled: true,
});

// Founder decision 2026-12-11, item 4.
export const wwwRedirectRule = Object.freeze({
  description: `${rulePrefix} www to the apex, keeping path and query`,
  expression: `(http.host eq "${wwwName}")`,
  action: 'redirect',
  action_parameters: {
    from_value: {
      status_code: 301,
      target_url: {
        expression: `concat("${siteOrigin}", http.request.uri.path)`,
      },
      preserve_query_string: true,
    },
  },
  enabled: true,
});

// E12-06 (founder decision 2026-12-11): one address may send at most five
// signups in ten seconds, counted at each Cloudflare location; past that it is
// blocked at the edge for ten seconds. The origin already allows only five
// signups per address prefix in fifteen minutes, so this refuses no one the
// origin would accept. It stops a flood from one address before it reaches
// the box, where it would hold the signup waiting room's slots and cost a
// Turnstile check each. The Free plan allows one such rule, counted by
// address and location, with a ten-second period and block time.
export const signupRateLimitRule = Object.freeze({
  description: 'E12-06: at most 5 signups per 10 s from one address',
  expression: '(http.request.uri.path eq "/api/signup")',
  action: 'block',
  ratelimit: {
    characteristics: ['cf.colo.id', 'ip.src'],
    period: 10,
    requests_per_period: 5,
    mitigation_timeout: 10,
  },
  enabled: true,
});

export const rulePhases = Object.freeze({
  http_request_cache_settings: [cacheRule],
  http_request_dynamic_redirect: [wwwRedirectRule],
  http_ratelimit: [signupRateLimitRule],
});

// Serialises with object keys sorted: Cloudflare returns a stored rule's
// keys in its own order, which must not read as a change.
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonical(value[key])]),
  );
}

// The parts of a rule this ticket owns; Cloudflare adds id, version, ref
// and last_updated, which a comparison ignores.
export function ruleShape(rule) {
  return JSON.stringify(
    canonical({
      description: rule.description,
      expression: rule.expression,
      action: rule.action,
      action_parameters: rule.action_parameters,
      ratelimit: rule.ratelimit,
      enabled: rule.enabled,
    }),
  );
}

// Refuses to replace a phase holding rules this ticket did not write.
export function planPhase(existingRules, desiredRules) {
  const foreign = existingRules.filter(
    (rule) =>
      !ownedPrefixes.some((prefix) =>
        String(rule.description ?? '').startsWith(prefix),
      ),
  );
  if (foreign.length > 0) {
    return {
      action: 'refuse',
      reason: `holds ${foreign.length} rule(s) not written by this script: ${foreign
        .map((rule) => JSON.stringify(rule.description ?? rule.expression))
        .join(', ')}`,
    };
  }
  const same =
    existingRules.length === desiredRules.length &&
    existingRules.every(
      (rule, index) => ruleShape(rule) === ruleShape(desiredRules[index]),
    );
  return same ? { action: 'keep' } : { action: 'replace' };
}

// What a DNS record shows in evidence: never the address of an A or AAAA
// record, only whether it is the origin, the redirect-only address, or other.
export function describeRecord(record, originAddresses) {
  const isAddress = record.type === 'A' || record.type === 'AAAA';
  let target = record.content;
  if (isAddress) {
    if (originAddresses.includes(record.content)) target = '<origin>';
    else if (record.content === redirectOnlyAddress)
      target = redirectOnlyAddress;
    else target = '<other address>';
  }
  return {
    type: record.type,
    name: record.name,
    proxied: record.proxied ?? false,
    target,
    // An unproxied record pointing at the origin publishes its address.
    exposesOrigin:
      isAddress &&
      originAddresses.includes(record.content) &&
      record.proxied !== true,
  };
}

async function readToken() {
  const path =
    process.env.CLOUDFLARE_API_TOKEN_FILE ??
    join(homedir(), '.config/velskins/cloudflare-api-token');
  const info = await stat(path).catch(() => undefined);
  if (info === undefined) throw new Error(`No API token file at ${path}`);
  if ((info.mode & 0o077) !== 0)
    throw new Error(`${path} must be readable by its owner only (chmod 600)`);
  const token = (await readFile(path, 'utf8')).trim();
  if (token === '') throw new Error(`${path} is empty`);
  return token;
}

function client(token) {
  return async function call(method, path, body) {
    const response = await globalThis.fetch(`${apiBase}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await response.json().catch(() => ({}));
    return {
      status: response.status,
      ok: response.ok && json.success !== false,
      result: json.result,
      errors: (json.errors ?? []).map(
        (error) => `${error.code} ${error.message}`,
      ),
    };
  };
}

function must(response, what) {
  if (!response.ok)
    throw new Error(
      `${what}: HTTP ${response.status} ${response.errors.join('; ')}`,
    );
  return response.result;
}

async function readPhase(call, zoneId, phase) {
  const response = await call(
    'GET',
    `/zones/${zoneId}/rulesets/phases/${phase}/entrypoint`,
  );
  if (response.status === 404) return [];
  return must(response, `read ${phase}`).rules ?? [];
}

async function apply(call, zone) {
  const changes = [];
  const originIpv4 = process.env.ORIGIN_IPV4;
  if (!originIpv4 || !/^\d{1,3}(?:\.\d{1,3}){3}$/u.test(originIpv4))
    throw new Error('apply needs ORIGIN_IPV4, the origin IPv4 address');

  // Rules first, so the record that makes the site public is added last.
  for (const [phase, desired] of Object.entries(rulePhases)) {
    const plan = planPhase(await readPhase(call, zone.id, phase), desired);
    if (plan.action === 'refuse') throw new Error(`${phase} ${plan.reason}`);
    if (plan.action === 'replace') {
      must(
        await call(
          'PUT',
          `/zones/${zone.id}/rulesets/phases/${phase}/entrypoint`,
          {
            rules: desired,
          },
        ),
        `write ${phase}`,
      );
      changes.push(`${phase}: written`);
    }
  }

  const current = Object.fromEntries(
    must(await call('GET', `/zones/${zone.id}/settings`), 'read settings').map(
      (setting) => [setting.id, setting.value],
    ),
  );
  const items = Object.entries(zoneSettings)
    .filter(([id, value]) => current[id] !== value)
    .map(([id, value]) => ({ id, value }));
  if (items.length > 0) {
    must(
      await call('PATCH', `/zones/${zone.id}/settings`, { items }),
      'write settings',
    );
    changes.push(`settings: ${items.map((item) => item.id).join(', ')}`);
  }

  const bots = must(
    await call('GET', `/zones/${zone.id}/bot_management`),
    'read bot management',
  );
  if (bots.fight_mode === true || bots.enable_js === true) {
    must(
      await call('PUT', `/zones/${zone.id}/bot_management`, {
        fight_mode: false,
        enable_js: false,
      }),
      'write bot management',
    );
    changes.push('bot management: fight mode and JavaScript detections off');
  }

  const records = must(
    await call('GET', `/zones/${zone.id}/dns_records?per_page=100`),
    'read DNS',
  );
  for (const [name, type, content] of [
    [wwwName, 'AAAA', redirectOnlyAddress],
    [zoneName, 'A', originIpv4],
  ]) {
    const existing = records.filter(
      (record) =>
        record.name === name && ['A', 'AAAA', 'CNAME'].includes(record.type),
    );
    const match = existing.find(
      (record) =>
        record.type === type && record.content === content && record.proxied,
    );
    if (match) continue;
    if (existing.length > 0)
      throw new Error(
        `${name} already has ${existing.map((record) => record.type).join(', ')} records; resolve them by hand`,
      );
    must(
      await call('POST', `/zones/${zone.id}/dns_records`, {
        type,
        name,
        content,
        proxied: true,
        ttl: 1,
        comment: 'E12-05',
      }),
      `create ${name} ${type}`,
    );
    changes.push(`dns: ${type} ${name} proxied`);
  }
  return changes;
}

async function status(call, zone) {
  const originAddresses = [
    process.env.ORIGIN_IPV4,
    process.env.ORIGIN_IPV6,
  ].filter(Boolean);
  const settings = Object.fromEntries(
    must(await call('GET', `/zones/${zone.id}/settings`), 'read settings')
      .filter(
        (setting) =>
          setting.id in zoneSettings || recordedSettings.includes(setting.id),
      )
      .map((setting) => [setting.id, setting.value]),
  );
  // The zone's Web Analytics flag is not in the settings list. It read `off`
  // while Cloudflare was still injecting the beacon (E12-05), so it is
  // recorded as evidence, not proof.
  const rumSetting = await call('GET', `/zones/${zone.id}/settings/rum`);
  settings.rum = rumSetting.ok
    ? rumSetting.result?.value
    : `unreadable: HTTP ${rumSetting.status}`;
  const bots = await call('GET', `/zones/${zone.id}/bot_management`);
  const records = must(
    await call('GET', `/zones/${zone.id}/dns_records?per_page=100`),
    'read DNS',
  ).map((record) => describeRecord(record, originAddresses));
  const phases = {};
  for (const phase of Object.keys(rulePhases)) {
    phases[phase] = (await readPhase(call, zone.id, phase)).map((rule) =>
      JSON.parse(ruleShape(rule)),
    );
  }
  const rum = await call(
    'GET',
    `/accounts/${zone.account.id}/rum/site_info/list?per_page=100`,
  );
  const widgets = await call(
    'GET',
    `/accounts/${zone.account.id}/challenges/widgets?per_page=50`,
  );

  const report = {
    zone: { name: zone.name, status: zone.status, plan: zone.plan?.name },
    settings,
    expectedSettings: Object.fromEntries(
      Object.entries(zoneSettings).map(([id, value]) => [
        id,
        settings[id] === value ? 'as set' : `EXPECTED ${value}`,
      ]),
    ),
    botManagement: bots.ok
      ? {
          fight_mode: bots.result.fight_mode,
          enable_js: bots.result.enable_js,
          ai_bots_protection: bots.result.ai_bots_protection,
          is_robots_txt_managed: bots.result.is_robots_txt_managed,
        }
      : `unreadable: HTTP ${bots.status}`,
    dns: records,
    rules: phases,
    // Web Analytics (RUM): any site for this host, and whether Cloudflare
    // injects its beacon automatically. The ticket requires none enabled.
    webAnalytics: rum.ok
      ? (rum.result ?? [])
          .filter(
            (site) =>
              site.ruleset?.zone_name === zoneName || site.host === zoneName,
          )
          .map((site) => ({
            host: site.host,
            auto_install: site.auto_install,
            enabled: site.ruleset?.enabled ?? null,
          }))
      : `unreadable: HTTP ${rum.status}`,
    turnstileWidgets: widgets.ok
      ? (widgets.result ?? []).map((widget) => ({
          name: widget.name,
          mode: widget.mode,
          domains: widget.domains,
          clearance_level: widget.clearance_level,
        }))
      : `unreadable: HTTP ${widgets.status}`,
  };
  const problems = [
    ...Object.entries(report.expectedSettings)
      .filter(([, value]) => value !== 'as set')
      .map(([id, value]) => `setting ${id}: ${value}`),
    ...records
      .filter((record) => record.exposesOrigin)
      .map(
        (record) =>
          `${record.type} ${record.name} exposes the origin unproxied`,
      ),
    ...(Array.isArray(report.webAnalytics)
      ? report.webAnalytics
          .filter((site) => site.auto_install || site.enabled)
          .map((site) => `Web Analytics is on for ${site.host}`)
      : []),
    ...(bots.ok && (bots.result.fight_mode || bots.result.enable_js)
      ? ['Bot Fight Mode or JavaScript detections is on']
      : []),
    ...Object.entries(rulePhases)
      .filter(
        ([phase, desired]) =>
          planPhase(phases[phase], desired).action !== 'keep',
      )
      .map(([phase]) => `${phase} is not as E12-05 sets it`),
  ];
  // The zone token cannot read the account's Web Analytics list; that is
  // expected, and the live privacy check is the proof (infra/ENV.md).
  const notes = Array.isArray(report.webAnalytics)
    ? []
    : [
        `Web Analytics list ${report.webAnalytics}; prove it with infra/cloudflare/assert-live-privacy.mjs`,
      ];
  return { report, problems, notes };
}

async function main(command) {
  if (command !== 'status' && command !== 'apply') {
    console.error('Usage: node infra/cloudflare/zone.mjs status|apply');
    return 2;
  }
  const call = client(await readToken());
  must(await call('GET', '/user/tokens/verify'), 'verify the API token');
  const [zone] = must(
    await call('GET', `/zones?name=${zoneName}`),
    'find the zone',
  );
  if (zone === undefined) throw new Error(`No zone ${zoneName} for this token`);
  if (command === 'apply') {
    const changes = await apply(call, zone);
    console.log(JSON.stringify({ applied: changes }, null, 2));
  }
  const { report, problems, notes } = await status(call, zone);
  console.log(JSON.stringify({ ...report, problems, notes }, null, 2));
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv[2]).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
