import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';

import type { AuditRecordInput } from '../src/server/audit/types.ts';
import {
  createCampaignFlagRepository,
  type CampaignFlagRepository,
  type CampaignFlagRow,
} from '../src/server/db/campaign-flags.ts';
import { DatabaseUnavailableError } from '../src/server/db/errors.ts';
import { runMigrations } from '../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import {
  campaignFlagKeys,
  campaignFlagRegistry,
  type FlagKey,
} from '../src/server/flags/registry.ts';
import {
  createFlagService,
  createFlagServiceWithDependencies,
} from '../src/server/flags/service.ts';
import { reportUnregisteredFlags } from '../src/server/flags/boot-report.ts';
import type { FlagClock } from '../src/server/flags/types.ts';
import { currentRulesFromFiles } from '../src/server/giveaway/current-rules-file.ts';
import { sampleOpenCountries } from './helpers/giveaway-entry-country.ts';

const defaultDatabaseUrl =
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const applicationRolePassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const migrationDirectory = new URL(
  '../src/server/db/migrations/',
  import.meta.url,
);

interface DatabaseFixture {
  readonly applicationDatabase: DatabasePool;
  readonly applicationUrl: string;
  readonly database: DatabasePool;
  dispose(): Promise<void>;
}

class ManualClock implements FlagClock {
  private milliseconds = 0;

  public advance(milliseconds: number): void {
    this.milliseconds += milliseconds;
  }

  public now(): number {
    return this.milliseconds;
  }
}

function createMemoryRepository(): CampaignFlagRepository & {
  readonly overrides: Map<string, boolean>;
  readCount: number;
} {
  const overrides = new Map<string, boolean>();

  return {
    overrides,
    readCount: 0,
    async list(keys) {
      this.readCount += 1;
      return keys.flatMap<CampaignFlagRow>((key) => {
        const enabled = overrides.get(key);
        return enabled === undefined ? [] : [{ enabled, key }];
      });
    },
    async listUnregistered(keys, limit) {
      return [...overrides.keys()]
        .filter((key) => !keys.includes(key))
        .sort()
        .slice(0, limit)
        .map((key) => ({ key }));
    },
    async set(key, enabled) {
      overrides.set(key, enabled);
    },
  };
}

function createAuditRecorder(): {
  readonly entries: AuditRecordInput[];
  record(entry: AuditRecordInput): Promise<void>;
} {
  const entries: AuditRecordInput[] = [];
  return {
    entries,
    async record(entry) {
      entries.push(entry);
    },
  };
}

function createTestFlagService(
  repository: CampaignFlagRepository,
  audit: ReturnType<typeof createAuditRecorder>,
  clock?: FlagClock,
) {
  const runFlagChange: Parameters<
    typeof createFlagServiceWithDependencies
  >[1] = async (operation) => {
    await operation(repository, audit);
  };

  return clock === undefined
    ? createFlagServiceWithDependencies(repository, runFlagChange)
    : createFlagServiceWithDependencies(repository, runFlagChange, clock);
}

async function createDatabaseFixture(): Promise<DatabaseFixture> {
  const databaseName = `velskins_e110_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const applicationUrl = new URL(databaseUrl);
  applicationUrl.username = 'velskins_app';
  applicationUrl.password = applicationRolePassword;
  const admin = createPool(adminUrl.toString());

  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const database = createPool(databaseUrl.toString());
  await runMigrations(database, {
    applicationRolePassword,
    release: 'e1-10-test',
  });

  return {
    applicationDatabase: createPool(applicationUrl.toString()),
    applicationUrl: applicationUrl.toString(),
    database,
    async dispose() {
      await database.close();
      await admin.list(
        {
          text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          values: [databaseName],
        },
        10,
      );
      await admin.execute({ text: `DROP DATABASE "${databaseName}"` });
      await admin.close();
    },
  };
}

test('the code registry declares exactly the seventeen documented keys and defaults', async () => {
  const featureIndex = await readFile(
    new URL('../docs/features/README.md', import.meta.url),
    'utf8',
  );
  const documentedRegistry = Array.from(
    featureIndex.matchAll(/^\| `([^`]+)` \| (?:\*\*)?(on|off)(?:\*\*)? \|/gm),
    ([, key, state]) => [key, state === 'on'] as const,
  );

  assert.equal(campaignFlagKeys.length, 17);
  assert.equal(
    Object.values(campaignFlagRegistry).every(
      (value) => typeof value === 'boolean',
    ),
    true,
  );
  assert.deepEqual(Object.entries(campaignFlagRegistry), documentedRegistry);
  const repository = createMemoryRepository();
  repository.overrides.set('trustpilot.widget', true);
  const service = createTestFlagService(repository, createAuditRecorder());
  assert.deepEqual(
    (await service.list()).map(({ key }) => key),
    campaignFlagKeys,
    'a persisted retired flag does not re-enter the registry',
  );
});

