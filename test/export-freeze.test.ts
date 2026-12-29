// E6-03: the freeze 24 hours before `launch.at` (PL-OQ-15, founder
// 2026-12-28). One hard deadline: nothing confirmed at or after it makes a
// member, a referral or an exportable row, and the final export refuses to
// run unless the freeze held in the data it reads. SteamID64s are fixtures.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import type { APIContext } from 'astro';

import { joinCopy, signupCopy } from '../src/copy/join.ts';
import { createResendVerificationRoute } from '../src/pages/api/resend-verification.ts';
import { createSignupRoute } from '../src/pages/api/signup.ts';
import { createCampaignFlagRepository } from '../src/server/db/campaign-flags.ts';
import { openExportSnapshot } from '../src/server/db/export.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { createTransactionalRenderers } from '../src/server/email/transactional-templates.ts';
import {
  assertExportFrozen,
  ExportNotFrozenError,
} from '../src/server/export/freeze.ts';
import {
  prelaunchExportFiles,
  validateExportDirectory,
} from '../src/server/export/validate.ts';
import { createPartnerConfirmationService } from '../src/server/partner/confirm.ts';
import {
  getCampaignSettings,
  getFreezeAt,
  isFrozen,
} from '../src/server/settings/index.ts';
import type { SteamId64 } from '../src/server/steam/openid.ts';
import { createSteamRecheck } from '../src/server/steam/profile.ts';
import {
  assertFinalReminderWindow,
  createFinalReminderJob,
} from '../src/server/subscriber/final-reminder.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import { createVerificationReminderJob } from '../src/server/subscriber/reminder.ts';
import {
  createVerificationCompletionService,
  completeVerificationInTransaction,
  SignupsClosedError,
} from '../src/server/verification/complete.ts';
import { createVerificationService } from '../src/server/verification/service.ts';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { verificationCopy } from '../src/copy/verification.ts';
import { marketingOptInCopy } from '../src/copy/marketing.ts';
import { createMarketingRepository } from '../src/server/db/marketing.ts';
import {
  migratedDatabase,
  type MigratedDatabase,
} from './helpers/migrated-database.ts';
import {
  servedPageText,
  startRenderedSiteServer,
} from './helpers/rendered-site.mjs';
import {
  signedInMember,
  signupFixtureSession,
  submitMemberEmail,
} from './helpers/steam-member-fixture.ts';
import {
  createSteamSignInFixture,
  freshSteamId64,
  verifiedReferrer,
} from './helpers/steam-sign-in.ts';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const run = promisify(execFile);

const freezeLeadMs = 24 * 60 * 60 * 1_000;
const freezeAt = new Date('2027-01-14T12:00:00.000Z');
const launchAt = new Date(freezeAt.getTime() + freezeLeadMs);
const justBefore = new Date(freezeAt.getTime() - 1);
const dayBefore = new Date(freezeAt.getTime() - 24 * 60 * 60 * 1_000);
const joinedAt = new Date('2027-01-12T09:00:00.000Z');

let database: MigratedDatabase;
before(async () => {
  database = await migratedDatabase('e6-03-test');
});
after(async () => {
  await database.dispose();
});

const quietMail = { welcome: async () => false, receipt: async () => false };

async function memberRow(id: string) {
  return database.owner.readOne<{
    status: string;
    verified_at: Date | null;
    referral_code: string | null;
  }>({
    text: 'SELECT status, verified_at, referral_code FROM subscriber WHERE id = $1',
    values: [id],
  });
}

async function count(text: string, values: readonly unknown[] = []) {
  const row = await database.owner.readOne<{ n: number }>({
    text: `SELECT count(*)::int AS n FROM ${text}`,
    values: [...values],
  });
  return row?.n ?? 0;
}

/** The landing form's fields for a typed code. */
const typedCode = (code: string) => ({
  referral_code: code,
  referral_prefill: '',
});

const signInFixture = (now: Date, freeze: Date | null) =>
  createSteamSignInFixture({
    database: database.app,
    secret: 'e6-03-fixture-referral-signing-secret',
    clock: () => now,
    freezeAt: freeze,
    isEnabled: async (key) => key === 'referral.enabled',
  });

