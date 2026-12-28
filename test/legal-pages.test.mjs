import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { testPool } from './helpers/pg-pool.ts';
import { startAppServer } from './helpers/listen-port.mjs';
import { servedPageText } from './helpers/rendered-site.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFile(join(root, path), 'utf8');
const adminDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

const subscriberPolicyCategory = {
  id: 'Waitlist status',
  steam_id64: 'Steam ID',
  email: 'Email address',
  email_normalised: 'Email address',
  email_domain: 'Email address',
  status: 'Waitlist status',
  source: 'Acquisition source',
  utm: 'Acquisition source',
  signup_had_ref: 'Acquisition source',
  referral_code: 'Referral code',
  referred_by_id: 'Referral code',
  confirmed_referrals: 'Referral code',
  giveaway_rules_version: 'Giveaway entries',
  marketing_consent_at: 'Optional marketing choice',
  marketing_consent_version: 'Optional marketing choice',
  marketing_consent_source: 'Optional marketing choice',
  marketing_opt_in_pending: 'Optional marketing choice',
  marketing_opt_in_pending_version: 'Optional marketing choice',
  signup_ip_prefix_hash: 'Truncated, hashed IP prefix',
  email_submitted_at: 'Waitlist status',
  verified_at: 'Waitlist status',
  unsubscribed_at: 'Waitlist status',
  expired_at: 'Waitlist status',
  disqualified_at: 'Fraud review decisions',
  disqualification_previous_status: 'Fraud review decisions',
  disqualified_by_flag_id: 'Fraud review decisions',
  created_at: 'Waitlist status',
  updated_at: 'Waitlist status',
  steam_persona: 'Steam profile',
  steam_avatar_ref: 'Steam profile',
  steam_bans: 'Steam profile',
  steam_limited: 'Steam profile',
  steam_limited_ack_at: 'Steam profile',
  steam_checked_at: 'Steam profile',
  steam_rechecked_at: 'Steam profile',
};