// E5-18: the payout figures stay hidden until the founder switches them on.
test('payout.figures is off by default, off when the store fails, and on only once stored on', async () => {
  assert.equal(campaignFlagRegistry['payout.figures'], false);

  const empty = createTestFlagService(
    createMemoryRepository(),
    createAuditRecorder(),
  );
  assert.equal(await empty.isEnabled('payout.figures'), false);

  const failing = createTestFlagService(
    {
      async list() {
        throw new DatabaseUnavailableError(new Error('database stopped'));
      },
      async listUnregistered() {
        throw new Error('not used');
      },
      async set() {
        throw new Error('not used');
      },
    },
    createAuditRecorder(),
  );
  assert.equal(await failing.isEnabled('payout.figures'), false);

  const repository = createMemoryRepository();
  repository.overrides.set('payout.figures', true);
  const switchedOn = createTestFlagService(repository, createAuditRecorder());
  assert.equal(await switchedOn.isEnabled('payout.figures'), true);
});

test('an unregistered key throws without consulting the database', async () => {
  const repository = createMemoryRepository();
  const service = createTestFlagService(repository, createAuditRecorder());

  await assert.rejects(
    service.isEnabled('unknown.flag' as FlagKey),
    /Unregistered campaign flag: unknown.flag/,
  );
  assert.equal(repository.readCount, 0);
  await assert.rejects(
    service.isEnabled('trustpilot.widget' as FlagKey),
    /Unregistered campaign flag: trustpilot\.widget/u,
  );
  await assert.rejects(
    service.set('trustpilot.widget' as FlagKey, true, 'operator'),
    /Unregistered campaign flag: trustpilot\.widget/u,
  );
  assert.equal(repository.readCount, 0);
});

test('a database lookup failure returns every code-declared default', async () => {
  const repository: CampaignFlagRepository = {
    async list() {
      throw new DatabaseUnavailableError(new Error('database stopped'));
    },
    async listUnregistered() {
      throw new Error('not used');
    },
    async set() {
      throw new Error('not used');
    },
  };
  const service = createTestFlagService(repository, createAuditRecorder());

  assert.deepEqual(
    await service.list(),
    campaignFlagKeys.map((key) => ({
      enabled: campaignFlagRegistry[key],
      key,
    })),
  );
});

test('set invalidates the local cache immediately and records the supplied actor', async () => {
  const repository = createMemoryRepository();
  const audit = createAuditRecorder();
  const service = createTestFlagService(repository, audit);

  assert.equal(await service.isEnabled('auth.steam'), true);
  assert.equal(repository.readCount, 1);
  await service.set('auth.steam', false, 'operator-1');
  assert.equal(await service.isEnabled('auth.steam'), false);
  assert.equal(repository.readCount, 2);
  assert.deepEqual(audit.entries, [
    {
      action: 'flag.changed',
      actor: 'operator-1',
      detail: { enabled: false },
      subjectId: 'auth.steam',
      subjectType: 'campaign_flag',
    },
  ]);
});