test('the freeze is 24 hours before launch.at, and there is none while launch.at is empty', async () => {
  // The shipped settings hold no launch time yet, so nothing is frozen.
  assert.equal(getCampaignSettings().launch.at, null);
  assert.equal(getFreezeAt(), null);
  assert.equal(isFrozen(new Date('2100-01-01T00:00:00.000Z')), false);

  assert.equal(isFrozen(justBefore, freezeAt), false);
  assert.equal(isFrozen(freezeAt, freezeAt), true);

  const directory = await settingsWithLaunch(launchAt);
  try {
    const settings = pathToFileURL(join(root, 'src/server/settings/index.ts'));
    const { stdout } = await run(
      process.execPath,
      [
        '--import',
        import.meta.resolve('tsx'),
        '--input-type=module',
        '--eval',
        `import { getFreezeAt } from ${JSON.stringify(settings.href)};
         process.stdout.write(getFreezeAt().toISOString());`,
      ],
      { cwd: directory },
    );
    assert.equal(stdout, freezeAt.toISOString());
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('a link confirms until the last millisecond, and from the freeze on it changes nothing', async () => {
  const flow = signInFixture(joinedAt, freezeAt);
  const referrer = await verifiedReferrer(database.app, joinedAt);
  const inTime = freshSteamId64();
  const tooLate = freshSteamId64();
  const links = [];
  for (const steamId64 of [inTime, tooLate]) {
    await flow.signIn(steamId64, typedCode(referrer.code));
    links.push(await submitEmail(steamId64));
  }
  const complete = (now: Date) =>
    createVerificationCompletionService(database.app, {
      clock: () => now,
      freezeAt,
      emailProducers: quietMail,
    });

  const [first, late] = links;
  assert.equal((await complete(justBefore)(first.token)).outcome, 'verified');
  const refused = await complete(freezeAt)(late.token);
  assert.deepEqual(refused, {
    outcome: 'closed',
    referralCode: null,
    referralStatus: null,
  });

  assert.equal((await memberRow(first.id))?.status, 'verified');
  assert.deepEqual(await memberRow(late.id), {
    status: 'pending',
    verified_at: null,
    referral_code: null,
  });
  const states = await database.owner.list<{ state: string }>(
    {
      text: `SELECT state FROM referral_edge WHERE referred_id = ANY ($1::uuid[])
        ORDER BY (referred_id = $2::uuid) DESC`,
      values: [[first.id, late.id], first.id],
    },
    3,
  );
  assert.deepEqual(
    states.map(({ state }) => state),
    ['confirmed', 'attributed'],
  );
  // The refusal rolled back: the token was not spent.
  assert.equal(
    await count(
      'verification_token WHERE subscriber_id = $1 AND consumed_at IS NOT NULL',
      [late.id],
    ),
    0,
  );
  // A link used in time still answers as success after the freeze.
  const replay = await complete(launchAt)(first.token);
  assert.equal(replay.outcome, 'already');
  assert.notEqual(replay.referralCode, null);
});

test('many late confirmations at once make no member', async () => {
  const members = [];
  for (let index = 0; index < 8; index += 1)
    members.push(await submitMemberEmail(database.app, joinedAt));
  const complete = createVerificationCompletionService(database.app, {
    clock: () => freezeAt,
    freezeAt,
    emailProducers: quietMail,
  });
  const results = await Promise.all(
    members.map(({ token }) => complete(token)),
  );
  assert.deepEqual(
    results.map(({ outcome }) => outcome),
    members.map(() => 'closed'),
  );
  assert.equal(
    await count(
      "subscriber WHERE id = ANY ($1::uuid[]) AND status = 'pending'",
      [members.map(({ id }) => id)],
    ),
    members.length,
  );
});

test('a partner confirmation makes no member from the freeze on', async () => {
  const member = await submitMemberEmail(database.app, joinedAt);
  // The shared step every confirmation runs, as the partner route calls it.
  await assert.rejects(
    withTransaction(database.app, (connection) =>
      completeVerificationInTransaction(connection, member.id, true, {
        clock: () => freezeAt,
        freezeAt,
        producers: quietMail as never,
      }),
    ),
    SignupsClosedError,
  );
  assert.equal((await memberRow(member.id))?.status, 'pending');

  // The partner service answers it as paused and leaves the link unspent.
  const partnerId = randomUUID();
  const link = await createVerificationService(database.app, {
    clock: () => joinedAt,
  }).issue(member.id, 'partner_application');
  await insertUnconfirmedApplication(partnerId, member.id, link.id);
  const confirm = createPartnerConfirmationService(database.app, {
    clock: () => freezeAt,
    freezeAt,
    isEnabled: async () => true,
    consumeIpRateLimit: async () => 1,
    emailProducers: quietMail as never,
  });
  assert.deepEqual(await confirm(link.token, 'prefix'), { kind: 'paused' });
  assert.equal((await memberRow(member.id))?.status, 'pending');
  assert.equal(
    await count('verification_token WHERE id = $1 AND consumed_at IS NULL', [
      link.id,
    ]),
    1,
  );
});

test('from the freeze on a new Steam account gets no member, referral or session; a member still signs in', async () => {
  const referrer = await verifiedReferrer(database.app, joinedAt);
  const newcomer = freshSteamId64();
  const edges = await count('referral_edge');
  const flow = signInFixture(freezeAt, freezeAt);
  const started = await flow.start(typedCode(referrer.code));
  assert.equal(await flow.callback(started, newcomer), '/?join=error-closed');
  assert.ok('error-closed' in joinCopy.error, 'the landing names the outcome');
  assert.equal(started.cookie.token(), undefined);
  assert.equal(await count('subscriber WHERE steam_id64 = $1', [newcomer]), 0);
  assert.equal(await count('referral_edge'), edges);

  assert.equal(await flow.signIn(referrer.steamId64), '/me');
  // One millisecond earlier the same visitor joins.
  assert.equal(await signInFixture(justBefore, freezeAt).signIn(newcomer), '/');
  assert.equal(await count('subscriber WHERE steam_id64 = $1', [newcomer]), 1);
});

test('the e-mail step and the resend close by the clock, with the flag still on', async () => {
  const outcome = async (now: Date) => {
    let work = 0;
    let elapsed = 0;
    const shared = {
      admit: async () => () => undefined,
      verifyTurnstile: async () => 'verified' as const,
      resolveSession: async () => signupFixtureSession as never,
      flagChallengeTimeout: async () => undefined,
      clock: () => now,
      freezeAt,
      monotonicClock: () => elapsed,
      sleep: async (milliseconds: number) => {
        elapsed += milliseconds;
      },
    };
    const signup = createSignupRoute({
      ...shared,
      isSignupEnabled: async () => true,
      consumeIpRateLimit: async () => 'ok',
      findMember: async () => signedInMember,
      ipPrefixPepper: 'e6-03-fixture-ip-prefix-pepper',
      signup: async () => {
        work += 1;
        return { kind: 'invalid_email' };
      },
    });
    const resend = createResendVerificationRoute({
      ...shared,
      findMember: async () => ({
        ...signedInMember,
        status: 'pending',
        email: 'person@example.test',
        email_normalised: 'person@example.test',
      }),
      consumeAddressRateLimit: async () => 'ok',
      consumeIpRateLimit: async () => 'ok',
      consumeMemberAddressRateLimit: async () => 'ok',
      resendVerification: async () => {
        work += 1;
        throw new Error('private resend work');
      },
    });
    const answers = [];
    for (const route of [signup, resend]) {
      const body = new FormData();
      body.set('turnstile_token', 'valid-token');
      body.set('csrf', signupFixtureSession.csrf);
      body.set('email', 'person@example.test');
      const response = await route({
        request: new Request('https://velskins.example/api/step', {
          method: 'POST',
          body,
        }),
        clientAddress: '192.0.2.1',
        cookies: {},
      } as unknown as APIContext);
      answers.push(await response.json());
    }
    return { work, answers };
  };
  assert.equal((await outcome(justBefore)).work, 2);
  assert.deepEqual(await outcome(freezeAt), {
    work: 0,
    answers: [
      { status: 'paused', message: signupCopy.closed },
      { status: 'paused', message: signupCopy.closed },
    ],
  });
});

test('reminders stop at the freeze, and the last one goes out only in the day before it', async () => {
  const member = await submitMemberEmail(
    database.app,
    new Date(freezeAt.getTime() - 2 * 60 * 60 * 1_000),
  );
  const reminders = () =>
    count(
      "email_send WHERE subscriber_id = $1 AND template = 'verification_reminder'",
      [member.id],
    );
  const job = (now: Date) =>
    createVerificationReminderJob(database.app, { clock: () => now, freezeAt });
  assert.deepEqual(await job(freezeAt).run(100), { queued: 0, scanned: 0 });
  assert.equal(await reminders(), 0);
  await job(justBefore).run(100);
  assert.equal(await reminders(), 1);

  assert.throws(() => assertFinalReminderWindow(justBefore, null), /empty/u);
  assert.throws(
    () =>
      assertFinalReminderWindow(new Date(dayBefore.getTime() - 1), freezeAt),
    /24 hours before the freeze/u,
  );
  assert.throws(
    () => assertFinalReminderWindow(freezeAt, freezeAt),
    /no longer counts/u,
  );
  assertFinalReminderWindow(dayBefore, freezeAt);
  assertFinalReminderWindow(justBefore, freezeAt);
  await createFinalReminderJob(database.app, () => justBefore).run(null);
  assert.equal(await reminders(), 2);
});

test('the limited-account re-check closes at the freeze', async () => {
  let asked = 0;
  const recheck = (now: Date) =>
    createSteamRecheck({
      database: database.app,
      flags: { isEnabled: async () => true },
      provider: {
        limited: async () => {
          asked += 1;
          return false;
        },
      },
      cooldownMinutes: 1,
      clock: () => now,
      freezeAt,
    });
  const steamId64 = freshSteamId64();
  await database.owner.execute({
    text: `INSERT INTO subscriber (id, steam_id64, status, email,
        email_normalised, email_domain, verified_at, steam_limited,
        steam_limited_ack_at, steam_checked_at)
      VALUES ($1, $2, 'verified', $3, $3, 'example.test', $4, true, $4, $4)`,
    values: [randomUUID(), steamId64, `${steamId64}@example.test`, joinedAt],
  });
  assert.deepEqual(await recheck(freezeAt).recheck(steamId64), {
    kind: 'disabled',
  });
  assert.equal(asked, 0);
  assert.deepEqual(await recheck(justBefore).recheck(steamId64), {
    kind: 'lifted',
  });
});

test('both confirmation e-mails name the deadline once it comes before the link expires', async () => {
  const mail = async (template: string, now: Date, freeze: Date | null) => {
    const renderer = createTransactionalRenderers({
      baseUrl: 'https://velskins.example',
      sendingDomain: 'mail.velskins.example',
      data: {} as never,
      clock: () => now,
      freezeAt: () => freeze,
    }).get(template);
    assert.ok(renderer);
    const rendered = await renderer.render({
      email: 'person@example.test',
      payload: { token_id: 'verify-id' },
      token: async () => 'fixture-token',
      unsubscribePageUrl: 'https://velskins.example/unsubscribe',
    } as never);
    return JSON.stringify(rendered);
  };
  const line = 'Confirm before 14 January 2027, 12:00 UTC.';
  const week = 7 * 24 * 60 * 60 * 1_000;
  for (const template of ['verification_test', 'verification_reminder']) {
    const at = new Date(freezeAt.getTime() - week);
    assert.ok((await mail(template, at, freezeAt)).includes(line), template);
    const earlier = new Date(at.getTime() - 1);
    assert.ok(
      !(await mail(template, earlier, freezeAt)).includes('Confirm before'),
    );
    assert.ok(!(await mail(template, at, null)).includes('Confirm before'));
  }
});

test('the freeze check names every problem, and passes only a frozen site', async () => {
  const site = await migratedDatabase('e6-03-check');
  const check = async (now: Date, freeze: Date | null) => {
    const snapshot = await openExportSnapshot(site.app);
    try {
      await assertExportFrozen(snapshot, freeze, now);
      return [];
    } catch (error) {
      if (!(error instanceof ExportNotFrozenError)) throw error;
      return error.problems;
    } finally {
      await snapshot.close();
    }
  };
  const flags = createCampaignFlagRepository(site.app);
  try {
    assert.match((await check(launchAt, null)).join(), /launch\.at is empty/u);
    assert.match(
      (await check(justBefore, freezeAt)).join(),
      /The freeze is at/u,
    );

    const member = await submitMemberEmail(site.app, joinedAt);
    await flags.set('signup.enabled', true, 'test');
    await flags.set('referral.enabled', true, 'test');
    assert.deepEqual(await check(freezeAt, freezeAt), [
      'signup.enabled is still on.',
      'referral.enabled is still on.',
    ]);
    await flags.set('signup.enabled', false, 'test');
    assert.deepEqual(await check(freezeAt, freezeAt), [
      'referral.enabled is still on.',
    ]);
    await flags.set('referral.enabled', false, 'test');
    assert.deepEqual(await check(freezeAt, freezeAt), []);

    // Data from after the freeze, as a moved launch date would leave it.
    const referrer = await verifiedReferrer(site.app, freezeAt);
    const late = [/^1 member\(s\) joined or confirmed after the freeze\.$/u];
    let problems = await check(launchAt, freezeAt);
    assert.equal(problems.length, late.length);
    assert.match(problems[0], late[0]);
    await site.owner.execute({
      text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state, created_at)
        VALUES ($1, $2, $3, 'attributed', $4)`,
      values: [randomUUID(), referrer.id, member.id, freezeAt],
    });
    problems = await check(launchAt, freezeAt);
    assert.deepEqual(problems.slice(1), [
      '1 referral(s) were made after the freeze.',
    ]);
    // The same rows are fine for a later freeze.
    assert.deepEqual(
      await check(launchAt, new Date(freezeAt.getTime() + 1)),
      [],
    );
  } finally {
    await site.dispose();
  }
});

test('the final export refuses an unfrozen site and leaves no files; frozen, it writes five valid ones', async () => {
  const site = await migratedDatabase('e6-03-final');
  const parent = await mkdtemp(join(tmpdir(), 'velskins-e6-03-'));
  const past = new Date(Date.now() - 60 * 60 * 1_000);
  const frozen = await settingsWithLaunch(
    new Date(past.getTime() + freezeLeadMs),
  );
  const open = await settingsWithLaunch(
    new Date(Date.now() + freezeLeadMs + 60 * 60 * 1_000),
  );
  // Plain Node, as in the release image: it only strips types, so syntax
  // that tsx alone accepts would fail on the server.
  const exportTo = (name: string, cwd: string, ...rest: string[]) =>
    run(
      process.execPath,
      [
        join(root, 'scripts/export-prelaunch.ts'),
        `--output=${join(parent, name)}`,
        ...rest,
      ],
      { cwd, env: { ...process.env, DATABASE_URL: site.databaseUrl } },
    );
  try {
    const member = await verifiedReferrer(
      site.app,
      new Date(past.getTime() - 24 * 60 * 60 * 1_000),
    );
    // E6-04: the news consent the member gave before the freeze is on the
    // final member line, with its exact stored time and version.
    const consentAt = new Date(past.getTime() - 23 * 60 * 60 * 1_000);
    await createMarketingRepository(site.app).grant(
      member.id,
      marketingOptInCopy.version,
      consentAt,
    );
    await assert.rejects(exportTo('final', root), /launch\.at is empty/u);
    await assert.rejects(exportTo('final', open), /The freeze is at/u);
    const flags = createCampaignFlagRepository(site.app);
    await flags.set('signup.enabled', true, 'test');
    await assert.rejects(
      exportTo('final', frozen),
      /signup\.enabled is still on/u,
    );
    assert.deepEqual(await readdir(parent), []);

    await flags.set('signup.enabled', false, 'test');
    const final = await exportTo('final', frozen);
    assert.match(final.stderr, /Final export: the freeze held\./u);
    assert.equal(JSON.parse(final.stdout)['members.jsonl'], 1);
    const [memberLine] = (
      await readFile(join(parent, 'final', 'members.jsonl'), 'utf8')
    )
      .split('\n')
      .filter((text) => text !== '')
      .map((text) => JSON.parse(text) as Record<string, unknown>);
    assert.equal(memberLine?.memberId, member.id);
    assert.deepEqual(memberLine?.marketingConsent, {
      givenAt: consentAt.toISOString().replace(/Z$/u, '000Z'),
      version: marketingOptInCopy.version,
    });
    assert.equal(
      (
        await validateExportDirectory(
          join(parent, 'final'),
          prelaunchExportFiles,
        )
      ).valid,
      true,
    );
    const rehearsal = await exportTo('rehearsal', root, '--rehearsal');
    assert.match(rehearsal.stderr, /Never hand these files over/u);
    for (const { name } of prelaunchExportFiles)
      assert.equal(
        await readFile(join(parent, 'rehearsal', name), 'utf8'),
        await readFile(join(parent, 'final', name), 'utf8'),
        name,
      );
  } finally {
    for (const directory of [parent, frozen, open])
      await rm(directory, { recursive: true, force: true });
    await site.dispose();
  }
});

/** A working directory whose `config/` holds the settings with this launch. */
async function settingsWithLaunch(at: Date): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'velskins-e6-03-config-'));
  await mkdir(join(directory, 'config'));
  for (const file of await readdir(join(root, 'config'))) {
    if (!file.endsWith('.json')) continue;
    const text = await readFile(join(root, 'config', file), 'utf8');
    const settings = JSON.parse(text);
    if (file === 'campaign.json') settings.launch.at = at.toISOString();
    await writeFile(
      join(directory, 'config', file),
      file === 'campaign.json' ? JSON.stringify(settings) : text,
    );
  }
  return directory;
}

/** The e-mail step for an account that has already signed in with Steam. */
async function submitEmail(steamId64: string) {
  const delivered: { token?: string } = {};
  const result = await createSignupService(database.app, {
    clock: () => joinedAt,
    screenEmailDomain: async () => ({ flags: [] }),
    raiseFraudFlag: async () => undefined,
    sendVerificationMail: async ({ verificationUrl }) => {
      delivered.token =
        new URL(verificationUrl).searchParams.get('token') ?? undefined;
    },
  })({
    steamId64: steamId64 as SteamId64,
    email: `member-${steamId64}@example.test`,
    verificationUrl: (value) => `https://velskins.test/verify?token=${value}`,
  });
  assert.equal(result.kind, 'created');
  assert.ok('subscriber' in result && delivered.token !== undefined);
  return { id: result.subscriber.id, token: delivered.token };
}

async function insertUnconfirmedApplication(
  id: string,
  subscriberId: string,
  tokenId: string,
) {
  await database.owner.execute({
    text: `INSERT INTO partner (id, subscriber_id, status, status_changed_at,
        submitted_at, confirmation_token_id, social_handles,
        promotion_platforms, follower_range, contact_method, no_gambling)
      VALUES ($1, $2, 'unconfirmed', $3, $3, $4, '{"tiktok":"@handle"}',
        ARRAY['tiktok'], '5000_19999', 'email', true)`,
    values: [id, subscriberId, joinedAt, tokenId],
  });
}

test('the built site says the waitlist closed once the freeze has passed, with the flags still on', async () => {
  await ensureAppBuild();
  const passed = new Date(Date.now() - 60 * 60 * 1_000);
  const ahead = new Date(Date.now() + 60 * 60 * 1_000);
  const pages = async (freeze: Date) => {
    // The same build, run from a directory with its own launch time.
    const directory = await settingsWithLaunch(
      new Date(freeze.getTime() + freezeLeadMs),
    );
    await symlink(join(root, 'dist'), join(directory, 'dist'));
    const site = await startRenderedSiteServer({
      label: 'E6-03 freeze',
      root: directory,
      flags: { 'signup.enabled': true, 'auth.steam': true },
    });
    try {
      const origin = `http://127.0.0.1:${site.port}`;
      const link = await fetch(`${origin}/verify`, {
        method: 'POST',
        headers: { origin },
        body: new URLSearchParams({ token: 'a'.repeat(43) }),
      });
      return {
        landing: await servedPageText(site.port, '/'),
        link: await link.text(),
      };
    } finally {
      await site.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  };
  // One after the other: two migrations at once collide on the shared role.
  const open = await pages(ahead);
  const closed = await pages(passed);
  assert.ok(!open.landing.includes(joinCopy.closed));
  assert.ok(open.link.includes(verificationCopy.invalid));
  assert.ok(closed.landing.includes(joinCopy.closed));
  // Members can still sign in.
  assert.match(closed.landing, /action="\/auth\/steam\/start"/u);
  assert.ok(closed.link.includes(verificationCopy.closed));
  assert.ok(!closed.link.includes(verificationCopy.invalid));
});