// Every column in these subject-linked tables has an explicit policy row.
// Comparing against the migrated schema makes a new collected field fail until
// its purpose, basis and retention have been reviewed.
const relatedPolicyFields = {
  verification_token: {
    'Verification, status and partner dashboard link and settings records': [
      'id',
      'subscriber_id',
      'token_hash',
      'purpose',
      'expires_at',
      'consumed_at',
      'created_at',
      'dsr_co_subject_id',
    ],
  },
  referral_edge: {
    'Referral code': [
      'id',
      'referrer_id',
      'referred_id',
      'state',
      'rejected_reason',
      'state_before_rejection',
      'confirmed_at',
      'referred_verified_on_detachment',
      'created_at',
    ],
    'Fraud review decisions': ['voided_at', 'void_reason', 'voided_by'],
    'Partner referral details': [
      'partner_id',
      'attribution_method',
      'signup_confirmed_count',
    ],
  },
  referral_code: {
    'Referral code': ['active', 'code', 'created_at', 'owner_id', 'owner_kind'],
  },
  // E11.7-05: a partner application, disclosed in its own policy row.
  partner: {
    'If you apply to the partner programme': [
      'id',
      'subscriber_id',
      'status',
      'status_changed_at',
      'submitted_at',
      'applied_at',
      'created_subscriber',
      'confirmation_token_id',
      'full_name',
      'country_of_residence',
      'partner_type',
      'channels',
      'handles',
      'audience_size',
      'promotion_plan',
      'requested_code',
      'company_name',
      'programme_terms_agreed',
      'legacy_application',
      'social_handles',
      'promotion_platforms',
      'follower_range',
      'contact_method',
      'contact_value',
      'application_note',
      'no_gambling',
      'steam_id64',
      'personal_data_purged_at',
      'created_at',
      // E11.7-06: the founder's notes and the contract record.
      'contract_sent_at',
      'contract_signed_at',
      'contract_version',
      'contract_reference',
      'notes',
    ],
    'Verification, status and partner dashboard link and settings records': [
      'dashboard_token_id',
    ],
    'Partner dashboard settings': [
      'display_name',
      'display_name_disclosure_version',
      'show_on_leaderboard',
      'nonessential_email_enabled',
    ],
  },
  giveaway_entry: {
    'Giveaway entries': [
      'id',
      'subscriber_id',
      'method',
      'entries',
      'rules_version',
      'rules_sha256',
      'source_edge_id',
      'voided_at',
      'voided_by_disqualification_flag_id',
      'voided_by_referral_void',
      'created_at',
    ],
  }, // E4-08: the member's social-entry records and the bot's codes.
  giveaway_social_entry: {
    'Giveaway entries': [
      'subscriber_id',
      'kind',
      'x_post_url',
      'discord_user_id',
      'discord_joined_at',
      'created_at',
    ],
  },
  giveaway_discord_code: {
    'Giveaway entries': [
      'code_hash',
      'discord_user_id',
      'discord_joined_at',
      'expires_at',
    ],
  },
  // E4-09: the activity check, its per-entry decisions and the winner checks.
  giveaway_activity_check: {
    'Giveaway entries': ['id', 'completed_by', 'completed_at'],
  },
  giveaway_entry_review: {
    'Giveaway entries': [
      'entry_id',
      'decision',
      'reviewed_by',
      'reason',
      'reviewed_at',
    ],
  },
  giveaway_winner_check: {
    'Giveaway entries': [
      'award_id',
      'check_kind',
      'outcome',
      'checked_by',
      'checked_at',
    ],
  },

  giveaway_award: {
    "A provisional winner's country of residence": [
      'id',
      'draw_id',
      'prize_slot',
      'entry_snapshot_hash',
      'selection_position',
      'entry_id',
      'subscriber_id',
      'state',
      'notified_at',
      'response_deadline_at',
      'delivered_at',
      'created_at',
      'updated_at',
    ],
  },
  giveaway_award_candidate: {
    "A provisional winner's country of residence": [
      'draw_id',
      'selection_position',
      'award_id',
      'subscriber_id',
      'outcome',
      'reason',
      'checked_at',
    ],
  },
  fraud_flag: {
    'Fraud review decisions': [
      'id',
      'subscriber_id',
      'kind',
      'detail',
      'state',
      'reviewed_by',
      'reviewed_at',
      'created_at',
    ],
  },
  email_send: {
    'Email delivery events': [
      'id',
      'subscriber_id',
      'template',
      'provider',
      'business_key',
      'payload',
      'unsubscribe_token_id',
      'unsubscribe_token_purpose',
      'provider_message_id',
      'state',
      'attempts',
      'next_attempt_at',
      'expires_at',
      'last_error',
      'created_at',
      'updated_at',
      'accepted_at',
      'gap_alerted_at',
      'lapse_alerted_at',
      'submission_started_at',
      'submission_sha256',
    ],
  },
  suppression: {
    'Email delivery events': [
      'email_normalised',
      'reason',
      'source',
      'created_at',
    ],
  },
  dsr_erasure: {
    'Data-subject requests': [
      'subscriber_id',
      'requested_at',
      'attempts',
      'next_attempt_at',
      'escalated_at',
      'deadline_alerted_at',
      'completed_at',
      'verified_member_at_request',
    ],
  },
  erasure_ledger: {
    'Data-subject requests': ['subscriber_id', 'erased_at'],
  },
  giveaway_draw_void: {
    'Giveaway entries': [
      'draw_id',
      'subscriber_id',
      'reason',
      'voided_at',
      'actor',
    ],
  },
  brevo_contact_sync: {
    'Optional marketing choice': [
      'subscriber_id',
      'email_normalised',
      'email',
      'listed',
      'synced_at',
    ],
  },
};

function tableRows(section) {
  return section
    .split('\n')
    .filter((line) => line.startsWith('| '))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
    .filter((cells) => !cells[0]?.startsWith('---'));
}

async function withMigratedSchema(run) {
  const databaseName = `velskins_e903policy_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(adminDatabaseUrl);
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${databaseName}`;
  const admin = testPool({ connectionString: adminUrl.toString() });
  let database;
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    const migrated = spawnSync(
      'npx',
      ['tsx', 'src/server/db/run-migrations.ts', 'e9-03-policy-test'],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: databaseUrl.toString(),
          VELSKINS_APP_DB_PASSWORD: appPassword,
        },
      },
    );
    assert.equal(migrated.status, 0, `${migrated.stdout}\n${migrated.stderr}`);
    database = testPool({ connectionString: databaseUrl.toString() });
    await run(database);
  } finally {
    await database?.end();
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
      [databaseName],
    );
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
    await admin.end();
  }
}

