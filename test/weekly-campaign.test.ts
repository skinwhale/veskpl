import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import { emailCopy } from '../src/copy/email.ts';
import { createLeaderboardRoute } from '../src/pages/api/leaderboard.ts';
import {
  createLeaderboardSnapshotRepository,
  withLeaderboardPublicationLock,
} from '../src/server/db/leaderboard-snapshot.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool } from '../src/server/db/pool.ts';
import { createEmailService } from '../src/server/email/service.ts';
import {
  createWeeklyCampaignJob,
  weeklyWindow,
  type WeeklyCampaignDependencies,
} from '../src/server/email/weekly-campaign.ts';
import { createTransactionalTemplateData } from '../src/server/email/transactional-template-data.ts';
import {
  createWeeklyTemplate,
  type WeeklyLaunchSettings,
  type WeeklyTemplateData,
} from '../src/server/email/weekly-template.ts';
import {
  createPersistedSnapshotCache,
  createSharedLeaderboardSnapshotStore,
} from '../src/server/leaderboard/persisted.ts';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';
import { broadcastDomain } from './helpers/sending-domains.ts';

// The retired brand name, read from the copy rules' term table
// (scripts/forbidden-copy.json), so that no test holds it.
const legacyName = JSON.parse(
  readFileSync(
    new URL('../scripts/forbidden-copy.json', import.meta.url),
    'utf8',
  ),
).entries.find(
  ({ replacement }: { replacement: string }) => replacement === 'Velskins',
).term;

const adminUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const secret = 'weekly-campaign-test-secret-32-characters';
const schedule = { isoWeekday: 2, hour: 9, minute: 0 };

// E7-03: the launch settings with `launch.at` empty, as configured today.
const noLaunchAt: WeeklyLaunchSettings = { month: '2027-07', at: null };

function fakeData(
  figures: { confirmedReferrals: number; giveawayEntries: number },
  giveawayOpen = false,
): WeeklyTemplateData & { readonly asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    async referralStatus(statusTokenId) {
      asked.push(statusTokenId);
      return {
        ...figures,
        ownRank: 3,
        referralLink: 'https://velskins.com/?ref=ABCDEF234567',
        subscriberStatus: 'verified',
      };
    },
    async giveawayOpen() {
      return giveawayOpen;
    },
  };
}

function renderWeekly(options: {
  readonly launch: WeeklyLaunchSettings;
  readonly now: string;
  readonly giveawayOpen?: boolean;
  readonly data?: WeeklyTemplateData;
  readonly payload?: Record<string, unknown>;
}) {
  const data =
    options.data ??
    fakeData(
      { confirmedReferrals: 5, giveawayEntries: 4 },
      options.giveawayOpen ?? false,
    );
  return createWeeklyTemplate({
    baseUrl: 'https://velskins.com/ignored-path',
    sendingDomain: broadcastDomain,
    data,
    clock: () => new Date(options.now),
    launch: () => options.launch,
  }).render({
    email: 'reader@example.test',
    payload: options.payload ?? {
      snapshot_id: randomUUID(),
      status_token_id: 'status-token-id',
    },
    token: async () => assert.fail('the weekly update signs no status token'),
    unsubscribePageUrl: 'https://velskins.com/unsubscribe?t=bound-token',
  });
}

