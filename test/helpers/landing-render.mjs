import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { seedGiveawayEntryRows } from './giveaway-entry-rows.ts';
import { testPool } from './pg-pool.ts';

import { startAppServer } from './listen-port.mjs';
import { createPool } from '../../src/server/db/pool.ts';
import { createSubscriberRepository } from '../../src/server/db/subscriber.ts';
import { createMemberSessionService } from '../../src/server/session/index.ts';
import { getCampaignSettings } from '../../src/server/settings/index.ts';

const executeFile = promisify(execFile);

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

// A reserved port, confirmed free, with a lost bind race retried on a fresh
// one (test/helpers/listen-port.mjs). Until E11.6-11a the server took a fixed
// port counting up from 62001 in every test process, and any other listener
// there failed every test in the file (2026-11-02). Readiness reads a static
// file, so it never renders, and so never warms, the landing page.
function startServer(databaseUrl, root) {
  return startAppServer({
    label: 'Landing rendered-page test',
    cwd: root,
    readyPath: '/robots.txt',
    env: () => ({
      ADMIN_CREDENTIAL: 'landing-rendered-admin-credential-32',
      ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      DATABASE_URL: databaseUrl,
      IP_PREFIX_PEPPER: 'landing-rendered-page-prefix-pepper',
      REFERRAL_SIGNING_SECRET: 'landing-rendered-page-referral-secret',
      RESEND_API_KEY: 'landing-rendered-page-resend-key',
      RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
      RESEND_KEY_MODE: 'test',
      RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
      RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
      TURNSTILE_SECRET_KEY: 'landing-rendered-page-turnstile-secret',
      HOST: '127.0.0.1',
    }),
  });
}

export async function createDatabaseFixture() {
  const databaseName = `velskins_landing_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const admin = testPool({ connectionString: adminUrl.toString() });
  const database = testPool({ connectionString: databaseUrl.toString() });

  await admin.query(`CREATE DATABASE "${databaseName}"`);
  try {
    await executeFile(
      'npx',
      ['tsx', 'src/server/db/run-migrations.ts', 'landing-rendered-page-test'],
      {
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: databaseUrl.toString(),
          VELSKINS_APP_DB_PASSWORD: applicationRolePassword,
        },
      },
    );
  } catch (error) {
    await database.end();
    await admin.query(`DROP DATABASE "${databaseName}"`);
    await admin.end();
    throw error;
  }

  return {
    database,
    databaseUrl: databaseUrl.toString(),
    async dispose() {
      await database.end();
      try {
        // Every client belongs to this fixture or its stopped child server.
        // Let DROP DATABASE expose a leaked connection instead of terminating
        // it and surfacing an unrelated asynchronous pool error.
        await admin.query(`DROP DATABASE "${databaseName}"`);
      } finally {
        await admin.end();
      }
    },
  };
}

async function fetchLanding(port, path, sessionCookie) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await globalThis.fetch(
        `http://127.0.0.1:${port}${path}`,
        sessionCookie ? { headers: { Cookie: sessionCookie } } : undefined,
      );
      if (response.ok) {
        const body = await response.text();
        return {
          body,
          cacheControl: response.headers.get('cache-control'),
          flagGeneration: response.headers.get('x-velskins-flag-generation'),
          setCookie: response.headers.get('set-cookie'),
          vary: response.headers.get('vary'),
        };
      }
    } catch {
      // The standalone server has not started yet.
    }
    await new Promise((resolve) => globalThis.setTimeout(resolve, 25));
  }
  throw new Error('Landing rendered-page test server did not start.');
}

const winnerSteamId = '76561198000404001';
const drawRules = 'VS-GW1-20260925-r1';