test('another service observes a change no later than the documented five seconds', async () => {
  const repository = createMemoryRepository();
  const clock = new ManualClock();
  const firstService = createTestFlagService(
    repository,
    createAuditRecorder(),
    clock,
  );
  const secondService = createTestFlagService(
    repository,
    createAuditRecorder(),
    clock,
  );

  assert.equal(await secondService.isEnabled('auth.steam'), true);
  await firstService.set('auth.steam', false, 'operator-1');
  assert.equal(await firstService.isEnabled('auth.steam'), false);

  clock.advance(4_999);
  assert.equal(await secondService.isEnabled('auth.steam'), true);
  clock.advance(1);
  assert.equal(await secondService.isEnabled('auth.steam'), false);
});

test('set rejects a missing actor before writing a flag or audit row', async () => {
  const repository = createMemoryRepository();
  const audit = createAuditRecorder();
  const service = createTestFlagService(repository, audit);

  await assert.rejects(
    service.set('signup.enabled', false, '  '),
    /requires an actor/,
  );
  assert.equal(repository.overrides.size, 0);
  assert.deepEqual(audit.entries, []);
});

test('the forward migration changes subject_id to text and preserves UUID values', async () => {
  const databaseName = `velskins_e110_migration_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(process.env.TEST_DATABASE_URL ?? defaultDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const admin = createPool(adminUrl.toString());
  const directory = await mkdtemp(join(tmpdir(), 'velskins-e110-'));
  const existingSubjectId = randomUUID();
  const migrationNames = [
    '0001-initial-schema.sql',
    '0002-application-role-audit-log-permissions.sql',
    '0003-subscriber-giveaway-rules-version.sql',
  ] as const;

  await admin.execute({ text: `CREATE DATABASE "${databaseName}"` });
  const database = createPool(databaseUrl.toString());

  try {
    for (const migrationName of migrationNames) {
      await copyFile(
        new URL(migrationName, migrationDirectory),
        join(directory, migrationName),
      );
    }
    await runMigrations(database, {
      applicationRolePassword,
      directory,
      release: 'before-e1-10',
    });
    await database.execute({
      text: `
        INSERT INTO audit_log (
          id, actor, action, subject_type, subject_id, detail
        )
        VALUES ($1, 'operator-1', 'fraud.reviewed', 'subscriber', $2, '{}'::jsonb)
      `,
      values: [randomUUID(), existingSubjectId],
    });

    const forwardMigration = new URL(
      '0004-audit-log-polymorphic-subject-id.sql',
      migrationDirectory,
    );
    await copyFile(
      forwardMigration,
      join(directory, basename(forwardMigration.pathname)),
    );
    await runMigrations(database, {
      applicationRolePassword,
      directory,
      release: 'e1-10',
    });

    const column = await database.readOne<{ data_type: string }>({
      text: `
          SELECT data_type
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'audit_log'
            AND column_name = 'subject_id'
        `,
    });
    const row = await database.readOne<{ subject_id: string }>({
      text: `
        SELECT subject_id
        FROM audit_log
        WHERE subject_type = 'subscriber'
      `,
    });

    assert.deepEqual(column, { data_type: 'text' });
    assert.deepEqual(row, { subject_id: existingSubjectId });
  } finally {
    await database.close();
    await admin.list(
      {
        text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
        values: [databaseName],
      },
      10,
    );
    await admin.execute({ text: `DROP DATABASE "${databaseName}"` });
    await admin.close();
    await rm(directory, { force: true, recursive: true });
  }
});

test('a persisted flag change records the flag key and actor in the audit log', async () => {
  const fixture = await createDatabaseFixture();
  const service = createFlagService(fixture.applicationDatabase);

  try {
    await service.set('leaderboard.public', false, 'operator-1');
    assert.equal(await service.isEnabled('leaderboard.public'), false);
    assert.deepEqual(
      (await service.list()).find(({ key }) => key === 'leaderboard.public'),
      { enabled: false, key: 'leaderboard.public' },
    );

    const flag = await fixture.database.readOne<{
      enabled: boolean;
      updated_by: string;
    }>({
      text: `
        SELECT enabled, updated_by
        FROM campaign_flag
        WHERE key = 'leaderboard.public'
      `,
    });
    const audit = await fixture.database.readOne<{
      action: string;
      actor: string;
      detail: { enabled: boolean };
      subject_id: string;
      subject_type: string;
    }>({
      text: `
        SELECT action, actor, detail, subject_id, subject_type
        FROM audit_log
        WHERE action = 'flag.changed'
      `,
    });

    assert.deepEqual(flag, { enabled: false, updated_by: 'operator-1' });
    assert.deepEqual(audit, {
      action: 'flag.changed',
      actor: 'operator-1',
      detail: { enabled: false },
      subject_id: 'leaderboard.public',
      subject_type: 'campaign_flag',
    });
  } finally {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  }
});

// E4-09 item 26 rule (e): a sample published rules version in item 15's
// pattern, not the placeholder, and the entry start item 16 derives from it.
const sampleEntriesFrom = '2026-10-01T00:00:00.000Z';
const sampleRules = {
  currentRules: async () => ({
    rulesVersion: 'VS-GW1-20270115-r1',
    sha256: 'ab'.repeat(32),
    placeholder: false,
    entriesFrom: sampleEntriesFrom,
  }),
  periodStart: new Date(sampleEntriesFrom),
  // E4-14 (D-273 item 5): a sample open-country list.
  openCountries: sampleOpenCountries,
};

test('E8-09 audits a free-Resend giveaway refusal, permits Resend paid with Brevo free or paid, and always permits off', async () => {
  const fixture = await createDatabaseFixture();
  const resendFree = createFlagService(fixture.applicationDatabase, {
    emailQuota: {
      resend: { tier: 'free', cap: 100 },
      brevo: { tier: 'paid', cap: 301 },
    },
  });
  const bothFree = createFlagService(fixture.applicationDatabase, {
    emailQuota: {
      resend: { tier: 'free', cap: 100 },
      brevo: { tier: 'free', cap: 300 },
    },
  });
  // Founder decision 2026-12-12: Brevo's tier no longer gates the giveaway.
  const brevoFree = createFlagService(fixture.applicationDatabase, {
    ...sampleRules,
    emailQuota: {
      resend: { tier: 'paid', cap: 101 },
      brevo: { tier: 'free', cap: 300 },
    },
  });
  const paid = createFlagService(fixture.applicationDatabase, {
    ...sampleRules,
    emailQuota: {
      resend: { tier: 'paid', cap: 101 },
      brevo: { tier: 'paid', cap: 301 },
    },
  });
  const refusalBy = (actor: string) =>
    fixture.database.readOne<{
      actor: string;
      detail: { providers: string[]; reason: string };
    }>({
      text: `SELECT actor, detail FROM audit_log
        WHERE action = 'flag.enable_refused' AND subject_id = 'giveaway.open'
          AND actor = $1`,
      values: [actor],
    });
  try {
    await assert.rejects(
      resendFree.set('giveaway.open', true, 'operator-resend-free'),
      /giveaway_open_requires_paid_resend_tier/u,
    );
    assert.equal(await resendFree.isEnabled('giveaway.open'), false);
    assert.deepEqual(await refusalBy('operator-resend-free'), {
      actor: 'operator-resend-free',
      detail: { reason: 'email_free_tier', providers: ['resend'] },
    });
    await assert.rejects(
      bothFree.set('giveaway.open', true, 'operator-both-free'),
      /giveaway_open_requires_paid_resend_tier/u,
    );
    assert.equal(await bothFree.isEnabled('giveaway.open'), false);
    assert.deepEqual(await refusalBy('operator-both-free'), {
      actor: 'operator-both-free',
      detail: { reason: 'email_free_tier', providers: ['resend'] },
    });

    await brevoFree.set('giveaway.open', true, 'operator-brevo-free');
    assert.equal(await brevoFree.isEnabled('giveaway.open'), true);
    assert.equal(await refusalBy('operator-brevo-free'), null);
    await brevoFree.set('giveaway.open', false, 'operator-off');
    assert.equal(await brevoFree.isEnabled('giveaway.open'), false);

    await paid.set('giveaway.open', true, 'operator-paid');
    assert.equal(await paid.isEnabled('giveaway.open'), true);
    await resendFree.set('giveaway.open', false, 'operator-off');
    assert.equal(await resendFree.isEnabled('giveaway.open'), false);
  } finally {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  }
});

test('E4-09 AC3: giveaway.open cannot be switched on while the rules version is the placeholder', async () => {
  const fixture = await createDatabaseFixture();
  const emailQuota = {
    resend: { tier: 'paid' as const, cap: 101 },
    brevo: { tier: 'paid' as const, cap: 301 },
  };
  const shipped = await currentRulesFromFiles();
  // The shipped current version is the placeholder (P-012, P-048).
  assert.equal(shipped.placeholder, true);
  const placeholder = createFlagService(fixture.applicationDatabase, {
    currentRules: currentRulesFromFiles,
    periodStart: new Date(sampleEntriesFrom),
    emailQuota,
  });
  // A version that does not say it is not the placeholder counts as one.
  const unmarked = createFlagService(fixture.applicationDatabase, {
    currentRules: async () => ({
      rulesVersion: 'VS-GW1-20270115-r1',
      sha256: 'ab'.repeat(32),
    }),
    periodStart: new Date(sampleEntriesFrom),
    emailQuota,
  });
  // Item 16: a published version with no entriesFrom gives no start.
  const noStart = createFlagService(fixture.applicationDatabase, {
    currentRules: async () => ({
      rulesVersion: 'VS-GW1-20270115-r1',
      sha256: 'ab'.repeat(32),
      placeholder: false,
      entriesFrom: null,
    }),
    // E4-14 (D-273 item 5): a sample open-country list.
    openCountries: sampleOpenCountries,
    emailQuota,
  });
  const published = createFlagService(fixture.applicationDatabase, {
    ...sampleRules,
    emailQuota,
  });
  const auditsBy = (actor: string) =>
    fixture.database.list<{ action: string; detail: Record<string, unknown> }>(
      {
        text: `SELECT action, detail FROM audit_log
          WHERE subject_id = 'giveaway.open' AND actor = $1 ORDER BY at, id`,
        values: [actor],
      },
      10,
    );
  try {
    await assert.rejects(
      placeholder.set('giveaway.open', true, 'founder:placeholder'),
      /giveaway_open_requires_published_rules/u,
    );
    assert.equal(await placeholder.isEnabled('giveaway.open'), false);
    assert.deepEqual(await auditsBy('founder:placeholder'), [
      {
        action: 'flag.enable_refused',
        detail: {
          reason: 'rules_placeholder',
          rules_version: shipped.rulesVersion,
        },
      },
    ]);

    await assert.rejects(
      unmarked.set('giveaway.open', true, 'founder:unmarked'),
      /giveaway_open_requires_published_rules/u,
    );
    assert.equal(await unmarked.isEnabled('giveaway.open'), false);
    assert.deepEqual(await auditsBy('founder:unmarked'), [
      {
        action: 'flag.enable_refused',
        detail: {
          reason: 'rules_placeholder',
          rules_version: 'VS-GW1-20270115-r1',
        },
      },
    ]);

    await assert.rejects(
      noStart.set('giveaway.open', true, 'founder:no-start'),
      /WAITLIST_LIVE_AT/u,
    );
    assert.equal(await noStart.isEnabled('giveaway.open'), false);
    assert.deepEqual(await auditsBy('founder:no-start'), []);

    // Switching it off never reads the rules.
    await placeholder.set('giveaway.open', false, 'founder:placeholder-off');
    assert.equal(await placeholder.isEnabled('giveaway.open'), false);

    // A published sample version enables it.
    await published.set('giveaway.open', true, 'founder:published');
    assert.equal(await published.isEnabled('giveaway.open'), true);
    assert.deepEqual(await auditsBy('founder:published'), [
      { action: 'flag.changed', detail: { enabled: true } },
    ]);
  } finally {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  }
});

test('an audit insertion failure leaves the persisted flag unchanged', async () => {
  const fixture = await createDatabaseFixture();
  const service = createFlagService(fixture.applicationDatabase);

  try {
    await service.set('leaderboard.public', true, 'operator-1');
    await fixture.database.execute({
      text: `
        CREATE FUNCTION reject_flag_audit() RETURNS trigger
        LANGUAGE plpgsql
        AS $$
        BEGIN
          IF NEW.action = 'flag.changed' THEN
            RAISE EXCEPTION 'induced audit insertion failure';
          END IF;
          RETURN NEW;
        END;
        $$;

        CREATE TRIGGER reject_flag_audit
        BEFORE INSERT ON audit_log
        FOR EACH ROW EXECUTE FUNCTION reject_flag_audit()
      `,
    });

    await assert.rejects(
      service.set('leaderboard.public', false, 'operator-2'),
      /induced audit insertion failure/,
    );

    assert.deepEqual(
      await fixture.database.readOne<{
        enabled: boolean;
        updated_by: string;
      }>({
        text: `
          SELECT enabled, updated_by
          FROM campaign_flag
          WHERE key = 'leaderboard.public'
        `,
      }),
      { enabled: true, updated_by: 'operator-1' },
    );
    assert.deepEqual(
      await fixture.database.readOne<{ count: string }>({
        text: `
          SELECT COUNT(*)::text AS count
          FROM audit_log
          WHERE action = 'flag.changed'
            AND subject_id = 'leaderboard.public'
        `,
      }),
      { count: '1' },
    );
  } finally {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  }
});

const bootNotice = 'Could not check for unregistered campaign flags at boot.';

function captureBootReport(
  listUnregistered: CampaignFlagRepository['listUnregistered'],
) {
  const lines: string[] = [];
  let closed = 0;
  const run = (
    startTimer?: NonNullable<
      Parameters<typeof reportUnregisteredFlags>[1]
    >['startTimer'],
  ) =>
    reportUnregisteredFlags('unused', {
      open: () => ({
        repository: { listUnregistered },
        async close() {
          closed += 1;
        },
      }),
      write: (line) => lines.push(line),
      startTimer,
    });
  return { run, lines, closed: () => closed };
}

test('the boot report reads only unregistered keys, once, and prints only their names', async () => {
  let reads = 0;
  const report = captureBootReport(async (keys, limit) => {
    reads += 1;
    assert.deepEqual(keys, Object.keys(campaignFlagRegistry));
    assert.equal(limit, 100);
    return [
      { key: 'landing.offers', enabled: true, updatedBy: 'operator' },
      { key: 'prices.pages', enabled: false },
    ];
  });
  await report.run();
  assert.equal(reads, 1);
  assert.deepEqual(report.lines, [
    'Unregistered campaign flags: landing.offers, prices.pages',
  ]);
  assert.equal(report.closed(), 1);
});

test('the boot report is silent when the store has no unregistered keys', async () => {
  const report = captureBootReport(async () => []);
  await report.run();
  assert.deepEqual(report.lines, []);
  assert.equal(report.closed(), 1);
});

test('a failing store produces one detail-free notice and leaves the exit status alone', async () => {
  const previousExitCode = process.exitCode;
  const report = captureBootReport(async () => {
    throw new Error('internal store detail');
  });
  await report.run();
  assert.deepEqual(report.lines, [bootNotice]);
  assert.equal(process.exitCode, previousExitCode);
  assert.equal(report.closed(), 1);
});

test('a stored prices.pages value changes no registered flag', async () => {
  const repository = createMemoryRepository();
  repository.overrides.set('prices.pages', true);
  const service = createTestFlagService(repository, createAuditRecorder());
  assert.deepEqual(
    await service.list(),
    Object.entries(campaignFlagRegistry).map(([key, enabled]) => ({
      key,
      enabled,
    })),
  );
});

test('the boot report writes only flag-shaped keys and counts hidden keys', async () => {
  const hidden = [
    'somebody@example.test',
    '192.0.2.1',
    'Private.flag',
    `${'x'.repeat(32)}.flag`,
    `${'x'.repeat(31)}.${'x'.repeat(31)}.flag`,
  ].map((key) => ({ key }));
  const report = captureBootReport(async () => [
    { key: 'prices.pages' },
    ...hidden,
  ]);
  await report.run();
  assert.deepEqual(report.lines, [
    'Unregistered campaign flags: prices.pages | 5 not shown',
  ]);

  const capped = captureBootReport(async () => [
    ...hidden,
    ...Array.from({ length: 95 }, (_, i) => ({ key: `Invalid.flag${i}` })),
  ]);
  await capped.run();
  assert.deepEqual(capped.lines, [
    'Unregistered campaign flags: 100 not shown | list cut short',
  ]);
});

test('the boot deadline closes the store when a read never answers', async () => {
  let reads = 0;
  let expire: (() => void) | undefined;
  let cancelled = false;
  const report = captureBootReport(() => {
    reads += 1;
    return new Promise(() => {});
  });
  const pending = report.run((callback, delay) => {
    assert.equal(delay, 5_000);
    expire = callback;
    return () => {
      cancelled = true;
    };
  });
  assert.equal(reads, 1);
  assert.ok(expire);
  expire();
  await pending;
  assert.equal(reads, 1);
  assert.deepEqual(report.lines, [bootNotice]);
  assert.equal(report.closed(), 1);
  assert.equal(cancelled, true);
});

test('PostgreSQL lists only unregistered keys, in key order and within the bound', async (t) => {
  const fixture = await createDatabaseFixture();
  t.after(async () => {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  });
  const repository = createCampaignFlagRepository(fixture.applicationDatabase);
  for (const key of [
    'prices.pages',
    'placeholder.flag',
    'signup.enabled',
    'landing.offers',
  ])
    await repository.set(key, true, 'test-operator');
  assert.deepEqual(await repository.listUnregistered(campaignFlagKeys, 2), [
    { key: 'landing.offers' },
    { key: 'placeholder.flag' },
  ]);
  assert.deepEqual(await repository.listUnregistered(campaignFlagKeys, 3), [
    { key: 'landing.offers' },
    { key: 'placeholder.flag' },
    { key: 'prices.pages' },
  ]);
});

test('the production config command reports unregistered flags once and exits cleanly under a table lock', async (t) => {
  const fixture = await createDatabaseFixture();
  t.after(async () => {
    await fixture.applicationDatabase.close();
    await fixture.dispose();
  });
  const repository = createCampaignFlagRepository(fixture.applicationDatabase);
  await repository.set('prices.pages', true, 'test-operator');

  const boot = () =>
    promisify(execFile)(process.execPath, ['./src/server/config.ts'], {
      cwd: new URL('..', import.meta.url),
      env: {
        ADMIN_CREDENTIAL: 'local-test-admin-credential-32-chars',
        ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
        DATABASE_URL: fixture.applicationUrl,
        EMAIL_BASE_URL: 'http://localhost:4321',
        EMAIL_TOKEN_SECRET: 'local-only-email-token-secret-32-chars',
        IP_PREFIX_PEPPER: 'local-test-prefix-pepper',
        REFERRAL_SIGNING_SECRET: 'local-test-referral-signing-secret',
        NODE_ENV: 'test',
        RESEND_API_KEY: 'local-test-resend-key',
        RESEND_WEBHOOK_SECRET: 'whsec_bG9jYWwtb25seS1yZXNlbmQtd2ViaG9vay1rZXk=',
        BREVO_WEBHOOK_TOKEN: 'local-only-brevo-webhook-token-32-chars',
        RESEND_DKIM_EXPECTED_VALUE: 'p=local-test-public-key',
        RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
        RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
        TURNSTILE_SECRET_KEY: 'local-test-turnstile-secret',
      },
      timeout: 10_000,
    });
  const reachable = await boot();
  assert.equal(reachable.stdout, '');
  assert.equal(reachable.stderr, 'Unregistered campaign flags: prices.pages\n');

  const locker = await fixture.database.connect();
  try {
    await locker.execute({ text: 'BEGIN' });
    await locker.execute({
      text: 'LOCK TABLE campaign_flag IN ACCESS EXCLUSIVE MODE',
    });
    const { stdout, stderr } = await boot();
    assert.equal(stdout, '');
    assert.equal(stderr.trim(), bootNotice);
  } finally {
    await locker.execute({ text: 'ROLLBACK' });
    locker.release();
  }
});
