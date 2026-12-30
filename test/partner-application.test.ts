import {
  createPartnerIntakeJob,
  recordPartnerIntake,
} from '../src/server/partner/intake.ts';
// E11.7-05: the partner application, against a real database. The Tests line:
// Turnstile-first and rate limit · the field schema · each conditional rule ·
// the refused code (the no-JavaScript round trip itself is in
// test/partner-pages-rendered.test.mjs) · confirmation creating or linking a
// member · unconfirmed expiry · DSR reconciliation · the purge · flag off.
// The forbidden-copy red path is the `partner-copy-forbidden` entry of
// test/fixtures/security/gates.json.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPartnerFixture,
  insertPartner,
  testEmailApplication,
} from './helpers/partner-review-fixture.ts';

import { eventRegistry } from '../src/server/analytics/registry.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createFraudFlagRepository } from '../src/server/db/fraud-flag.ts';
import { partnerPurgeBatchLimit } from '../src/server/db/partner.ts';
import { createPartnerRepository } from '../src/server/db/partner.ts';
import type { PartnerIntakeRow } from '../src/server/db/partner-intake.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createPurgeJobRunRepository } from '../src/server/db/purge-job-run.ts';
import { subjectExportTables } from '../src/server/db/dsr-export.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { exportSubject } from '../src/server/dsr/export.ts';
import { createErasureService } from '../src/server/dsr/service.ts';
import {
  createPartnerApplicationHandler,
  createPartnerApplicationProcessor,
  createPartnerSubmitService,
  partnerConfirmationBusinessKey,
  partnerReceivedBusinessKey,
  type PartnerApplicationHandlerDependencies,
} from '../src/server/partner/application.ts';
import {
  partnerApplicationIpLimit,
  partnerApplicationIpWindowMs,
  partnerApplicationStrictIpLimit,
} from '../src/server/partner/config.ts';
import { createPartnerConfirmationService } from '../src/server/partner/confirm.ts';
import {
  parsePartnerApplication,
  partnerApplicationFieldNames,
  readPartnerApplicationValues,
} from '../src/server/partner/fields.ts';
import { createPartnerApplicationPurgeJob } from '../src/server/partner/retention.ts';
import { createPartnerCommandHandler } from '../src/server/partner/review-http.ts';
import { createPartnerReviewService } from '../src/server/partner/review.ts';
import { createCampaignFlagRepository } from '../src/server/db/campaign-flags.ts';
import { consumeRateLimit } from '../src/server/ratelimit/consume.ts';
import { createUnverifiedExpiryJob } from '../src/server/subscriber/expiry.ts';
import { createFinalReminderJob } from '../src/server/subscriber/final-reminder.ts';
import { createRecordedPurgeJob } from '../src/server/subscriber/purge-run.ts';
import { submitMemberEmail } from './helpers/steam-member-fixture.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';
import { createVerificationReminderJob } from '../src/server/subscriber/reminder.ts';
import type { TurnstileOutcome } from '../src/server/turnstile/verify.ts';
import {
  deriveEmailToken,
  emailTokenSecret,
} from '../src/server/verification/token-derivation.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const DAY_MS = 24 * 60 * 60 * 1_000;
const submittedAt = new Date('2026-11-22T10:00:00.000Z');
const giveawayRules = {
  rulesVersion: 'VAL-GW-LAUNCH-20261126-r1',
  sha256: '47f6a7662f6884d92498e296adf53aa69a7de4265acec0f47179bad8fbf7f722',
};

interface Fixture {
  readonly owner: DatabasePool;
  readonly app: DatabasePool;
  dispose(): Promise<void>;
}