// Every date the message names: day-month-year dates and month-year dates.
function datesIn(part: string): string[] {
  return [
    ...part.matchAll(
      /\b(?:\d{1,2} )?(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/gu,
    ),
  ].map((match) => match[0]);
}

test('E7-03 without launch.at the update names July 2027 alone, in both parts', async () => {
  const message = await renderWeekly({
    launch: noLaunchAt,
    now: '2026-10-06T09:00:00Z',
  });
  const line = emailCopy.weekly.launch.inMonth('July 2027');
  assert.equal(line, 'Velskins launches in July 2027.');
  for (const part of [message.text, message.html ?? '']) {
    assert.ok(part.includes(line));
    assert.deepEqual([...new Set(datesIn(part))], ['July 2027']);
    assert.doesNotMatch(part, /days? until/u);
  }
  // The launch month follows the setting, not a literal.
  const later = await renderWeekly({
    launch: { month: '2027-08', at: null },
    now: '2026-10-06T09:00:00Z',
  });
  assert.ok(later.text.includes('Velskins launches in August 2027.'));
  assert.doesNotMatch(later.text, /July/u);
});

test('E7-03 with launch.at the update counts down to it and names no second date', async () => {
  const launch = { month: '2027-07', at: '2027-07-15T12:00:00Z' };
  const message = await renderWeekly({
    launch,
    now: '2027-07-05T11:00:00Z',
  });
  const line = emailCopy.weekly.launch.countdown(
    10,
    emailCopy.weekly.launch.when('15 July 2027', '12:00'),
  );
  assert.equal(
    line,
    '10 days until Velskins launches on 15 July 2027 at 12:00 UTC.',
  );
  for (const part of [message.text, message.html ?? '']) {
    assert.ok(part.includes(line));
    // launch.at only: the month line is not added beside it.
    assert.deepEqual([...new Set(datesIn(part))], ['15 July 2027']);
    assert.ok(!part.includes(emailCopy.weekly.launch.inMonth('July 2027')));
  }
  // An injected clock decides the count: one day out, then the last hours.
  const oneDay = await renderWeekly({ launch, now: '2027-07-14T12:00:00Z' });
  assert.ok(oneDay.text.includes('1 day until Velskins launches on'));
  const hours = await renderWeekly({ launch, now: '2027-07-15T06:00:00Z' });
  assert.ok(hours.text.includes('0 days until Velskins launches on'));
  // At and after launch.at the live line replaces the countdown, with no date.
  for (const now of ['2027-07-15T12:00:00Z', '2027-08-01T00:00:00Z']) {
    const live = await renderWeekly({ launch, now });
    for (const part of [live.text, live.html ?? '']) {
      assert.ok(part.includes(emailCopy.weekly.launch.live));
      assert.deepEqual(datesIn(part), []);
      assert.doesNotMatch(part, /days? until/u);
    }
  }
});

test('E7-03 the entry line shows only while giveaway.open is on, read at render time', async () => {
  const entryLine = emailCopy.weekly.giveawayEntries(4);
  const own = emailCopy.weekly.confirmedReferrals(5);
  let open = false;
  const data: WeeklyTemplateData = {
    async referralStatus() {
      return {
        confirmedReferrals: 5,
        giveawayEntries: 4,
        ownRank: 3,
        referralLink: 'https://velskins.com/?ref=ABCDEF234567',
        subscriberStatus: 'verified',
      };
    },
    async giveawayOpen() {
      return open;
    },
  };
  const renderer = createWeeklyTemplate({
    baseUrl: 'https://velskins.com',
    sendingDomain: broadcastDomain,
    data,
    clock: () => new Date('2026-10-06T09:00:00Z'),
    launch: () => noLaunchAt,
  });
  const render = () =>
    renderer.render({
      email: 'reader@example.test',
      payload: { snapshot_id: randomUUID(), status_token_id: 'status-id' },
      token: async () => 'unused',
      unsubscribePageUrl: 'https://velskins.com/unsubscribe?t=bound-token',
    });
  const off = await render();
  for (const part of [off.text, off.html ?? '']) {
    assert.ok(part.includes(own));
    assert.doesNotMatch(part, /entries|entry/iu);
    // No entry value either: 4 appears nowhere in the facts.
    assert.ok(!part.includes(': 4'));
  }
  open = true;
  const on = await render();
  for (const part of [on.text, on.html ?? '']) {
    const entries = part.indexOf(entryLine);
    const referrals = part.indexOf(own);
    assert.ok(entries > 0, 'the entry line renders with the flag on');
    assert.ok(entries < referrals, 'the referral count is the last figure');
  }
});

test("E7-03 the update carries only the member's own figures and a plain /me", async () => {
  const data = fakeData({ confirmedReferrals: 1, giveawayEntries: 2 }, true);
  const message = await renderWeekly({
    launch: noLaunchAt,
    now: '2026-10-06T09:00:00Z',
    data,
  });
  assert.deepEqual(data.asked, ['status-token-id']);
  assert.equal(message.subject, 'Your weekly Velskins waitlist update');
  for (const part of [message.subject, message.text, message.html ?? '']) {
    assert.doesNotMatch(
      part,
      new RegExp(`${legacyName}|top 10|leaderboard`, 'iu'),
    );
    assert.doesNotMatch(part, /\/me\?t=/u);
  }
  assert.ok(message.text.includes('Your confirmed referrals: 1'));
  assert.ok(message.text.includes('https://velskins.com/me\n'));
  assert.ok(message.html?.includes('href="https://velskins.com/me"'));
  // The removed top-10 copy keys stay removed (E7-06).
  for (const key of ['leaderboardHeading', 'snapshotAsOf', 'empty', 'entry'])
    assert.ok(!(key in emailCopy.weekly), key);
  // The status token reference stays required in the payload.
  await assert.rejects(
    renderWeekly({
      launch: noLaunchAt,
      now: '2026-10-06T09:00:00Z',
      payload: { snapshot_id: randomUUID() },
    }),
    /weekly_reference_missing/u,
  );
  // The dispatcher builds it from the read-only reader and the launch
  // settings, with no snapshot lookup.
  const dispatch = readFileSync('src/server/email/resend-dispatch.ts', 'utf8');
  assert.match(
    dispatch,
    /createWeeklyTemplate\(\{[\s\S]*?data: createTransactionalTemplateData\(database\),\s*clock,\s*launch: \(\) => getCampaignSettings\(\)\.launch,/u,
  );
  assert.doesNotMatch(dispatch, /snapshotById/u);
});

test('E8-07 computes ISO UTC windows at the configured boundary', () => {
  const before = weeklyWindow(new Date('2026-10-06T08:59:59.999Z'), schedule);
  assert.equal(before.isoWeek, '2026-W41');
  assert.equal(before.startsAt.toISOString(), '2026-10-06T09:00:00.000Z');
  assert.equal(before.endsAt.toISOString(), '2026-10-07T09:00:00.000Z');
  assert.equal(
    weeklyWindow(new Date('2027-01-01T12:00:00Z'), schedule).isoWeek,
    '2026-W53',
  );
});

test('E7-06 the weekly run completes while a site cache publication is held', async () => {
  const name = `velskins_e807_overlap_${randomUUID().replaceAll('-', '')}`;
  const admin = createPool(adminUrl);
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const owner = createPool(ownerUrl.toString());
  let app: ReturnType<typeof createPool> | undefined;
  try {
    await runMigrations(owner, {
      applicationRolePassword: appPassword,
      release: 'e8-07-overlap-test',
    });
    app = createPool(appUrl.toString());
    let now = new Date('2026-10-06T08:59:58Z');
    const clock = () => now;
    const store = createSharedLeaderboardSnapshotStore(
      app,
      {
        async leaderboardCandidates() {
          return [];
        },
      },
      clock,
    );
    const first = await store.refresh();
    let allowPublication: () => void = () => undefined;
    const publicationGate = new Promise<void>((resolve) => {
      allowPublication = resolve;
    });
    let publicationStarted: () => void = () => undefined;
    const publicationStart = new Promise<void>((resolve) => {
      publicationStarted = resolve;
    });
    const cache = createPersistedSnapshotCache(
      (connection) => store.latest(connection),
      async (id, connection) => {
        await store.publishServed(id, connection);
        if (id !== first.id) {
          publicationStarted();
          await publicationGate;
        }
      },
      (operation, onFailure) => store.withPublication(operation, onFailure),
    );
    await cache.refresh();
    now = new Date('2026-10-06T08:59:59Z');
    const second = await store.refresh();
    assert.ok(second.asOf > first.asOf);
    const refresh = cache.refresh();
    await publicationStart;
    assert.equal(cache.read()?.id, first.id);
    now = new Date('2026-10-06T09:00:00Z');
    const job = createWeeklyCampaignJob({
      database: app,
      flags: { isEnabled: async () => true },
      email: {
        async queue() {
          assert.fail('there is no audience');
        },
      },
      alerts: {
        async send() {
          assert.fail('no alert expected');
        },
      },
      clock,
      tokenSecret: secret,
      schedule,
    });
    try {
      // The run takes no leaderboard lock, so it completes while the
      // publication is still held.
      const outcome = await Promise.race([
        job.run().then(({ state }) => state),
        new Promise<'waiting'>((resolve) =>
          setTimeout(() => resolve('waiting'), 5_000),
        ),
      ]);
      assert.equal(
        outcome,
        'completed',
        'the weekly run must not wait for the cache publication',
      );
      assert.equal(cache.read()?.id, first.id);
    } finally {
      allowPublication();
    }
    await refresh;
    assert.equal(cache.read()?.id, second.id);
    assert.equal((await store.served())?.id, second.id);
  } finally {
    await app?.close();
    await owner.close();
    await admin.execute({ text: `DROP DATABASE "${name}" WITH (FORCE)` });
    await admin.close();
  }
});

test('E7-06 the site stays on the served snapshot after the commit fails, and the weekly run still completes', async () => {
  const name = `velskins_e807_commit_${randomUUID().replaceAll('-', '')}`;
  const admin = createPool(adminUrl);
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const owner = createPool(ownerUrl.toString());
  let app: ReturnType<typeof createPool> | undefined;
  try {
    await runMigrations(owner, {
      applicationRolePassword: appPassword,
      release: 'e8-07-commit-test',
    });
    app = createPool(appUrl.toString());
    let now = new Date('2026-10-06T08:59:58Z');
    const clock = () => now;
    const store = createSharedLeaderboardSnapshotStore(
      app,
      {
        async leaderboardCandidates() {
          return [];
        },
      },
      clock,
    );
    const first = await store.refresh();
    let failCommit = false;
    const failingPool = new Proxy(app, {
      get(target, property, receiver) {
        if (property !== 'connect')
          return Reflect.get(target, property, receiver);
        return async () => {
          const connection = await target.connect();
          return {
            execute: async (statement: {
              text: string;
              values?: readonly unknown[];
            }) => {
              if (statement.text === 'COMMIT' && failCommit) {
                failCommit = false;
                throw new Error('injected commit failure');
              }
              return connection.execute(statement);
            },
            readOne: connection.readOne.bind(connection),
            list: connection.list.bind(connection),
            release: () => connection.release(),
          };
        };
      },
    });
    const cache = createPersistedSnapshotCache(
      (connection) => store.latest(connection),
      (id, connection) => store.publishServed(id, connection),
      (operation, onFailure) =>
        withLeaderboardPublicationLock(failingPool, operation, onFailure),
    );
    await cache.refresh();
    now = new Date('2026-10-06T08:59:59Z');
    await store.refresh();
    failCommit = true;
    await assert.rejects(cache.refresh(), /injected commit failure/u);
    assert.equal(cache.read()?.id, first.id);
    assert.equal((await store.served())?.id, first.id);

    now = new Date('2026-10-06T09:00:00Z');
    const job = createWeeklyCampaignJob({
      database: app,
      flags: { isEnabled: async () => true },
      email: {
        async queue() {
          assert.fail('there is no audience');
        },
      },
      alerts: {
        async send() {
          assert.fail('no alert expected');
        },
      },
      clock,
      tokenSecret: secret,
      schedule,
    });
    assert.equal((await job.run()).state, 'completed');
  } finally {
    await app?.close();
    await owner.close();
    await admin.execute({ text: `DROP DATABASE "${name}" WITH (FORCE)` });
    await admin.close();
  }
});

test('E8-07 shares one persisted snapshot and queues only the eligible weekly audience', async () => {
  const name = `velskins_e807_${randomUUID().replaceAll('-', '')}`;
  const admin = createPool(adminUrl);
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const owner = createPool(ownerUrl.toString());
  let app: ReturnType<typeof createPool> | undefined;
  try {
    await runMigrations(owner, {
      applicationRolePassword: appPassword,
      release: 'e8-07-test',
    });
    app = createPool(appUrl.toString());
    const membershipInstant = new Date('2026-09-30T00:00:00Z');
    const optedIn = { marketingOptInVersion: 'v1' };
    const firstMember = await submitMemberEmail(
      app,
      membershipInstant,
      optedIn,
    );
    const secondMember = await submitMemberEmail(
      app,
      membershipInstant,
      optedIn,
    );
    const noConsent = await submitMemberEmail(app, membershipInstant);
    const suppressedMember = await submitMemberEmail(
      app,
      membershipInstant,
      optedIn,
    );
    await submitMemberEmail(app, membershipInstant);
    for (const member of [
      firstMember,
      secondMember,
      noConsent,
      suppressedMember,
    ])
      await verifyFixtureMember(app, membershipInstant, member.token);
    // Drain the fixture's verification mail before exercising the weekly queue.
    await owner.execute({
      text: "DELETE FROM email_send WHERE template = 'verification_test'",
    });
    const eligible = firstMember.id;
    const eligible2 = secondMember.id;
    await owner.execute({
      text: `INSERT INTO suppression (email_normalised, reason, source)
        VALUES ($1, 'manual', 'test')`,
      values: [suppressedMember.email],
    });

    let now = new Date('2026-10-06T08:59:59Z');
    const clock = () => now;
    let sourceCount = 7;
    const store = createSharedLeaderboardSnapshotStore(
      app,
      {
        async leaderboardCandidates() {
          return [
            {
              subscriberId: eligible,
              rank: 1,
              confirmedReferrals: sourceCount,
            },
          ];
        },
      },
      clock,
    );
    const snapshot = await store.refresh();
    const stored = await createLeaderboardSnapshotRepository(app).byId(
      snapshot.id,
    );
    assert.deepEqual(Object.keys(stored?.entries[0] ?? {}).sort(), [
      'confirmed_referrals',
      'display_handle',
      'rank',
    ]);
    assert.doesNotMatch(
      JSON.stringify(stored),
      /example\.test|referral_code|verified_at|subscriber_id/u,
    );
    await assert.rejects(
      owner.execute({
        text: 'INSERT INTO leaderboard_snapshot (id, as_of, entries) VALUES ($1, $2, $3::jsonb)',
        values: [
          randomUUID(),
          now,
          JSON.stringify([
            {
              rank: 1,
              display_handle: 'BQBao_sEnxqw',
              confirmed_referrals: 7,
              email: 'leak@example.test',
            },
          ]),
        ],
      }),
    );

    let failLoad = false;
    const cache = createPersistedSnapshotCache(
      (connection) =>
        failLoad
          ? Promise.reject(new Error('refresh stopped'))
          : store.forSite('2026-W41', connection),
      (id, connection) => store.publishServed(id, connection),
      (operation, onFailure) => store.withPublication(operation, onFailure),
    );
    await cache.refresh();
    const route = createLeaderboardRoute({
      flags: { isEnabled: async () => true },
      snapshot: cache,
    });
    const response = await route({} as Parameters<typeof route>[0]);
    const page = (await response.json()) as {
      snapshot_id: string;
      entries: { confirmed_referrals: number }[];
    };
    assert.equal(page.snapshot_id, snapshot.id);
    assert.equal(page.entries[0]?.confirmed_referrals, 7);
    sourceCount = 8;
    now = new Date('2026-10-06T08:59:59.500Z');
    const aheadOfSite = await store.refresh();
    assert.ok(aheadOfSite.asOf > snapshot.asOf);
    assert.notEqual(aheadOfSite.id, cache.read()?.id);

    // E7-03: the message carries the member's own figures from the read-only
    // data reader, never the snapshot's entries.
    const renderer = createWeeklyTemplate({
      baseUrl: 'https://velskins.com',
      sendingDomain: broadcastDomain,
      data: fakeData({ confirmedReferrals: 7, giveawayEntries: 2 }),
      clock,
      launch: () => noLaunchAt,
    });
    // Dispatch reads the member through the real reader (resend-dispatch.ts).
    const liveRenderer = createWeeklyTemplate({
      baseUrl: 'https://velskins.com',
      sendingDomain: broadcastDomain,
      data: createTransactionalTemplateData(app),
      clock,
      launch: () => noLaunchAt,
    });
    const render = () =>
      renderer.render({
        email: 'reader@example.test',
        payload: {
          snapshot_id: page.snapshot_id,
          status_token_id: randomUUID(),
        },
        token: async () => 'status-token',
        unsubscribePageUrl: 'https://velskins.com/unsubscribe?t=bound-token',
      });
    const message = await render();
    const ownCount = emailCopy.weekly.confirmedReferrals(7);
    assert.ok(message.text.includes(ownCount));
    assert.ok((message.html ?? '').includes(ownCount));
    assert.match(message.text, /unsubscribe\?t=bound-token/u);
    assert.ok(message.text.includes('https://velskins.com/me\n'));
    assert.doesNotMatch(`${message.text}${message.html ?? ''}`, /\/me\?t=/u);
    const handle = snapshot.entries[0]?.displayHandle;
    assert.ok(handle);
    assert.ok(!`${message.text}${message.html ?? ''}`.includes(handle));
    failLoad = true;
    await assert.rejects(cache.refresh(), /refresh stopped/u);
    assert.deepEqual(await render(), message);
    assert.equal(cache.read()?.id, snapshot.id);
    const offRoute = createLeaderboardRoute({
      flags: { isEnabled: async () => false },
      snapshot: cache,
    });
    assert.equal(
      (await offRoute({} as Parameters<typeof offRoute>[0])).status,
      503,
    );
    assert.ok((await render()).text.includes(ownCount));

    const email = createEmailService(app, {
      clock,
      tokenSecret: secret,
      baseUrl: 'https://velskins.com',
      providers: new Map(),
      renderers: new Map(),
      isBroadcastEnabled: async () => false,
      operatorTask: async () => undefined,
    });
    let enabled = false;
    const alerts: { severity: string; event: string }[] = [];
    let calls = 0;
    let failSecond = true;
    const jobDependencies: WeeklyCampaignDependencies = {
      database: app,
      flags: { isEnabled: async () => enabled },
      email: {
        queue: async (input, connection) => {
          calls += 1;
          if (failSecond && calls === 2) throw new Error('partial failure');
          return email.queue(input, connection);
        },
      },
      alerts: {
        send: async (alert) => {
          alerts.push(alert);
        },
      },
      clock,
      tokenSecret: secret,
      schedule,
    };
    const job = createWeeklyCampaignJob(jobDependencies);
    assert.equal((await job.run()).state, 'paused');
    enabled = true;
    assert.equal((await job.run()).state, 'early');
    assert.equal(
      (
        await owner.readOne<{ count: string }>({
          text: 'SELECT COUNT(*)::text AS count FROM email_send',
        })
      )?.count,
      '0',
    );
    now = new Date('2026-10-06T09:00:00Z');
    failLoad = false;
    await cache.refresh();
    failLoad = true;
    assert.equal(cache.read()?.id, snapshot.id);
    await assert.rejects(job.run(1), /partial failure/u);
    assert.equal(
      (
        await owner.readOne<{ count: string }>({
          text: 'SELECT COUNT(*)::text AS count FROM email_send',
        })
      )?.count,
      '1',
    );
    failSecond = false;
    assert.equal((await job.run(1)).state, 'completed');
    assert.equal((await job.run(1)).queued, 0);
    const queued = await owner.list<{
      subscriber_id: string;
      business_key: string;
      payload: Record<string, unknown>;
      expires_at: Date;
    }>(
      {
        text: `SELECT subscriber_id, business_key, payload, expires_at
        FROM email_send ORDER BY subscriber_id`,
      },
      10,
    );
    assert.deepEqual(
      queued.map((row) => row.subscriber_id).sort(),
      [eligible, eligible2].sort(),
    );
    assert.ok(
      queued.every(
        (row) =>
          row.business_key === `weekly:2026-W41:${row.subscriber_id}` &&
          row.expires_at.toISOString() === '2026-10-07T09:00:00.000Z',
      ),
    );
    failLoad = false;
    await cache.refresh();
    failLoad = true;
    // E7-06: the queued payload carries no snapshot reference.
    assert.ok(
      queued.every((row) => !('snapshot_id' in row.payload)),
      'the queued payload carries no snapshot_id',
    );
    now = new Date('2026-10-07T09:00:00Z');
    assert.equal((await job.run()).state, 'skipped');
    assert.deepEqual(
      alerts.map(({ severity, event }) => [severity, event]),
      [['P2', 'weekly_campaign_window_missed']],
    );
    assert.equal((await job.run()).state, 'skipped');
    assert.equal(alerts.length, 1);
    const expired = await email.dispatch(10);
    assert.equal(expired.sent, 0);
    assert.equal(expired.failed, 2);
    const failed = await owner.readOne<{ count: string }>({
      text: `SELECT COUNT(*)::text AS count FROM email_send
        WHERE template = 'weekly_campaign_update' AND state = 'failed'
          AND last_error = 'send_window_expired'`,
    });
    assert.equal(failed?.count, '2');

    now = new Date('2026-10-14T10:00:00Z');
    assert.equal((await job.run()).state, 'skipped');
    assert.deepEqual(
      alerts.map(({ severity }) => severity),
      ['P2', 'P2'],
    );
    const missed = await owner.readOne<{
      state: string;
      alerted_at: Date | null;
    }>({
      text: 'SELECT state, alerted_at FROM weekly_campaign_run WHERE iso_week = $1',
      values: ['2026-W42'],
    });
    assert.equal(missed?.state, 'skipped');
    assert.notEqual(missed?.alerted_at, null);

    now = new Date('2026-10-20T09:00:00Z');
    assert.equal((await job.run()).state, 'completed');
    await owner.execute({
      text: `UPDATE subscriber SET marketing_consent_at = NULL,
        marketing_consent_version = NULL, marketing_consent_source = NULL
        WHERE id = $1`,
      values: [eligible2],
    });
    const deliveries: string[] = [];
    const sending = createEmailService(app, {
      clock,
      tokenSecret: secret,
      baseUrl: 'https://velskins.com',
      providers: new Map([
        [
          'brevo',
          {
            id: 'brevo',
            sendingDomain: broadcastDomain,
            capabilities: {
              broadcast: true,
              contactSync: true,
              dailyFreeCap: 300,
            },
            async send({ message, headers }) {
              deliveries.push(message.to);
              // The real reader: the member's own count (no confirmed
              // referrals), no entry line while `giveaway.open` is off, and
              // no other member's handle from the snapshot.
              const parts = `${message.text}\n${message.html ?? ''}`;
              const own = emailCopy.weekly.confirmedReferrals(0);
              assert.ok(message.text.includes(own));
              assert.ok((message.html ?? '').includes(own));
              assert.doesNotMatch(parts, /Giveaway 1 entries/u);
              assert.ok(!parts.includes(handle));
              assert.match(
                headers['List-Unsubscribe'] ?? '',
                /\/api\/unsubscribe\?token=/u,
              );
              return { providerMessageId: randomUUID() };
            },
          },
        ],
      ]),
      renderers: new Map([['weekly_campaign_update', liveRenderer]]),
      isBroadcastEnabled: async () => true,
      operatorTask: async () => undefined,
    });
    const dispatched = await sending.dispatch(10);
    assert.equal(dispatched.sent, 1);
    assert.equal(dispatched.suppressed, 1);
    assert.deepEqual(deliveries, [`${eligible}@example.test`]);

    sourceCount = 9;
    now = new Date('2026-10-20T09:01:00Z');
    const newer = await store.refresh();
    assert.notEqual(newer.id, snapshot.id);
    assert.equal(newer.entries[0]?.confirmedReferrals, 9);
    assert.deepEqual(
      await render(),
      message,
      'a newer snapshot leaves the message unchanged',
    );

    now = new Date('2026-10-27T09:00:00Z');
    assert.equal((await job.run()).state, 'completed');
    const crossing = createEmailService(app, {
      clock,
      tokenSecret: secret,
      baseUrl: 'https://velskins.com',
      providers: new Map([
        [
          'brevo',
          {
            id: 'brevo',
            sendingDomain: broadcastDomain,
            capabilities: {
              broadcast: true,
              contactSync: true,
              dailyFreeCap: 300,
            },
            async send() {
              assert.fail('an expired message reached the provider');
            },
          },
        ],
      ]),
      renderers: new Map([
        [
          'weekly_campaign_update',
          {
            kind: 'broadcast' as const,
            async render(input) {
              const message = await liveRenderer.render(input);
              now = new Date('2026-10-28T09:00:00Z');
              return message;
            },
          },
        ],
      ]),
      isBroadcastEnabled: async () => true,
      operatorTask: async () => undefined,
    });
    assert.equal((await crossing.dispatch(10)).sent, 0);
    assert.equal(deliveries.length, 1);

    now = new Date('2026-10-29T09:00:00Z');
    const fresh = await store.refresh();
    assert.equal(await store.purge(100), 2);
    assert.equal(await store.byId(snapshot.id), null);
    assert.equal((await store.byId(newer.id))?.id, newer.id);
    assert.equal((await store.byId(fresh.id))?.id, fresh.id);

    now = new Date('2026-11-09T08:00:00Z');
    const restartedJob = createWeeklyCampaignJob(jobDependencies);
    assert.equal((await restartedJob.run()).state, 'early');
    const missedAfterRestart = await owner.readOne<{
      state: string;
      alerted_at: Date | null;
    }>({
      text: 'SELECT state, alerted_at FROM weekly_campaign_run WHERE iso_week = $1',
      values: ['2026-W45'],
    });
    assert.equal(missedAfterRestart?.state, 'skipped');
    assert.notEqual(missedAfterRestart.alerted_at, null);
    assert.equal(alerts.length, 4);
    assert.equal(
      (
        await owner.readOne<{ count: string }>({
          text: `SELECT COUNT(*)::text AS count FROM email_send
            WHERE business_key LIKE 'weekly:2026-W45:%'`,
        })
      )?.count,
      '0',
    );
  } finally {
    await app?.close();
    await owner.close();
    await admin.execute({ text: `DROP DATABASE "${name}" WITH (FORCE)` });
    await admin.close();
  }
});

test('E7-06 with no run recorded and an empty leaderboard, a weekly run queues the audience, completes and raises no missed-window alert', async () => {
  const name = `velskins_e706_${randomUUID().replaceAll('-', '')}`;
  const admin = createPool(adminUrl);
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const owner = createPool(ownerUrl.toString());
  let app: ReturnType<typeof createPool> | undefined;
  try {
    await runMigrations(owner, {
      applicationRolePassword: appPassword,
      release: 'e7-06-test',
    });
    app = createPool(appUrl.toString());
    const joined = new Date('2026-09-01T00:00:00Z');
    const optedIn = { marketingOptInVersion: 'v1' };
    const first = await submitMemberEmail(app, joined, optedIn);
    const second = await submitMemberEmail(app, joined, optedIn);
    const noConsent = await submitMemberEmail(app, joined);
    for (const member of [first, second, noConsent])
      await verifyFixtureMember(app, joined, member.token);
    await owner.execute({
      text: "DELETE FROM email_send WHERE template = 'verification_test'",
    });
    const count = async (table: string) =>
      (
        await owner.readOne<{ count: string }>({
          text: `SELECT COUNT(*)::text AS count FROM ${table}`,
        })
      )?.count;
    assert.equal(await count('leaderboard_snapshot'), '0');
    assert.equal(await count('leaderboard_served_snapshot'), '0');
    assert.equal(await count('weekly_campaign_run'), '0');

    // Five windows (2026-W41 to 2026-W44 and this one) have opened since
    // the members joined; none of the earlier ones counts as missed.
    let now = new Date('2026-11-03T09:00:00Z');
    const clock = () => now;
    const queue = createEmailService(app, {
      clock,
      tokenSecret: secret,
      baseUrl: 'https://velskins.com',
      providers: new Map(),
      renderers: new Map(),
      isBroadcastEnabled: async () => false,
      operatorTask: async () => undefined,
    });
    const alerts: { severity: string; event: string; detail: unknown }[] = [];
    const job = createWeeklyCampaignJob({
      database: app,
      flags: { isEnabled: async () => true },
      email: { queue: (input, connection) => queue.queue(input, connection) },
      alerts: {
        send: async ({ severity, event, detail }) => {
          alerts.push({ severity, event, detail });
        },
      },
      clock,
      tokenSecret: secret,
      schedule,
    });
    assert.deepEqual(await job.run(), { queued: 2, state: 'completed' });
    assert.deepEqual(alerts, []);
    const runs = await owner.list<{ iso_week: string; state: string }>(
      {
        text: 'SELECT iso_week, state FROM weekly_campaign_run ORDER BY iso_week',
      },
      20,
    );
    assert.deepEqual(
      runs.map((run) => ({ ...run })),
      [{ iso_week: '2026-W45', state: 'completed' }],
    );
    const queued = await owner.list<{
      subscriber_id: string;
      business_key: string;
      payload: Record<string, unknown>;
    }>(
      {
        text: `SELECT subscriber_id, business_key, payload FROM email_send
          WHERE template = 'weekly_campaign_update' ORDER BY subscriber_id`,
      },
      10,
    );
    assert.deepEqual(
      queued.map((row) => row.subscriber_id).sort(),
      [first.id, second.id].sort(),
    );
    for (const row of queued) {
      assert.equal(row.business_key, `weekly:2026-W45:${row.subscriber_id}`);
      assert.deepEqual(Object.keys(row.payload), ['status_token_id']);
    }

    // The queued update sends with no leaderboard behind it.
    const delivered: string[] = [];
    const sending = createEmailService(app, {
      clock,
      tokenSecret: secret,
      baseUrl: 'https://velskins.com',
      providers: new Map([
        [
          'brevo',
          {
            id: 'brevo',
            sendingDomain: broadcastDomain,
            capabilities: {
              broadcast: true,
              contactSync: true,
              dailyFreeCap: 300,
            },
            async send({ message }) {
              delivered.push(message.to);
              return { providerMessageId: randomUUID() };
            },
          },
        ],
      ]),
      renderers: new Map([
        [
          'weekly_campaign_update',
          createWeeklyTemplate({
            baseUrl: 'https://velskins.com',
            sendingDomain: broadcastDomain,
            data: fakeData({ confirmedReferrals: 0, giveawayEntries: 1 }),
            clock,
            launch: () => noLaunchAt,
          }),
        ],
      ]),
      isBroadcastEnabled: async () => true,
      operatorTask: async () => undefined,
    });
    assert.equal((await sending.dispatch(10)).sent, 2);
    assert.deepEqual(
      delivered.sort(),
      [`${first.id}@example.test`, `${second.id}@example.test`].sort(),
    );

    // Once the record has started, a later missed window raises its P2.
    now = new Date('2026-11-17T09:30:00Z');
    assert.deepEqual(await job.run(), { queued: 2, state: 'completed' });
    assert.deepEqual(alerts, [
      {
        severity: 'P2',
        event: 'weekly_campaign_window_missed',
        detail: { iso_week: '2026-W46' },
      },
    ]);
    const missed = await owner.readOne<{ state: string }>({
      text: 'SELECT state FROM weekly_campaign_run WHERE iso_week = $1',
      values: ['2026-W46'],
    });
    assert.equal(missed?.state, 'skipped');
    assert.equal(await count('leaderboard_snapshot'), '0');
  } finally {
    await app?.close();
    await owner.close();
    await admin.execute({ text: `DROP DATABASE "${name}" WITH (FORCE)` });
    await admin.close();
  }
});