async function seedPublishedDraw(database) {
  const draw = randomUUID();
  const winner = randomUUID();
  const entry = randomUUID();
  await database.query(
    `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised,
      email_domain, verified_at, steam_persona)
     VALUES ($1, $2, 'verified', 'winner@example.test', 'winner@example.test',
      'example.test', now(), 'Test Draw Winner')`,
    [winner, winnerSteamId],
  );
  await database.query(
    "INSERT INTO giveaway_draw (id, executed_by) VALUES ($1, 'landing-rendered-page-test')",
    [draw],
  );
  await database.query(
    "INSERT INTO giveaway_entry (id, subscriber_id, method, entries, rules_version, rules_sha256) VALUES ($1,$2,'base',1,$3,decode(repeat('ab',32),'hex'))",
    [entry, winner, drawRules],
  );
  await database.query(
    "INSERT INTO giveaway_draw_snapshot_row (draw_id,entry_id,subscriber_id,method,rules_version,rules_sha256) VALUES ($1,$2,$3,'base',$4,decode(repeat('ab',32),'hex'))",
    [draw, entry, winner, drawRules],
  );
  await database.query(
    'INSERT INTO giveaway_draw_selection (draw_id,position,subscriber_id,entry_id,is_winner) VALUES ($1,1,$2,$3,true)',
    [draw, winner, entry],
  );
  await database.query(
    `UPDATE giveaway_draw SET snapshot_committed_at='2026-10-01T00:00:00Z',
      entry_snapshot_hash=decode(repeat('cd',32),'hex'), snapshot_count=1,
      prize_count=1, rules_version=$2, rules_sha256=decode(repeat('ab',32),'hex'),
      drand_chain_hash=decode(repeat('ef',32),'hex'), drand_chain_info='{}',
      target_round=1, target_round_at='2026-10-01T00:06:00Z' WHERE id=$1`,
    [draw, drawRules],
  );
  await database.query(
    `UPDATE giveaway_draw SET state='published', seed=repeat('ab',32),
      seed_generated_at='2026-10-01T00:01:00Z', beacon_round=1,
      beacon_randomness=decode(repeat('12',32),'hex'),
      beacon_signature=decode(repeat('34',48),'hex'), beacon_relay_used='test',
      beacon_verified_relays='["one","two"]', winners=$2::jsonb,
      reproduced_at='2026-10-01T00:02:00Z', published_at='2026-10-01T00:02:00Z'
      WHERE id=$1`,
    [draw, JSON.stringify([winner])],
  );
}

const withShownGiveaway = (flags) =>
  flags.some(({ key, enabled }) => key === 'giveaway.open' && enabled) &&
  !flags.some(({ key }) => key === 'giveaway.visible')
    ? [{ key: 'giveaway.visible', enabled: true }, ...flags]
    : flags;

/** An owner database of its own with `giveaway.visible` on. */
export async function shownGiveawayDatabase() {
  const fixture = await createDatabaseFixture();
  await fixture.database.query(
    "INSERT INTO campaign_flag (key, enabled, updated_by) VALUES ('giveaway.visible', true, 'test:shown-giveaway')",
  );
  return fixture;
}