async function createFixture(): Promise<Fixture> {
  const name = `velskins_e1175_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = applicationRolePassword;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const owner = createPool(ownerUrl.toString());
  await runMigrations(owner, {
    applicationRolePassword,
    release: 'e11-7-05-test',
  });
  const app = createPool(appUrl.toString());
  await createCampaignFlagRepository(app).set(
    'partners.enabled',
    true,
    'test:partners',
  );
  return {
    owner,
    app,
    async dispose() {
      await app.close();
      await owner.close();
      await admin.list(
        {
          text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          values: [name],
        },
        10,
      );
      await admin.execute({ text: `DROP DATABASE "${name}"` });
      await admin.close();
    },
  };
}

function applicationForm(
  overrides: Record<string, string | readonly string[] | null> = {},
): FormData {
  const fields: Record<string, string | readonly string[] | null> = {
    turnstile_token: 'turnstile-ok',
    handle_tiktok: '@maya',
    handle_youtube: '@mayayoutube',
    email_address: 'maya@example.test',
    contact_method: 'email',
    promotion_platforms: ['tiktok', 'youtube'],
    follower_range: '20000_49999',
    application_note: 'Short videos about selling skins.',
    no_gambling: 'yes',
    ...overrides,
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value === null) continue;
    for (const entry of typeof value === 'string' ? [value] : value)
      form.append(key, entry);
  }
  return form;
}

const allowAll = async () => ({ flags: [] as const });

function realHandler(
  fixture: Fixture,
  overrides: Partial<PartnerApplicationHandlerDependencies> & {
    readonly turnstile?: TurnstileOutcome;
    readonly clock?: () => Date;
    /** E9-01: each `partner_applied` the processor fires. */
    readonly onTrack?: (name: string, props: unknown) => void;
  } = {},
) {
  const clock = overrides.clock ?? (() => submittedAt);
  const handler = createPartnerApplicationHandler({
    verifyTurnstile: async () => overrides.turnstile ?? 'verified',
    isEnabled: async () => true,
    hashIpPrefix: (address) =>
      createHash('sha256').update(`prefix:${address}`).digest(),
    consumeIpRateLimit: (prefixHash, now, strict) =>
      consumeRateLimit(
        fixture.app,
        `partner:apply:ip:${strict ? 'strict:' : ''}${prefixHash}`,
        partnerApplicationIpWindowMs,
        now,
      ),
    submit: createPartnerSubmitService(fixture.app, {
      clock,
      screenEmailDomain: allowAll,
    }),
    clock,
    monotonicClock: () => 0,
    sleep: async () => undefined,
    ...overrides,
  });
  const work = createPartnerIntakeJob(fixture.app, {
    clock,
    isEnabled: async () => true,
    application: createPartnerApplicationProcessor(fixture.app, {
      clock,
      raiseFraudFlag: async () => undefined,
      async flagChallengeTimeout(subscriberId, connection) {
        await createFraudFlagRepository(connection).insertChallengeTimeoutFlag({
          id: randomUUID(),
          subscriberId,
        });
      },
      analytics: {
        track: async (name, props) => {
          overrides.onTrack?.(name, props);
        },
      },
    }),
    reportFailure: async () => assert.fail('unexpected application failure'),
  });
  return async (...args: Parameters<typeof handler>) => {
    const result = await handler(...args);
    await work.run();
    return result;
  };
}

function confirmation(
  fixture: Fixture,
  options: {
    readonly clock?: () => Date;
    readonly enabled?: () => boolean;
    readonly giveawayOpen?: boolean;
  } = {},
) {
  const clock = options.clock ?? (() => submittedAt);
  return createPartnerConfirmationService(fixture.app, {
    clock,
    isEnabled: async () => options.enabled?.() ?? true,
    consumeIpRateLimit: (prefixHash, now) =>
      consumeRateLimit(
        fixture.app,
        `partner:confirm:ip:${prefixHash}`,
        partnerApplicationIpWindowMs,
        now,
      ),
    giveaway: {
      flags: {
        isEnabled: async (key) =>
          key === 'giveaway.open' && options.giveawayOpen === true,
      },
      currentRules: () => giveawayRules,
    },
  });
}

/** The plaintext confirmation link token of an application. */
async function confirmationToken(
  fixture: Fixture,
  email: string,
): Promise<string> {
  const row = await fixture.owner.readOne<{ id: string }>({
    text: `SELECT p.confirmation_token_id AS id FROM partner p
      JOIN subscriber s ON s.id = p.subscriber_id
      WHERE s.email_normalised = $1 ORDER BY p.submitted_at DESC, p.id`,
    values: [email],
  });
  assert.ok(row?.id, `${email} has a confirmation token`);
  return deriveEmailToken(row.id, process.env.EMAIL_TOKEN_SECRET!);
}

async function subscriberRow(fixture: Fixture, email: string) {
  return fixture.owner.readOne<{
    id: string;
    status: string;
    verified_at: Date | null;
    referral_code: string | null;
  }>({
    text: `SELECT id, status, verified_at, referral_code
      FROM subscriber WHERE email_normalised = $1`,
    values: [email],
  });
}

async function partnerRows(fixture: Fixture, subscriberId: string) {
  return fixture.owner.list<{
    id: string;
    status: string;
    created_subscriber: boolean;
    applied_at: Date | null;
    requested_code: string | null;
  }>(
    {
      text: `SELECT id, status, created_subscriber, applied_at, requested_code
        FROM partner WHERE subscriber_id = $1 ORDER BY submitted_at, id`,
      values: [subscriberId],
    },
    20,
  );
}

async function templates(fixture: Fixture, subscriberId: string) {
  return (
    await fixture.owner.list<{ template: string; business_key: string }>(
      {
        text: `SELECT template, business_key FROM email_send
          WHERE subscriber_id = $1 ORDER BY created_at, template`,
        values: [subscriberId],
      },
      50,
    )
  ).map((row) => row.template);
}

async function insertSubscriber(
  fixture: Fixture,
  email: string,
  status: string,
  createdAt = submittedAt,
): Promise<string> {
  const id = randomUUID();
  await fixture.owner.execute({
    text: `INSERT INTO subscriber (id, email, email_normalised, email_domain,
        status, created_at, verified_at, referral_code)
      VALUES ($1, $2, $2, 'example.test', $3, $4,
        CASE WHEN $3 = 'verified' THEN $4::timestamptz END,
        CASE WHEN $3 = 'verified' THEN $5 END)`,
    values: [
      id,
      email,
      status,
      createdAt,
      `V${randomUUID().replaceAll('-', '').slice(0, 11).toUpperCase().replaceAll('0', 'G').replaceAll('1', 'H')}`,
    ],
  });
  return id;
}

test('Turnstile is verified before any other work, then the flag, then the rate limit', async () => {
  const calls: string[] = [];
  const handler = (turnstile: TurnstileOutcome) =>
    createPartnerApplicationHandler({
      async verifyTurnstile() {
        calls.push('turnstile');
        return turnstile;
      },
      async isEnabled() {
        calls.push('flag');
        return true;
      },
      hashIpPrefix: () => Buffer.from('prefix'),
      async consumeIpRateLimit() {
        calls.push('rate');
        return 1;
      },
      async submit() {
        calls.push('submit');
        return { kind: 'accepted' };
      },
      monotonicClock: () => 0,
      sleep: async () => undefined,
    });

  assert.equal(
    (
      await handler('verified')(
        applicationForm({ turnstile_token: null }),
        '203.0.113.9',
      )
    ).kind,
    'challenge_failed',
  );
  assert.deepEqual(calls, [], 'a missing token reaches nothing');
  assert.equal(
    (await handler('rejected')(applicationForm(), '203.0.113.9')).kind,
    'challenge_failed',
  );
  assert.deepEqual(
    calls,
    ['turnstile'],
    'a rejected token reaches nothing else',
  );
  calls.length = 0;
  assert.equal(
    (await handler('verified')(applicationForm(), '203.0.113.9')).kind,
    'accepted',
  );
  assert.deepEqual(calls, ['turnstile', 'flag', 'rate', 'submit']);
});

test('the application is rate-limited per hashed prefix, strictly and flagged when Turnstile is unavailable', async () => {
  const fixture = await createFixture();
  try {
    const handler = realHandler(fixture);
    for (let attempt = 1; attempt <= partnerApplicationIpLimit; attempt += 1) {
      assert.equal(
        (
          await handler(
            applicationForm({ email_address: `rate-${attempt}@example.test` }),
            '203.0.113.10',
          )
        ).kind,
        'accepted',
        `attempt ${attempt}`,
      );
    }
    const limited = await handler(
      applicationForm({ email_address: 'rate-over@example.test' }),
      '203.0.113.10',
    );
    assert.equal(limited.kind, 'rate_limited');
    assert.equal(await subscriberRow(fixture, 'rate-over@example.test'), null);
    // The address is unattributable: limited, never let through.
    assert.equal(
      (
        await realHandler(fixture, { hashIpPrefix: () => null })(
          applicationForm({ email_address: 'no-prefix@example.test' }),
          'not-an-address',
        )
      ).kind,
      'rate_limited',
    );

    const unavailable = realHandler(fixture, { turnstile: 'unavailable' });
    for (
      let attempt = 1;
      attempt <= partnerApplicationStrictIpLimit;
      attempt += 1
    ) {
      assert.equal(
        (
          await unavailable(
            applicationForm({
              email_address: `strict-${attempt}@example.test`,
            }),
            '198.51.100.20',
          )
        ).kind,
        'accepted',
      );
    }
    assert.equal(
      (
        await unavailable(
          applicationForm({ email_address: 'strict-over@example.test' }),
          '198.51.100.20',
        )
      ).kind,
      'rate_limited',
    );
    const flagged = await subscriberRow(fixture, 'strict-1@example.test');
    const flag = await fixture.owner.readOne<{ kind: string }>({
      text: 'SELECT kind FROM fraud_flag WHERE subscriber_id = $1',
      values: [flagged?.id],
    });
    assert.equal(flag?.kind, 'challenge_timeout');
  } finally {
    await fixture.dispose();
  }
});

test('the field schema is exactly the brief’s fields, with no address, phone, payout or tax field', async () => {
  const fixture = await createFixture();
  try {
    const columns = (
      await fixture.owner.list<{ column_name: string }>(
        {
          text: `SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'partner'
            ORDER BY column_name`,
        },
        100,
      )
    ).map((row) => row.column_name);
    const lifecycle = [
      'id',
      'subscriber_id',
      'status',
      'status_changed_at',
      'submitted_at',
      'applied_at',
      'created_subscriber',
      'confirmation_token_id',
      'personal_data_purged_at',
      'created_at',
      // E11.7-06: the founder's contract record and notes, set by command.
      'contract_sent_at',
      'contract_signed_at',
      'contract_version',
      'contract_reference',
      'notes',
    ];
    const dashboardColumns = [
      // E11.7-09: link binding and preferences set on the private dashboard.
      'dashboard_token_id',
      'display_name',
      // E11.7-10: the disclosure version accepted with the display name.
      'display_name_disclosure_version',
      'nonessential_email_enabled',
      'show_on_leaderboard',
    ];
    // The form's controls, less the email (the linked subscriber's own).
    assert.deepEqual(partnerApplicationFieldNames, [
      'handle_x',
      'handle_youtube',
      'handle_twitch',
      'handle_kick',
      'handle_tiktok',
      'handle_instagram',
      'handle_discord',
      'handle_reddit',
      'handle_other',
      'promotion_platforms',
      'follower_range',
      'contact_method',
      'email_address',
      'discord_username',
      'whatsapp_number',
      'telegram_username',
      'application_note',
      'no_gambling',
    ]);
    const applicationColumns = [
      'full_name',
      'country_of_residence',
      'partner_type',
      'channels',
      'handles',
      'audience_size',
      'promotion_plan',
      'requested_code',
      'programme_terms_agreed',
      'company_name',
      'legacy_application',
      'steam_id64',
      'social_handles',
      'promotion_platforms',
      'follower_range',
      'contact_method',
      'contact_value',
      'application_note',
      'no_gambling',
    ];
    assert.deepEqual(
      columns,
      [...lifecycle, ...applicationColumns, ...dashboardColumns].sort(),
    );
    for (const column of columns)
      assert.doesNotMatch(
        column,
        /address|street|postcode|zip|phone|mobile|payout|bank|iban|paypal|tax|vat|invoice/iu,
        column,
      );
    // The country lives on partner (ADR-026; E4-09 item 12 drops the award record's country) and, from E4-14, on giveaway_entry_country, the answer a member gives when entering Giveaway 1.
    const countryColumns = await fixture.owner.list<{ table_name: string }>(
      {
        text: `SELECT table_name FROM information_schema.columns
          WHERE table_schema = 'public' AND column_name LIKE '%country%'
          ORDER BY table_name`,
      },
      20,
    );
    assert.deepEqual(
      countryColumns.map((row) => row.table_name),
      ['giveaway_entry_country', 'partner'],
    );
    // No analytics event can carry it.
    for (const [name, definition] of Object.entries(eventRegistry))
      for (const property of Object.keys(definition.properties))
        assert.doesNotMatch(property, /country/iu, `${name}.${property}`);
    // Unknown controls are ignored, never stored.
    const values = readPartnerApplicationValues(
      applicationForm({ phone: '+46 70 000 00 00', street: 'Main Street 1' }),
    );
    assert.equal(JSON.stringify(values).includes('Main Street'), false);
    assert.equal(JSON.stringify(values).includes('+46'), false);
  } finally {
    await fixture.dispose();
  }
});

test('the note is optional, and the chosen contact and no-gambling confirmation are required', async () => {
  const parse = (overrides: Record<string, string | string[] | null>) =>
    parsePartnerApplication(
      readPartnerApplicationValues(applicationForm(overrides)),
    );
  const noNote = parse({ application_note: null });
  assert.ok(noNote.ok);
  assert.equal(noNote.fields.details.note, null);
  const note = parse({ application_note: 'More detail' });
  assert.ok(note.ok);
  assert.equal(note.fields.details.note, 'More detail');
  const empty = parsePartnerApplication(
    readPartnerApplicationValues(new FormData()),
  );
  assert.equal(empty.ok, false);
  assert.deepEqual(Object.keys(empty.ok ? {} : empty.errors).sort(), [
    'contact_method',
    'follower_range',
    'no_gambling',
    'promotion_platforms',
  ]);
  const invalid = parse({
    follower_range: 'huge',
    application_note: 'x'.repeat(501),
  });
  assert.deepEqual(invalid.ok ? {} : invalid.errors, {
    follower_range: 'invalid',
    application_note: 'too_long',
  });
  const platforms = parse({ promotion_platforms: ['myspace'] });
  assert.deepEqual(platforms.ok ? {} : platforms.errors, {
    promotion_platforms: 'invalid',
  });
  const subset = parse({ promotion_platforms: ['discord'] });
  assert.deepEqual(subset.ok ? {} : subset.errors, {
    promotion_platforms: 'invalid',
  });
  for (const [method, field, value] of [
    ['discord', 'discord_username', 'maya.discord'],
    ['whatsapp', 'whatsapp_number', '+15550101234'],
    ['telegram', 'telegram_username', '@maya_test'],
  ] as const) {
    const missing = parse({ contact_method: method });
    assert.deepEqual(missing.ok ? {} : missing.errors, { [field]: 'required' });
    const filled = parse({ contact_method: method, [field]: value });
    assert.ok(filled.ok);
    assert.deepEqual(filled.fields.contact, { method, value });
  }
  const fixture = await createFixture();
  try {
    const subscriberId = await insertSubscriber(
      fixture,
      'db-kind@example.test',
      'pending',
    );
    await assert.rejects(
      fixture.app.execute({
        text: `INSERT INTO partner (id, subscriber_id, status_changed_at, submitted_at, partner_type,
        social_handles, promotion_platforms, follower_range, contact_method, no_gambling)
        VALUES ($1, $2, $3, $3, 'standard', '{"tiktok":"@fixture"}',
          ARRAY['tiktok'], 'under_5000', 'email', true)`,
        values: [randomUUID(), subscriberId, submittedAt],
      }),
      { code: '23514' },
    );
  } finally {
    await fixture.dispose();
  }
});

test('a refused application retains typed values and writes nothing', async () => {
  const fixture = await createFixture();
  try {
    const handler = realHandler(fixture);
    const outcome = await handler(
      applicationForm({
        email_address: 'refused@example.test',
        no_gambling: null,
      }),
      '192.0.2.30',
    );
    assert.equal(outcome.kind, 'refused');
    assert.deepEqual(outcome.errors, { no_gambling: 'required' });
    assert.equal(outcome.values.email_address, 'refused@example.test');
    assert.equal(outcome.values.handle_tiktok, '@maya');
    assert.deepEqual(outcome.values.promotion_platforms, ['tiktok', 'youtube']);
    assert.equal(await subscriberRow(fixture, 'refused@example.test'), null);
    assert.equal(
      (await handler(applicationForm(), '192.0.2.30')).kind,
      'accepted',
    );
    const stored = await fixture.owner.readOne({
      text: `SELECT requested_code, partner_type, EXISTS (
          SELECT 1 FROM referral_code WHERE owner_kind = 'partner') AS registered FROM partner`,
    });
    assert.deepEqual(stored, {
      requested_code: null,
      partner_type: null,
      registered: false,
    });
  } finally {
    await fixture.dispose();
  }
});

test('non-email contacts enter review directly and a timed-out challenge records nothing', async () => {
  const fixture = await createFixture();
  try {
    const eventNames: unknown[] = [];
    const unavailable = realHandler(fixture, {
      turnstile: 'unavailable',
      onTrack: (name) => eventNames.push(name),
    });
    const rejectedContacts = [
      ['discord', 'discord_username', 'maya.discord'],
      ['whatsapp', 'whatsapp_number', '+15552020149'],
      ['telegram', 'telegram_username', '@maya_telegram'],
    ] as const;
    for (const [method, field, value] of rejectedContacts) {
      const timeout = await unavailable(
        applicationForm({ contact_method: method, [field]: value }),
        '192.0.2.37',
      );
      assert.equal(timeout.kind, 'unavailable');
      assert.equal(timeout.values[field], value);
    }
    for (const table of ['partner', 'subscriber', 'fraud_flag', 'email_send']) {
      assert.equal(
        await fixture.owner.readOne({ text: `SELECT 1 FROM ${table}` }),
        null,
      );
    }
    assert.equal(eventNames.length, 0);
    const form = applicationForm({
      contact_method: 'discord',
      discord_username: 'maya.discord',
    });
    const submit = createPartnerSubmitService(fixture.app, {
      clock: () => submittedAt,
      screenEmailDomain: allowAll,
      analytics: {
        track: async (name) => {
          eventNames.push(name);
        },
      },
    });
    const handler = realHandler(fixture, { submit });
    assert.equal((await handler(form, '192.0.2.37')).kind, 'accepted');
    assert.deepEqual(eventNames, ['partner_applied']);
    assert.deepEqual(
      await fixture.owner.readOne({
        text: 'SELECT subscriber_id, status, contact_method, contact_value FROM partner',
      }),
      {
        subscriber_id: null,
        status: 'applied',
        contact_method: 'discord',
        contact_value: 'maya.discord',
      },
    );
    assert.equal(
      await fixture.owner.readOne({ text: 'SELECT 1 FROM subscriber' }),
      null,
    );
    assert.equal(
      (
        await unavailable(
          applicationForm({ email_address: 'fallback@example.test' }),
          '192.0.2.38',
        )
      ).kind,
      'accepted',
    );
    assert.deepEqual(
      await fixture.owner.readOne({
        text: "SELECT kind FROM fraud_flag WHERE kind = 'challenge_timeout'",
      }),
      { kind: 'challenge_timeout' },
    );
    assert.deepEqual(eventNames, ['partner_applied', 'partner_applied']);
  } finally {
    await fixture.dispose();
  }
});

test('the application accepts a submission with no age field and refuses one that sends it (E2-05)', async () => {
  const fixture = await createFixture();
  try {
    const handler = realHandler(fixture);
    for (const value of ['yes', '']) {
      const outcome = await handler(
        applicationForm({
          email_address: 'aged@example.test',
          age_confirmed: value,
        }),
        '192.0.2.31',
      );
      assert.equal(outcome.kind, 'refused', value);
      if (outcome.kind !== 'refused') continue;
      assert.deepEqual(outcome.errors, {});
      assert.equal(outcome.values.handle_tiktok, '@maya');
    }
    assert.equal(await subscriberRow(fixture, 'aged@example.test'), null);
    const stored = async () =>
      await fixture.owner.readOne<{ partners: string; intake: string }>({
        text: `SELECT (SELECT count(*) FROM partner)::text AS partners,
                        (SELECT count(*) FROM partner_form_intake)::text AS intake`,
      });
    assert.deepEqual(await stored(), { partners: '0', intake: '0' });

    assert.equal(
      (await handler(applicationForm(), '192.0.2.31')).kind,
      'accepted',
    );
    assert.notEqual(await subscriberRow(fixture, 'maya@example.test'), null);
    assert.equal((await stored())?.partners, '1');
  } finally {
    await fixture.dispose();
  }
});

test('confirmation creates or links a member: new, existing pending, existing verified, and a neutral answer otherwise', async () => {
  const fixture = await createFixture();
  try {
    const handler = realHandler(fixture);
    const confirm = confirmation(fixture, { giveawayOpen: true });
    const later = new Date(submittedAt.getTime() + 60 * 60 * 1_000);

    // 1. A new address: a pending subscriber is created, and confirming the
    // application's link is its double opt-in. It becomes a member like any
    // waitlist signup.
    assert.equal(
      (
        await handler(
          applicationForm({ email_address: 'new@example.test' }),
          '192.0.2.1',
        )
      ).kind,
      'accepted',
    );
    const created = await subscriberRow(fixture, 'new@example.test');
    assert.equal(created?.status, 'pending');
    const [unconfirmed] = await partnerRows(fixture, created!.id);
    assert.equal(unconfirmed?.status, 'unconfirmed');
    assert.equal(unconfirmed?.created_subscriber, true);
    assert.deepEqual(await templates(fixture, created!.id), [
      'partner_application_confirm',
    ]);
    // Unconfirmed, it is no confirmed member and cannot be moved to applied.
    await assert.rejects(
      fixture.app.execute({
        text: `UPDATE partner SET status = 'applied', applied_at = $2,
          status_changed_at = $2 WHERE id = $1`,
        values: [unconfirmed!.id, later],
      }),
      /an email application must have a confirmed contact/u,
    );
    const token = await confirmationToken(fixture, 'new@example.test');
    // GET never consumes: the token is consumed only by this POST service.
    assert.deepEqual(await confirm(token, 'prefix-a'), { kind: 'confirmed' });
    const verified = await subscriberRow(fixture, 'new@example.test');
    assert.equal(verified?.status, 'verified');
    assert.notEqual(verified?.referral_code, null);
    const [applied] = await partnerRows(fixture, created!.id);
    assert.equal(applied?.status, 'applied');
    assert.notEqual(applied?.applied_at, null);
    assert.deepEqual((await templates(fixture, created!.id)).sort(), [
      'partner_application_confirm',
      'partner_application_received',
      'welcome',
    ]);
    const entry = await fixture.owner.readOne<{ method: string }>({
      text: 'SELECT method FROM giveaway_entry WHERE subscriber_id = $1',
      values: [created!.id],
    });
    assert.equal(entry, null);
    // A replay is the same success and repeats nothing.
    assert.deepEqual(await confirm(token, 'prefix-a'), { kind: 'confirmed' });
    assert.equal((await templates(fixture, created!.id)).length, 3);
    const keys = await fixture.owner.list<{ business_key: string }>(
      {
        text: `SELECT business_key FROM email_send WHERE template LIKE 'partner_%'
          AND subscriber_id = $1 ORDER BY business_key`,
        values: [created!.id],
      },
      10,
    );
    assert.deepEqual(
      keys.map((row) => row.business_key).sort(),
      [
        partnerConfirmationBusinessKey(applied!.id),
        partnerReceivedBusinessKey(applied!.id),
      ].sort(),
    );

    // 2. An existing pending waitlist signup is linked, not created.
    const pendingId = await insertSubscriber(
      fixture,
      'pending@example.test',
      'pending',
    );
    assert.equal(
      (
        await handler(
          applicationForm({ email_address: 'Pending@Example.test' }),
          '192.0.2.2',
        )
      ).kind,
      'accepted',
    );
    const [linkedPending] = await partnerRows(fixture, pendingId);
    assert.equal(linkedPending?.created_subscriber, false);
    assert.deepEqual(
      await confirm(
        await confirmationToken(fixture, 'pending@example.test'),
        'prefix-b',
      ),
      { kind: 'confirmed' },
    );
    assert.equal(
      (await subscriberRow(fixture, 'pending@example.test'))?.status,
      'verified',
    );
    assert.equal((await partnerRows(fixture, pendingId))[0]?.status, 'applied');

    // 3. An existing verified member is linked unchanged.
    const verifiedId = await insertSubscriber(
      fixture,
      'verified@example.test',
      'verified',
      new Date('2026-10-02T00:00:00.000Z'),
    );
    const before = await subscriberRow(fixture, 'verified@example.test');
    assert.equal(
      (
        await handler(
          applicationForm({ email_address: 'verified@example.test' }),
          '192.0.2.3',
        )
      ).kind,
      'accepted',
    );
    assert.deepEqual(
      await confirm(
        await confirmationToken(fixture, 'verified@example.test'),
        'prefix-c',
      ),
      { kind: 'confirmed' },
    );
    assert.deepEqual(
      await subscriberRow(fixture, 'verified@example.test'),
      before,
    );
    assert.equal(
      (await partnerRows(fixture, verifiedId))[0]?.status,
      'applied',
    );
    assert.deepEqual(await templates(fixture, verifiedId), [
      'partner_application_confirm',
      'partner_application_received',
    ]);
    // A second application from a member with a confirmed one: the same
    // neutral answer, with no row and no mail.
    assert.equal(
      (
        await realHandler(fixture, {
          clock: () => new Date(submittedAt.getTime() + DAY_MS),
        })(
          applicationForm({ email_address: 'verified@example.test' }),
          '192.0.2.4',
        )
      ).kind,
      'accepted',
    );
    assert.equal((await partnerRows(fixture, verifiedId)).length, 1);

    // 4. Any other status gets the same neutral answer, with no mail.
    for (const status of [
      'expired',
      'unsubscribed',
      'bounced',
      'disqualified',
    ]) {
      const email = `${status}@example.test`;
      const id = await insertSubscriber(fixture, email, status);
      const outcome = await handler(
        applicationForm({ email_address: email }),
        '192.0.2.5',
      );
      assert.deepEqual(outcome, { kind: 'accepted' }, status);
      assert.deepEqual(await partnerRows(fixture, id), [], status);
      assert.deepEqual(await templates(fixture, id), [], status);
      const tokens = await fixture.owner.readOne<{ count: string }>({
        text: 'SELECT count(*)::text AS count FROM verification_token WHERE subscriber_id = $1',
        values: [id],
      });
      assert.equal(tokens?.count, '0', status);
    }
  } finally {
    await fixture.dispose();
  }
});

test('an unconfirmed application expires with its link, gets no waitlist reminders, and its subscriber expires by the 30-day sweep', async () => {
  const fixture = await createFixture();
  try {
    // A waitlist signup made earlier keeps its reminders.
    const waitlistId = await insertSubscriber(
      fixture,
      'waitlist@example.test',
      'pending',
    );
    await realHandler(fixture)(
      applicationForm({ email_address: 'unconfirmed@example.test' }),
      '192.0.2.40',
    );
    const applicant = await subscriberRow(fixture, 'unconfirmed@example.test');
    assert.ok(applicant);
    // The subscriber insert uses PostgreSQL's wall clock. Align the row with
    // the test clock before running the jobs that age it by created_at.
    await fixture.owner.execute({
      text: 'UPDATE subscriber SET created_at = $2 WHERE id = $1',
      values: [applicant.id, submittedAt],
    });
    const token = await confirmationToken(fixture, 'unconfirmed@example.test');

    const dayLater = () => new Date(submittedAt.getTime() + 4 * DAY_MS);
    const reminders = await createVerificationReminderJob(fixture.app, {
      clock: dayLater,
    }).run(100);
    assert.ok(reminders.queued > 0);
    assert.deepEqual(await templates(fixture, applicant.id), [
      'partner_application_confirm',
    ]);
    assert.ok(
      (await templates(fixture, waitlistId)).includes('verification_reminder'),
    );

    // The final reminder before freeze passes it over too.
    const final = await createFinalReminderJob(fixture.app, dayLater).run(
      null,
      100,
    );
    assert.equal(final.queued, 1);
    assert.deepEqual(await templates(fixture, applicant.id), [
      'partner_application_confirm',
    ]);
    const finalKeys = await fixture.owner.list<{ subscriber_id: string }>(
      {
        text: `SELECT subscriber_id FROM email_send
          WHERE business_key LIKE 'verify-reminder-final:%'
            AND template = 'verification_reminder'`,
      },
      10,
    );
    assert.deepEqual(
      finalKeys.map((row) => row.subscriber_id),
      [waitlistId],
    );

    // After its seven days the link confirms nothing.
    const expiredAt = () => new Date(submittedAt.getTime() + 8 * DAY_MS);
    assert.deepEqual(
      await confirmation(fixture, { clock: expiredAt })(token, 'prefix-e'),
      { kind: 'invalid' },
    );
    assert.equal(
      (await subscriberRow(fixture, 'unconfirmed@example.test'))?.status,
      'pending',
    );
    assert.equal(
      (await partnerRows(fixture, applicant.id))[0]?.status,
      'unconfirmed',
    );
    // It is never listed for review: nothing past unconfirmed exists.
    const reviewable = await fixture.owner.readOne<{ count: string }>({
      text: `SELECT count(*)::text AS count FROM partner WHERE status <> 'unconfirmed'`,
    });
    assert.equal(reviewable?.count, '0');

    // The subscriber the application created expires by the existing sweep.
    await createUnverifiedExpiryJob(fixture.app, {
      clock: () => new Date(submittedAt.getTime() + 31 * DAY_MS),
    }).run(100);
    assert.equal(
      (await subscriberRow(fixture, 'unconfirmed@example.test'))?.status,
      'expired',
    );
  } finally {
    await fixture.dispose();
  }
});

test('the DSR export carries the member’s applications, and erasure clears every personal field', async () => {
  const fixture = await createFixture();
  try {
    await realHandler(fixture)(
      applicationForm({
        email_address: 'dsr@example.test',
        application_note: 'DSR Media',
      }),
      '192.0.2.50',
    );
    const token = await confirmationToken(fixture, 'dsr@example.test');
    assert.deepEqual(await confirmation(fixture)(token, 'prefix-dsr'), {
      kind: 'confirmed',
    });
    const subject = await subscriberRow(fixture, 'dsr@example.test');
    assert.ok(subject);
    assert.equal(subjectExportTables.partner, 'subscriber_id=$1');

    const intakeAt = new Date(submittedAt.getTime() + DAY_MS);
    for (const email of ['dsr@example.test', 'separate@example.test']) {
      assert.equal(
        await recordPartnerIntake(
          fixture.app,
          {
            email,
            kind: 'application',
            application: testEmailApplication(email),
            ipPrefixHash: Buffer.alloc(32, 1),
            screenNoMx: false,
            challengeTimedOut: false,
          },
          intakeAt,
          emailTokenSecret(),
        ),
        true,
      );
    }

    const lines: string[] = [];
    for await (const line of exportSubject(fixture.app, subject.id))
      lines.push(line);
    const intake = lines
      .map((line) => JSON.parse(line))
      .filter(({ table }) => table === 'partner_form_intake');
    assert.deepEqual(
      intake.map(({ data }) => data?.email_normalised),
      ['dsr@example.test'],
    );
    const rows = lines
      .map(
        (line) =>
          JSON.parse(line) as { table: string; data: Record<string, unknown> },
      )
      .filter((row) => row.table === 'partner');
    assert.equal(rows.length, 1);
    const columns = await fixture.owner.list<{ column_name: string }>(
      {
        text: `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'partner'
          ORDER BY column_name`,
      },
      100,
    );
    assert.deepEqual(
      Object.keys(rows[0]!.data).sort(),
      columns.map((column) => column.column_name),
    );
    assert.deepEqual(rows[0]!.data.social_handles, {
      tiktok: '@maya',
      youtube: '@mayayoutube',
    });

    const erasure = createErasureService(fixture.app, {
      clock: () => submittedAt,
      alerts: { send: async () => undefined },
      deleteContact: async () => undefined,
    });
    await withTransaction(fixture.app, (connection) =>
      erasure.request(connection, subject.id),
    );
    assert.deepEqual(
      await fixture.owner.list(
        {
          text: 'SELECT email_normalised FROM partner_form_intake ORDER BY email_normalised',
        },
        10,
      ),
      [{ email_normalised: 'separate@example.test' }],
    );
    assert.equal(await erasure.run(), 1);
    const erased = await fixture.owner.readOne<Record<string, unknown>>({
      text: 'SELECT * FROM partner',
    });
    assert.ok(erased);
    for (const column of [
      'subscriber_id',
      'confirmation_token_id',
      'full_name',
      'country_of_residence',
      'channels',
      'handles',
      'audience_size',
      'promotion_plan',
      'requested_code',
      'company_name',
      'social_handles',
      'promotion_platforms',
      'follower_range',
      'contact_method',
      'contact_value',
      'application_note',
      'no_gambling',
      'programme_terms_agreed',
    ])
      assert.equal(erased[column], null, column);
    assert.notEqual(erased.personal_data_purged_at, null);
    const after: string[] = [];
    for await (const line of exportSubject(fixture.app, subject.id))
      after.push(line);
    assert.equal(
      after.some((line) => line.startsWith('{"table":"partner"')),
      false,
    );
  } finally {
    await fixture.dispose();
  }
});

test('the retention purge clears rejected and unconfirmed applications after 90 days, batch-capped and recorded', async () => {
  const fixture = await createFixture();
  try {
    const old = new Date(submittedAt.getTime() - 91 * DAY_MS);
    const recent = new Date(submittedAt.getTime() - 10 * DAY_MS);
    const insert = async (
      label: string,
      status: 'unconfirmed' | 'applied' | 'rejected',
      at: Date,
    ) => {
      const subscriberId = await insertSubscriber(
        fixture,
        `${label}@example.test`,
        status === 'unconfirmed' ? 'pending' : 'verified',
        at,
      );
      const id = randomUUID();
      await fixture.owner.execute({
        text: `INSERT INTO partner (id, subscriber_id, status, status_changed_at,
            submitted_at, applied_at, social_handles, promotion_platforms,
            follower_range, contact_method, no_gambling, application_note)
          VALUES ($1, $2, $3, $4, $4,
            CASE WHEN $3 = 'unconfirmed' THEN NULL ELSE $4::timestamptz END,
            '{"other":"@example"}', ARRAY['other'], 'under_5000', 'email', true, $5)`,
        values: [id, subscriberId, status, at, label],
      });
      return id;
    };
    const oldUnconfirmed = await insert('old-unconfirmed', 'unconfirmed', old);
    const oldRejected = await insert('old-rejected', 'rejected', old);
    const thirdOld = await insert('old-unconfirmed-2', 'unconfirmed', old);
    const recentUnconfirmed = await insert('recent', 'unconfirmed', recent);
    const oldApplied = await insert('old-applied', 'applied', old);

    const job = createRecordedPurgeJob(
      createPartnerApplicationPurgeJob(fixture.app, {
        clock: () => submittedAt,
      }),
      createPurgeJobRunRepository(fixture.app),
      'partner_application_purge',
      () => submittedAt,
    );
    // The batch cap: two rows now, the third on the next run.
    assert.equal(await job.run(2), 2);
    assert.equal(await job.run(2), 1);
    assert.equal(await job.run(2), 0);
    const purged = async (id: string) =>
      (await fixture.owner.readOne<{
        purged: boolean;
        application_note: string | null;
        subscriber_id: string | null;
        status: string;
      }>({
        text: `SELECT personal_data_purged_at IS NOT NULL AS purged,
            application_note, subscriber_id, status FROM partner WHERE id = $1`,
        values: [id],
      }))!;
    for (const id of [oldUnconfirmed, oldRejected, thirdOld]) {
      const row = await purged(id);
      assert.equal(row.purged, true);
      assert.equal(row.application_note, null);
      assert.equal(row.subscriber_id, null);
    }
    assert.equal((await purged(oldRejected)).status, 'rejected');
    assert.equal((await purged(recentUnconfirmed)).purged, false);
    assert.equal((await purged(oldApplied)).purged, false);
    await assert.rejects(
      createPartnerRepository(fixture.app).purgeRetired(
        submittedAt,
        submittedAt,
        partnerPurgeBatchLimit + 1,
      ),
      RangeError,
    );
    const run = await fixture.owner.readOne<{
      last_outcome: string;
      rows_purged: number;
    }>({
      text: `SELECT last_outcome, rows_purged FROM purge_job_run
        WHERE job_key = 'partner_application_purge'`,
    });
    assert.deepEqual(run, { last_outcome: 'succeeded', rows_purged: 0 });
  } finally {
    await fixture.dispose();
  }
});

test('flag off pauses applications honestly and accepts nothing, and a paused confirmation keeps its link', async () => {
  const fixture = await createFixture();
  try {
    let enabled = false;
    const handler = realHandler(fixture, { isEnabled: async () => enabled });
    assert.deepEqual(
      await handler(
        applicationForm({ email_address: 'paused@example.test' }),
        '192.0.2.60',
      ),
      { kind: 'paused' },
    );
    assert.equal(await subscriberRow(fixture, 'paused@example.test'), null);
    const buckets = await fixture.owner.readOne<{ count: string }>({
      text: 'SELECT count(*)::text AS count FROM rate_limit_bucket',
    });
    assert.equal(buckets?.count, '0', 'paused before the rate limit');

    enabled = true;
    await handler(
      applicationForm({ email_address: 'paused@example.test' }),
      '192.0.2.60',
    );
    const token = await confirmationToken(fixture, 'paused@example.test');
    enabled = false;
    const confirm = confirmation(fixture, { enabled: () => enabled });
    assert.deepEqual(await confirm(token, 'prefix-p'), { kind: 'paused' });
    assert.equal(
      (await subscriberRow(fixture, 'paused@example.test'))?.status,
      'pending',
    );
    enabled = true;
    assert.deepEqual(await confirm(token, 'prefix-p'), { kind: 'confirmed' });
  } finally {
    await fixture.dispose();
  }
});

test('a suppressed address is accepted neutrally, and the intake worker creates nothing for it and raises no alert', async () => {
  const fixture = await createFixture();
  try {
    const email = 'suppressedapplicant@example.test';
    await fixture.owner.execute({
      text: `INSERT INTO suppression (email_normalised, reason, source)
        VALUES ($1, 'manual', 'test')`,
      values: [email],
    });
    // realHandler drains the intake worker after the submission, and its
    // failure alert is assert.fail.
    assert.deepEqual(
      await realHandler(fixture)(
        applicationForm({ email_address: email }),
        '192.0.2.61',
      ),
      { kind: 'accepted' },
    );
    assert.equal(await subscriberRow(fixture, email), null);
    const left = await fixture.owner.readOne<{
      partners: string;
      intake: string;
      sends: string;
    }>({
      text: `SELECT (SELECT count(*) FROM partner)::text AS partners,
        (SELECT count(*) FROM partner_form_intake)::text AS intake,
        (SELECT count(*) FROM email_send)::text AS sends`,
    });
    assert.deepEqual(left, { partners: '0', intake: '0', sends: '0' });
  } finally {
    await fixture.dispose();
  }
});

test('confirmation consumes its token first and is rate-limited per hashed prefix', async () => {
  const fixture = await createFixture();
  try {
    await realHandler(fixture)(
      applicationForm({ email_address: 'confirm-rate@example.test' }),
      '192.0.2.70',
    );
    const token = await confirmationToken(fixture, 'confirm-rate@example.test');
    const confirm = confirmation(fixture);
    for (let attempt = 0; attempt < 5; attempt += 1)
      assert.deepEqual(await confirm('not-a-real-link', 'prefix-r'), {
        kind: 'invalid',
      });
    assert.deepEqual(await confirm(token, 'prefix-r'), {
      kind: 'rate_limited',
    });
    // The limited attempt rolled back: the link still works elsewhere.
    assert.equal(
      (await subscriberRow(fixture, 'confirm-rate@example.test'))?.status,
      'pending',
    );
    assert.deepEqual(await confirm(token, 'prefix-other'), {
      kind: 'confirmed',
    });
    assert.deepEqual(await confirm(token, ''), { kind: 'rate_limited' });
  } finally {
    await fixture.dispose();
  }
});

test('a concurrent double submission creates one subscriber, one application and one link', async () => {
  const fixture = await createFixture();
  try {
    const handler = realHandler(fixture);
    const outcomes = await Promise.all([
      handler(
        applicationForm({ email_address: 'twice@example.test' }),
        '192.0.2.80',
      ),
      handler(
        applicationForm({ email_address: 'twice@example.test' }),
        '192.0.2.81',
      ),
    ]);
    assert.deepEqual(outcomes, [{ kind: 'accepted' }, { kind: 'accepted' }]);
    const subscribers = await fixture.owner.readOne<{ count: string }>({
      text: `SELECT count(*)::text AS count FROM subscriber
        WHERE email_normalised = 'twice@example.test'`,
    });
    assert.equal(subscribers?.count, '1');
    const subscriber = await subscriberRow(fixture, 'twice@example.test');
    assert.equal((await partnerRows(fixture, subscriber!.id)).length, 1);
    assert.deepEqual(await templates(fixture, subscriber!.id), [
      'partner_application_confirm',
    ]);
  } finally {
    await fixture.dispose();
  }
});

test('each recorded application fires one partner_applied after its commit, and a refused, skipped or failed one fires none', async () => {
  const fixture = await createFixture();
  try {
    const events: Array<{ name: string; props: unknown }> = [];
    // Read on another connection when the event fires: an application still
    // inside its transaction would not be visible there.
    const visible: Array<Promise<string | undefined>> = [];
    const onTrack = (name: string, props: unknown) => {
      events.push({ name, props });
      visible.push(
        fixture.owner
          .readOne<{ count: string }>({
            text: 'SELECT count(*)::text AS count FROM partner',
          })
          .then((row) => row?.count),
      );
    };
    const handler = realHandler(fixture, { onTrack });

    assert.deepEqual(
      await handler(
        applicationForm({ email_address: 'applied-once@example.test' }),
        '192.0.2.90',
      ),
      { kind: 'accepted' },
    );
    assert.deepEqual(events, [{ name: 'partner_applied', props: {} }]);
    assert.deepEqual(await Promise.all(visible), ['1']);

    // A concurrent double submission records one application: one event.
    await Promise.all([
      handler(
        applicationForm({ email_address: 'applied-twice@example.test' }),
        '192.0.2.91',
      ),
      handler(
        applicationForm({ email_address: 'applied-twice@example.test' }),
        '192.0.2.92',
      ),
    ]);
    assert.equal(events.length, 2);

    // A refused submission fires none, and neither does one the intake job
    // turns away before processing.
    assert.equal(
      (
        await realHandler(fixture, { onTrack, turnstile: 'rejected' })(
          applicationForm({ email_address: 'refused@example.test' }),
          '192.0.2.93',
        )
      ).kind,
      'challenge_failed',
    );
    await insertSubscriber(fixture, 'left@example.test', 'unsubscribed');
    assert.deepEqual(
      await handler(
        applicationForm({ email_address: 'left@example.test' }),
        '192.0.2.94',
      ),
      { kind: 'accepted' },
    );
    assert.equal(events.length, 2);

    // Processing that fails after recording rolls back and fires none.
    const processor = createPartnerApplicationProcessor(fixture.app, {
      clock: () => submittedAt,
      raiseFraudFlag: async () => undefined,
      analytics: {
        track: async (name, props) => {
          onTrack(name, props);
        },
      },
    });
    // The processor's own skips fire none: an applicant whose status it does
    // not take, and one who already has a live application.
    const skipped = parsePartnerApplication(
      readPartnerApplicationValues(applicationForm({})),
    );
    assert.ok(skipped.ok);
    const intakeFor = (email: string): PartnerIntakeRow => ({
      id: randomUUID(),
      email_normalised: email,
      kind: 'application',
      application: {
        ...skipped.fields,
        contact: { method: 'email', value: email },
      },
      ip_prefix_hash: createHash('sha256').update('skip').digest(),
      challenge_timed_out: false,
      screen_no_mx: false,
      received_at: submittedAt,
      expires_at: new Date(submittedAt.getTime() + DAY_MS),
      attempts: 0,
    });
    // Confirm the first application, so it is live.
    assert.deepEqual(
      await confirmation(fixture)(
        await confirmationToken(fixture, 'applied-once@example.test'),
        'prefix-live',
      ),
      { kind: 'confirmed' },
    );
    for (const email of ['left@example.test', 'applied-once@example.test']) {
      assert.equal(
        await withTransaction(fixture.app, (connection) =>
          processor(connection, intakeFor(email)),
        ),
        undefined,
        email,
      );
    }
    assert.equal(events.length, 2);

    const failures: string[] = [];
    const parsed = parsePartnerApplication(
      readPartnerApplicationValues(
        applicationForm({ email_address: 'rolled-back@example.test' }),
      ),
    );
    assert.ok(parsed.ok);
    await createPartnerSubmitService(fixture.app, {
      clock: () => submittedAt,
      screenEmailDomain: allowAll,
    })(
      {
        fields: parsed.fields,
        signupIpPrefixHash: createHash('sha256').update('rb').digest(),
        challengeTimedOut: false,
        challengeToken: 'rolled-back-token',
      },
      () => undefined,
    );
    await createPartnerIntakeJob(fixture.app, {
      clock: () => submittedAt,
      isEnabled: async () => true,
      application: async (connection, intake) => {
        await processor(connection, intake);
        throw new Error('synthetic failure after the application was written');
      },
      reportFailure: async () => {
        failures.push('intake_failed');
      },
    }).run();
    assert.deepEqual(failures, [], 'the failed attempt is scheduled for retry');
    assert.equal(
      await subscriberRow(fixture, 'rolled-back@example.test'),
      null,
    );
    assert.equal(events.length, 2);
    assert.deepEqual(await Promise.all(visible), ['1', '2']);
  } finally {
    await fixture.dispose();
  }
});

test('repeat partner intake reuses its e-mail-only row', async (t) => {
  const f = await createFixture();
  t.after(() => f.dispose());
  const handler = realHandler(f);
  const email = 'repeat-intake@example.test';
  const submit = () =>
    handler(applicationForm({ email_address: email }), '192.0.2.90');
  assert.deepEqual(await submit(), { kind: 'accepted' });
  const row = await f.owner.readOne({
    text: 'SELECT id, steam_id64 FROM subscriber WHERE email_normalised=$1',
    values: [email],
  });
  assert.ok(row);
  assert.equal(row.steam_id64, null);
  assert.deepEqual(await submit(), { kind: 'accepted' });
  assert.deepEqual(
    await f.owner.list(
      {
        text: 'SELECT id, steam_id64 FROM subscriber WHERE email_normalised=$1',
        values: [email],
      },
      10,
    ),
    [row],
  );
});

for (const status of ['verified', 'pending'] as const) {
  test(`partner intake uses its own subscriber when the same address is ${status} on Steam`, async (t) => {
    const f = await createFixture();
    t.after(() => f.dispose());
    const email = 'shared-intake@example.test';
    const member = await submitMemberEmail(f.app, submittedAt, { email });
    if (status === 'verified') {
      const complete = createVerificationCompletionService(f.app, {
        clock: () => submittedAt,
      });
      assert.equal((await complete(member.token)).outcome, 'verified');
    }
    const steamRow = () =>
      f.owner.readOne({
        text: 'SELECT * FROM subscriber WHERE id=$1',
        values: [member.id],
      });
    const before = await steamRow();
    assert.equal(before?.status, status);
    const handler = realHandler(f);
    assert.deepEqual(
      await handler(applicationForm({ email_address: email }), '192.0.2.91'),
      { kind: 'accepted' },
    );
    const token = await confirmationToken(f, email);
    assert.deepEqual(await confirmation(f)(token, 'shared-intake'), {
      kind: 'confirmed',
    });
    assert.deepEqual(await steamRow(), before);
    const owner = await f.owner.readOne({
      text: `SELECT s.id, s.steam_id64, s.status, p.subscriber_id, v.subscriber_id AS token_subject
           FROM partner p
           JOIN subscriber s ON s.id=p.subscriber_id
           JOIN verification_token v ON v.id=p.confirmation_token_id
           WHERE s.email_normalised=$1`,
      values: [email],
    });
    assert.ok(owner);
    assert.notEqual(owner.id, member.id);
    assert.equal(owner.steam_id64, null);
    assert.equal(owner.status, 'verified');
    assert.equal(owner.token_subject, owner.id);
    assert.equal((await partnerRows(f, member.id)).length, 0);
    assert.equal(
      await f.owner.readOne({
        text: "SELECT id FROM verification_token WHERE subscriber_id=$1 AND purpose='partner_application'",
        values: [member.id],
      }),
      null,
    );
  });
}

test('partner intake survives restart, retries four times, and purges expired work', async () => {
  const f = await createFixture();
  try {
    const input = {
      kind: 'application',
      application: testEmailApplication('intakeretry@example.test'),
      ipPrefixHash: Buffer.alloc(32, 1),
      screenNoMx: false,
      email: 'intakeretry@example.test',
      challengeTimedOut: false,
    } as const;
    let now = submittedAt;
    let attempts = 0;
    const alerts: string[] = [];
    const job = () =>
      createPartnerIntakeJob(f.app, {
        clock: () => now,
        reportFailure: async () => {
          alerts.push('intake_failed');
        },
        application: async () => {
          attempts += 1;
          throw new Error('synthetic transient failure');
        },
        isEnabled: async () => true,
      });
    assert.equal(
      await recordPartnerIntake(f.app, input, now, emailTokenSecret()),
      true,
    );
    assert.equal(
      await recordPartnerIntake(f.app, input, now, emailTokenSecret()),
      false,
    );
    assert.equal(attempts, 0);
    const receipt = () =>
      f.owner.readOne<{ attempts: number; next_attempt_at: Date }>({
        text: 'SELECT attempts, next_attempt_at FROM partner_form_intake',
      });

    for (const [index, minutes] of [1, 5, 30, 120].entries()) {
      await Promise.all([job().run(), job().run()]);
      const next = new Date(now.getTime() + minutes * 60_000);
      assert.deepEqual(await receipt(), {
        attempts: index + 1,
        next_attempt_at: next,
      });
      now = new Date(next.getTime() - 1);
      await job().run();
      assert.equal(attempts, index + 1);
      now = next;
    }
    await job().run();
    assert.equal(attempts, 5);
    assert.equal(await receipt(), null);
    assert.deepEqual(alerts, ['intake_failed']);

    await recordPartnerIntake(f.app, input, now, emailTokenSecret());
    now = new Date(now.getTime() + 24 * 60 * 60_000);
    await job().run();
    assert.equal(attempts, 5);
    assert.equal(await receipt(), null);

    // Flag off at processing time: the receipt completes silently, with no
    // membership work and no alert.
    assert.equal(
      await recordPartnerIntake(
        f.app,
        {
          ...input,
          email: 'intakepaused@example.test',
          application: testEmailApplication('intakepaused@example.test'),
        },
        now,
        emailTokenSecret(),
      ),
      true,
    );
    await createPartnerIntakeJob(f.app, {
      clock: () => now,
      reportFailure: async () => assert.fail('unexpected paused alert'),
      application: async () => assert.fail('unexpected paused application'),
      isEnabled: async () => false,
    }).run();
    assert.equal(await receipt(), null);
    assert.deepEqual(alerts, ['intake_failed']);
  } finally {
    await f.dispose();
  }
});

test('a second application confirmed after the first answers confirmed, on first use and replay, and stays unconfirmed', async () => {
  const fixture = await createFixture();
  try {
    const email = 'second@example.test';
    await realHandler(fixture)(
      applicationForm({ email_address: email }),
      '192.0.2.90',
    );
    const first = await confirmationToken(fixture, email);
    // The mail window has passed when the second submission arrives.
    await realHandler(fixture, {
      clock: () => new Date(submittedAt.getTime() + DAY_MS),
    })(
      applicationForm({ email_address: email, requested_code: 'SECXNDCXDE' }),
      '192.0.2.91',
    );
    const second = await confirmationToken(fixture, email);
    assert.notEqual(first, second);
    const confirm = confirmation(fixture);
    assert.deepEqual(await confirm(first, 'prefix-s1'), { kind: 'confirmed' });
    assert.deepEqual(await confirm(second, 'prefix-s2'), { kind: 'confirmed' });
    assert.deepEqual(await confirm(second, 'prefix-s3'), { kind: 'confirmed' });
    const subscriber = await subscriberRow(fixture, email);
    assert.deepEqual(
      (await partnerRows(fixture, subscriber!.id)).map((row) => row.status),
      ['applied', 'unconfirmed'],
    );
    assert.equal(
      (await templates(fixture, subscriber!.id)).filter(
        (template) => template === 'partner_application_received',
      ).length,
      1,
    );
  } finally {
    await fixture.dispose();
  }
});

test('0081 converts the retired partner type and channel and drops the personal fields', async (t) => {
  const migrations = fileURLToPath(
    new URL('../src/server/db/migrations/', import.meta.url),
  );
  const legacy = await mkdtemp(join(tmpdir(), 'velskins-before-0081-'));
  t.after(() => rm(legacy, { recursive: true, force: true }));
  await cp(migrations, legacy, {
    recursive: true,
    filter: (path) => path === migrations || basename(path) < '0081-',
  });
  const through0081 = await mkdtemp(join(tmpdir(), 'velskins-through-0081-'));
  t.after(() => rm(through0081, { recursive: true, force: true }));
  await cp(migrations, through0081, {
    recursive: true,
    filter: (path) => path === migrations || basename(path) < '0082-',
  });

  const fixture = await createPartnerFixture('before-e2-04', legacy);
  t.after(() => fixture.dispose());
  const { owner } = fixture;
  const mixed = await insertPartner(fixture, { legacyAgeColumn: true });
  const retiredChannelOnly = await insertPartner(fixture, {
    status: 'active',
    legacyAgeColumn: true,
  });
  const purged = await insertPartner(fixture, {
    status: 'unconfirmed',
    legacyAgeColumn: true,
  });

  await owner.execute({
    text: `UPDATE partner
      SET partner_type = 'student_ambassador', university = 'Example College',
          student_email = 'course@example.test', channels = $2
      WHERE id = $1`,
    values: [
      mixed.id,
      ['tiktok', 'campus_offline', 'youtube', 'campus_offline'],
    ],
  });
  await owner.execute({
    text: 'UPDATE partner SET channels = $2 WHERE id = $1',
    values: [retiredChannelOnly.id, ['campus_offline']],
  });
  await owner.execute({
    text: `UPDATE partner SET subscriber_id = NULL, full_name = NULL,
      country_of_residence = NULL, channels = NULL, handles = NULL,
      audience_size = NULL, promotion_plan = NULL, requested_code = NULL,
      age_confirmed = NULL, programme_terms_agreed = NULL,
      personal_data_purged_at = $2 WHERE id = $1`,
    values: [purged.id, submittedAt],
  });

  assert.deepEqual(
    await runMigrations(owner, {
      applicationRolePassword,
      directory: through0081,
      release: 'e2-04',
    }),
    ['0081-remove-student-ambassadors.sql'],
  );
  const read = (id: string) =>
    owner.readOne({
      text: 'SELECT partner_type, channels FROM partner WHERE id = $1',
      values: [id],
    });
  assert.deepEqual(await read(mixed.id), {
    partner_type: 'standard',
    channels: ['tiktok', 'youtube'],
  });
  assert.deepEqual(await read(retiredChannelOnly.id), {
    partner_type: 'creator',
    channels: ['other'],
  });
  assert.deepEqual(await read(purged.id), {
    partner_type: 'creator',
    channels: null,
  });

  for (const [column, values, constraint] of [
    [
      'partner_type',
      ['student_ambassador', 'unexpected'],
      'partner_type_value',
    ],
    ['channels', [['campus_offline'], ['unexpected']], 'partner_channels'],
  ] as const) {
    for (const value of values) {
      await assert.rejects(
        owner.execute({
          text: `UPDATE partner SET ${column} = $2 WHERE id = $1`,
          values: [mixed.id, value],
        }),
        { code: '23514', constraint },
      );
    }
  }
  await assert.rejects(
    owner.execute({
      text: "UPDATE partner SET notes = 'Must stay erased' WHERE id = $1",
      values: [purged.id],
    }),
    { code: '23514', constraint: 'partner_purged_fields' },
  );
  assert.deepEqual(
    await owner.list(
      {
        text: `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'partner'
          AND column_name IN ('university', 'student_email')`,
      },
      2,
    ),
    [],
  );
});

async function beforePartnerSteamLink() {
  const migrations = fileURLToPath(
    new URL('../src/server/db/migrations/', import.meta.url),
  );
  const legacy = await mkdtemp(join(tmpdir(), 'velskins-before-partner-link-'));
  try {
    await cp(migrations, legacy, {
      recursive: true,
      filter: (path) => path === migrations || basename(path) < '0091-',
    });
    const fixture = await createPartnerFixture('before-E4-06', legacy);
    return {
      ...fixture,
      migrate: () =>
        runMigrations(fixture.owner, {
          applicationRolePassword,
          release: 'E4-06',
        }),
    };
  } finally {
    await rm(legacy, { recursive: true, force: true });
  }
}

test('the E4-06 migration refuses while either kind of intake is unexpired', async (t) => {
  const f = await beforePartnerSteamLink();
  t.after(f.dispose);

  for (const kind of ['recovery', 'application']) {
    const id = randomUUID();
    await f.owner.execute({
      text: `INSERT INTO partner_form_intake
        (id, kind, email_normalised, application, ip_prefix_hash, received_at, next_attempt_at, challenge_timed_out, screen_no_mx)
        VALUES ($1, $2, 'queued@example.test', $3, $4, $5, $5, false, false)`,
      values: [
        id,
        kind,
        kind === 'application' ? '{"fullName":"Queued"}' : null,
        kind === 'application' ? Buffer.alloc(32, 1) : null,
        new Date('2099-01-01T00:00:00Z'),
      ],
    });
    const row = () =>
      f.owner.readOne({
        text: 'SELECT * FROM partner_form_intake WHERE id = $1',
        values: [id],
      });
    const before = await row();
    await assert.rejects(
      f.migrate(),
      /requires draining unexpired partner form intake/u,
    );
    assert.deepEqual(await row(), before);
    assert.equal(
      await f.owner.readOne({
        text: "SELECT filename FROM migration_ledger WHERE filename = '0091-partner-steam-link.sql'",
      }),
      null,
    );
    await f.owner.execute({
      text: 'DELETE FROM partner_form_intake WHERE id = $1',
      values: [id],
    });
  }
  assert.deepEqual(await f.migrate(), [
    '0091-partner-steam-link.sql',
    '0092-leaderboard-public-name.sql',
    '0093-fraud-flag-linked-ip-range.sql',
    '0094-giveaway-social-entries.sql',
    '0095-giveaway-draw-and-winner.sql',
    '0096-giveaway-activity-import.sql',
    '0097-weekly-run-without-snapshot.sql',
    '0098-remove-discord-entry.sql',
    '0099-giveaway-exclusion-ground.sql',
    '0100-giveaway-draw-public-list.sql',
    '0101-giveaway-entry-country.sql',
  ]);
});

test('migration refuses a standard partner and keeps the old answers and kind after migration', async (t) => {
  const f = await beforePartnerSteamLink();
  t.after(f.dispose);
  const old = await insertPartner(f, {
    partnerType: 'standard',
    legacyBeforeSteamLink: true,
  });
  const read = () =>
    f.owner.readOne({
      text: 'SELECT partner_type, full_name, requested_code, status FROM partner WHERE id = $1',
      values: [old.id],
    });
  const before = await read();
  await assert.rejects(f.migrate(), /cannot migrate a standard partner/u);
  assert.deepEqual(await read(), before);

  await f.owner.execute({
    text: "UPDATE partner SET partner_type = 'creator' WHERE id = $1",
    values: [old.id],
  });
  assert.deepEqual(await f.migrate(), [
    '0091-partner-steam-link.sql',
    '0092-leaderboard-public-name.sql',
    '0093-fraud-flag-linked-ip-range.sql',
    '0094-giveaway-social-entries.sql',
    '0095-giveaway-draw-and-winner.sql',
    '0096-giveaway-activity-import.sql',
    '0097-weekly-run-without-snapshot.sql',
    '0098-remove-discord-entry.sql',
    '0099-giveaway-exclusion-ground.sql',
    '0100-giveaway-draw-public-list.sql',
    '0101-giveaway-entry-country.sql',
  ]);
  assert.deepEqual(await read(), { ...before, partner_type: 'creator' });

  const approve = createPartnerCommandHandler(
    createPartnerReviewService(f.app, () => submittedAt),
    'approve',
  );
  const refusal = await approve({
    actor: 'founder:test',
    id: old.id,
    request: new Request('https://velskins.example', {
      method: 'POST',
      body: JSON.stringify({ type: 'vendor', code: 'XYZ234' }),
    }),
  });
  assert.equal(refusal.status, 400);
  assert.equal((await refusal.json()).error.code, 'invalid_input');
  assert.deepEqual(await read(), { ...before, partner_type: 'creator' });
  assert.equal(
    await f.owner.readOne({
      text: 'SELECT code FROM referral_code WHERE owner_id = $1',
      values: [old.id],
    }),
    null,
  );
  assert.equal(
    await f.owner.readOne({
      text: "SELECT action FROM audit_log WHERE subject_type = 'partner' AND subject_id = $1",
      values: [old.id],
    }),
    null,
  );
  await assert.rejects(
    f.owner.execute({
      text: 'INSERT INTO partner (legacy_application) VALUES (true)',
    }),
    /legacy application marker is fixed at migration/u,
  );
});

test('the intake worker removes old payloads as failed work without recording applications', async (t) => {
  const f = await createFixture();
  t.after(f.dispose);
  for (const kind of ['recovery', 'application']) {
    await f.owner.execute({
      text: `INSERT INTO partner_form_intake
        (id, kind, email_normalised, application, ip_prefix_hash, received_at, next_attempt_at, challenge_timed_out, screen_no_mx)
        VALUES ($1, $2, 'old@example.test', $3, $4, $5, $5, false, false)`,
      values: [
        randomUUID(),
        kind,
        kind === 'application' ? '{"fullName":"Old"}' : null,
        kind === 'application' ? Buffer.alloc(32, 1) : null,
        submittedAt,
      ],
    });
  }
  const observed: string[] = [];
  const record = createPartnerApplicationProcessor(f.app, {
    clock: () => submittedAt,
    raiseFraudFlag: async () => {
      observed.push('fraud');
    },
    analytics: {
      track: async () => {
        observed.push('event');
      },
    },
  });
  await createPartnerIntakeJob(f.app, {
    clock: () => submittedAt,
    application: async (...args) => {
      observed.push('application');
      return record(...args);
    },
    reportFailure: async () => {
      observed.push('failed');
    },
  }).run();
  assert.deepEqual(observed, ['failed', 'failed']);
  for (const table of [
    'partner_form_intake',
    'partner',
    'subscriber',
    'fraud_flag',
    'email_send',
  ]) {
    assert.equal(
      await f.owner.readOne({ text: `SELECT 1 FROM ${table}` }),
      null,
    );
  }
});