test('the modelled personal-data fields reconcile to the schema inventory', async () => {
  const model = await read('test/fixtures/legacy/privacy-model-inventory.txt');
  const modelSection = model
    .split('## `subscriber`\n', 2)[1]
    ?.split('\n---', 1)[0];
  assert.ok(modelSection, 'subscriber section must exist in the data model');
  const modelFields = tableRows(modelSection)
    .slice(1)
    .flatMap(([column]) =>
      [...column.matchAll(/`([^`]+)`/gu)].map((match) => match[1]),
    );
  assert.deepEqual(
    [...modelFields].sort(),
    Object.keys(subscriberPolicyCategory).sort(),
    'a model field was added or removed without reconciling the privacy policy',
  );

  const inventory = {
    subscriber: Object.entries(subscriberPolicyCategory).reduce(
      (groups, [field, category]) => {
        (groups[category] ??= []).push(field);
        return groups;
      },
      {},
    ),
    ...relatedPolicyFields,
  };
  await withMigratedSchema(async (database) => {
    for (const [table, categories] of Object.entries(inventory)) {
      assert.ok(
        table === 'giveaway_award_candidate'
          ? model.includes('A separate `giveaway_award_candidate`')
          : model.includes(`## \`${table}\``),
        `${table} missing from model`,
      );
      const result = await database.query(
        'SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 ORDER BY column_name',
        ['public', table],
      );
      const schemaFields = result.rows.map((row) => row.column_name);
      const mappedFields = Object.values(categories).flat();
      assert.deepEqual(
        mappedFields.sort(),
        schemaFields,
        `${table} has a collected field without a policy mapping`,
      );
    }
  });
});

test('the Turnstile storage contract remains limited to the protected form', async () => {
  const allowlist = JSON.parse(await read('scripts/ci/privacy-allowlist.json'));
  assert.deepEqual(
    Object.keys(allowlist).filter((key) =>
      /storage|themePreference/iu.test(key),
    ),
    [],
  );
  const processorStorage = allowlist.thirdPartyRequests.find(
    (entry) => entry.host === 'challenges.cloudflare.com',
  )?.disclosureContract.processorStorage;
  assert.equal(processorStorage?.origin, 'https://challenges.cloudflare.com');
  assert.equal(processorStorage?.scope, 'active-protected-form');
});

test(
  'legal shell and signup privacy checks at permanent URLs',
  { timeout: 150_000 },
  async () => {
    await ensureAppBuild();

    // A real HTTP request enters Astro middleware before reaching the signup
    // route. Missing Turnstile is rejected by the route's challenge boundary;
    // a representative-dependent middleware gate would reject it earlier.
    // A reserved port below the kernel's ephemeral range (see
    // test/helpers/listen-port.mjs).
    const app = await startAppServer({
      label: 'Legal-page',
      readyPath: '/privacy',
      cwd: root,
      entry: join(root, 'dist/server/entry.mjs'),
      env: (port) => ({
        ADMIN_CREDENTIAL: 'legal-page-admin-credential-32-chars',
        ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
        DATABASE_URL: adminDatabaseUrl,
        EMAIL_BASE_URL: `http://127.0.0.1:${port}`,
        EMAIL_TOKEN_SECRET: 'legal-page-email-token-secret-32-chars',
        RESEND_WEBHOOK_SECRET: 'whsec_bG9jYWwtb25seS1yZXNlbmQtd2ViaG9vay1rZXk=',
        BREVO_WEBHOOK_TOKEN: 'legal-page-brevo-webhook-token-32-chars',
        IP_PREFIX_PEPPER: 'legal-page-prefix-pepper',
        REFERRAL_SIGNING_SECRET: 'legal-page-referral-secret',
        RESEND_API_KEY: 'legal-page-resend-key',
        RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
        RESEND_KEY_MODE: 'test',
        RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
        RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
        TURNSTILE_SECRET_KEY: 'legal-page-turnstile-secret',
        HOST: '127.0.0.1',
      }),
    });
    const origin = `http://127.0.0.1:${app.port}`;
    try {
      for (const slug of ['terms', 'privacy']) {
        const html = await servedPageText(app.port, `/${slug}`);
        assert.match(html, /<h1[^>]*>/u);
        const dataBlocks = [
          ...html.matchAll(
            /<script type="application\/ld\+json">([\s\S]*?)<\/script>/gu,
          ),
        ];
        assert.equal(dataBlocks.length, 1);
        assert.equal(JSON.parse(dataBlocks[0][1])['@type'], 'Organization');
        const emitter = html.match(
          /<script defer src="\/page-view\.js" data-website-id="[a-f0-9-]{36}"><\/script>/u,
        );
        assert.ok(
          emitter,
          'the legal page needs the approved page-view emitter',
        );
        assert.doesNotMatch(
          html.replace(dataBlocks[0][0], '').replace(emitter[0], ''),
          /<script\b|\.js(?:["?]|$)/iu,
        );
      }
      const signupRoute = await read('src/pages/api/signup.ts');
      assert.match(signupRoute, /createSignupRoute/u);
      assert.doesNotMatch(signupRoute, /representative|article.?27/iu);

      const response = await globalThis.fetch(`${origin}/api/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: origin,
        },
        body: new globalThis.URLSearchParams({
          email: 'no-representative@example.test',
        }),
      });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error.code, 'challenge_failed');
    } finally {
      await app.stop();
    }
  },
);