// `flags` seeds `campaign_flag` rows before the server boots, so the server's
// first flag read already reflects them (its in-process cache starts empty).
// A test that opens the giveaway also shows it, unless its flags say otherwise.
// `paths` fetches one or more paths from the same running server. The single
// path is returned unwrapped so the common case reads as before.
// `memberStatus` ('pending' or 'verified') signs in a member who has sent, or
// sent and confirmed, an e-mail address (E5-04: one page per join state).
// `referral` ({ code, completed }) gives a verified member a referral code and
// that many completed referrals: verified friends on confirmed edges (E5-08).
// publishedDraw can seed a proof before boot or after the first response (E5-07).
export async function renderLanding({
  flags = [],
  paths = ['/'],
  root,
  memberStatus,
  signedIn = memberStatus !== undefined,
  noMember = false,
  limited = false,
  entries,
  publishedDraw = false,
  referral,
} = {}) {
  const fixture = await createDatabaseFixture();
  let app;
  try {
    for (const { key, enabled } of withShownGiveaway(flags)) {
      await fixture.database.query(
        `INSERT INTO campaign_flag (key, enabled, updated_by) VALUES ($1, $2, $3)`,
        [key, enabled, 'landing-rendered-page-test'],
      );
    }
    if (publishedDraw === true) await seedPublishedDraw(fixture.database);
    let sessionCookie;
    if (signedIn) {
      const database = createPool(fixture.databaseUrl);
      try {
        const steamId64 = '76561198000402001';
        const subscribers = createSubscriberRepository(database);
        if (limited) {
          await database.execute({
            text: "INSERT INTO subscriber (id, steam_id64, status, steam_limited) VALUES (gen_random_uuid(), $1, 'signed_in', true)",
            values: [steamId64],
          });
        } else if (!noMember) {
          await subscribers.createSteamMember(steamId64, null, new Date());
        }
        if (memberStatus !== undefined) {
          await database.execute({
            text: `UPDATE subscriber
              SET status = 'pending', email = 'join@gmail.com',
                  email_normalised = 'join@gmail.com', email_domain = 'gmail.com',
                  email_submitted_at = now()
              WHERE steam_id64 = $1`,
            values: [steamId64],
          });
        }
        if (memberStatus === 'verified') {
          await database.execute({
            text: `UPDATE subscriber SET status = 'verified', verified_at = now()
              WHERE steam_id64 = $1`,
            values: [steamId64],
          });
        }
        if (memberStatus === 'verified' && referral !== undefined) {
          await database.execute({
            text: 'UPDATE subscriber SET referral_code = $2 WHERE steam_id64 = $1',
            values: [steamId64, referral.code],
          });
          for (let index = 0; index < referral.completed; index += 1) {
            const friend = randomUUID();
            await database.execute({
              text: `INSERT INTO subscriber (id, steam_id64, status, email,
                  email_normalised, email_domain, verified_at)
                VALUES ($1, $2, 'verified', $3, $3, 'example.test', now())`,
              values: [
                friend,
                `7656119800040300${index}`,
                `landing-friend-${index}@example.test`,
              ],
            });
            await database.execute({
              text: `INSERT INTO referral_edge (id, referrer_id, referred_id,
                  state, created_at, confirmed_at, signup_confirmed_count)
                SELECT $1, id, $2, 'confirmed', now(), now(), 0
                FROM subscriber WHERE steam_id64 = $3`,
              values: [randomUUID(), friend, steamId64],
            });
          }
        }
        if (entries !== undefined) {
          const member = await subscribers.findSteamMember(steamId64);
          await seedGiveawayEntryRows(
            database,
            member.id,
            1 + entries.referrals,
          );
          for (const method of entries.social) {
            await database.execute({
              text: `INSERT INTO giveaway_entry
                      (id, subscriber_id, method, entries, rules_version, rules_sha256)
                     VALUES (gen_random_uuid(),$1,$2,1,$3,decode(repeat('ab',32),'hex'))`,
              values: [member.id, method, drawRules],
            });
          }
        }
        const { token } = await createMemberSessionService(
          database,
          getCampaignSettings().session,
        ).create(steamId64);
        sessionCookie = `__Host-velskins_session=${token}`;
      } finally {
        await database.close();
      }
    }
    app = await startServer(fixture.databaseUrl, root);
    const responses = [];
    for (const path of paths) {
      responses.push(await fetchLanding(app.port, path, sessionCookie));
      if (responses.length === 1 && publishedDraw === 'after-first-response') {
        await seedPublishedDraw(fixture.database);
      }
    }
    return paths.length === 1 ? responses[0] : responses;
  } catch (error) {
    if (
      app &&
      (app.server.exitCode !== null || app.server.signalCode !== null)
    ) {
      throw new Error(
        `Landing test server exited (code ${app.server.exitCode}, signal ${app.server.signalCode}): ${app.output()}`,
        { cause: error },
      );
    }
    throw error;
  } finally {
    try {
      await app?.stop();
    } finally {
      await fixture.dispose();
    }
  }
}
