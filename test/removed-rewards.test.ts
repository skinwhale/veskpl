import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { runMigrations } from '../src/server/db/migration.ts';
import { createVerificationService } from '../src/server/verification/service.ts';
import {
  applicationRolePassword,
  createPartnerFixture,
  insertMember,
  insertPartner,
} from './helpers/partner-review-fixture.ts';

const removedTerms =
  /(?<!\p{L})(?:early[- ]access|access[- ]windows?|tiers?|milestones?|coupons?|discount(?:s|ed)?|vorabzugang|gutscheine?|willkommensrabatt|acceso anticipado|cupon(?:es)?|cupón|descuento de bienvenida|accès anticipé|réduction de bienvenue|accesso anticipato|sconto di benvenuto|wcześniejsz(?:y|ego) dostęp(?:u)?|kupony?|rabat powitalny|tidig(?:a)? tillgång(?:en)?|kuponger?|välkomstrabatt)(?!\p{L})/iu;

test('copy and page, layout, component and email templates omit the retired terms', async () => {
  for (const root of [
    'src/copy',
    'src/pages',
    'src/layouts',
    'src/components',
    'src/islands',
    'src/server/email',
  ]) {
    for (const file of await readdir(root, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!file.isFile()) continue;
      if (
        root === 'src/server/email' &&
        !/(?:template|render)/u.test(file.name)
      )
        continue;
      const path = join(file.parentPath, file.name);
      assert.doesNotMatch(await readFile(path, 'utf8'), removedTerms, path);
    }
  }
  for (const prefix of [
    '',
    'languages/de/',
    'languages/es/',
    'languages/fr/',
    'languages/it/',
    'languages/pl/',
    'languages/sv/',
  ]) {
    for (const name of ['partner-programme.json']) {
      const path = `src/content/${prefix}${name}`;
      assert.doesNotMatch(await readFile(path, 'utf8'), removedTerms, path);
    }
  }
});

test('0080 removes the reward schema, preserves edge protections and retires queued mail in place', async (t) => {
  const migrations = fileURLToPath(
    new URL('../src/server/db/migrations/', import.meta.url),
  );
  const legacy = await mkdtemp(join(tmpdir(), 'velskins-before-0080-'));
  t.after(() => rm(legacy, { recursive: true, force: true }));
  await cp(migrations, legacy, {
    recursive: true,
    filter: (path) => path === migrations || basename(path) < '0080-',
  });
  const through0080 = await mkdtemp(join(tmpdir(), 'velskins-before-0081-'));
  t.after(() => rm(through0080, { recursive: true, force: true }));
  await cp(migrations, through0080, {
    recursive: true,
    filter: (path) => path === migrations || basename(path) < '0081-',
  });
  const fixture = await createPartnerFixture('before-e2-03', legacy);
  t.after(() => fixture.dispose());

  const { owner, app } = fixture;
  const { id: subscriberId } = await insertMember(fixture);
  const person = await insertPartner(fixture, { status: 'active' });
  const { id: referredId } = await insertMember(fixture);
  const edgeId = randomUUID();
  await app.execute({
    text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state,
             reward_state, partner_id, welcome_discount_pct, signup_confirmed_count)
           VALUES ($1,$2,$3,'attributed','none',$4,10,0)`,
    values: [edgeId, person.subscriberId, referredId, person.id],
  });

  const time = new Date('2026-12-01T00:00:00Z');
  const verification = createVerificationService(app, { clock: () => time });
  const mailCases = [
    {
      key: 'queued',
      state: 'queued',
      marker: null,
      result: 'legacy_unrecoverable',
    },
    {
      key: 'submitted',
      state: 'queued',
      marker: time,
      result: 'provider_outcome_uncertain',
    },
    { key: 'sent', state: 'sent', marker: time, result: null },
  ] as const;
  for (const { key, state, marker } of mailCases) {
    const { id: unsubscribeId } = await verification.issue(
      subscriberId,
      'unsubscribe',
    );
    await owner.execute({
      text: `INSERT INTO email_send (id, subscriber_id, template, provider, business_key,
        state, payload, unsubscribe_token_id, updated_at, submission_started_at, submission_sha256)
        VALUES ($1,$2,'milestone_reached','resend',$3,$4,'{"tier":1}'::jsonb,$5,$6,$7,$8)`,
      values: [
        randomUUID(),
        subscriberId,
        key,
        state,
        unsubscribeId,
        time,
        marker,
        marker === null ? null : 'ab'.repeat(32),
      ],
    });
  }
  const readMail = () =>
    owner.list<{
      business_key: string;
      state: string;
      last_error: string | null;
      updated_at: Date;
    }>(
      {
        text: "SELECT * FROM email_send WHERE template = 'milestone_reached' ORDER BY business_key",
      },
      4,
    );
  const prior = await readMail();

  assert.deepEqual(
    await runMigrations(owner, {
      applicationRolePassword,
      directory: through0080,
      release: 'e2-03',
    }),
    ['0080-remove-referral-rewards.sql'],
  );
  const removed = await owner.readOne({
    text: `SELECT
      to_regclass('milestone_award') AS awards,
      to_regclass('referral_coupon') AS coupons,
      to_regclass('retained_partner_entitlement') AS entitlements,
      to_regprocedure('preserve_verification_order_window()') AS window_function,
      EXISTS (SELECT 1 FROM pg_trigger
        WHERE tgrelid='subscriber'::regclass AND tgname='verification_order_window_write_once') AS window_trigger`,
  });
  assert.deepEqual(removed, {
    awards: null,
    coupons: null,
    entitlements: null,
    window_function: null,
    window_trigger: false,
  });
  assert.deepEqual(
    await owner.list(
      {
        text: `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND
      ((table_name='referral_edge' AND column_name IN ('reward_state','welcome_discount_pct'))
      OR (table_name='subscriber' AND column_name IN ('referral_tier','access_window','verification_order_window')))`,
      },
      5,
    ),
    [],
  );
  assert.deepEqual(
    await app.readOne({
      text: 'SELECT referrer_id, referred_id, partner_id, attribution_method, signup_confirmed_count FROM referral_edge WHERE id=$1',
      values: [edgeId],
    }),
    {
      referrer_id: person.subscriberId,
      referred_id: referredId,
      partner_id: person.id,
      attribution_method: 'link',
      signup_confirmed_count: 0,
    },
  );
  for (const endpoint of ['referrer_id', 'referred_id']) {
    await assert.rejects(
      app.execute({
        text: `UPDATE referral_edge SET ${endpoint}=NULL WHERE id=$1`,
        values: [edgeId],
      }),
      /(?:the referral partner must belong to the referrer|referral_edge_partner_endpoints)/u,
    );
  }
  await assert.rejects(
    app.execute({
      text: "UPDATE referral_edge SET attribution_method='code' WHERE id=$1",
      values: [edgeId],
    }),
    /referral attribution is fixed after assignment/u,
  );
  await assert.rejects(
    app.execute({
      text: 'UPDATE referral_edge SET partner_id=NULL WHERE id=$1',
      values: [edgeId],
    }),
    /referral attribution is fixed after assignment/u,
  );

  const current = await readMail();
  assert.equal(current.length, mailCases.length);
  for (const { key, result } of mailCases) {
    const before = prior.find((row) => row.business_key === key);
    const after = current.find((row) => row.business_key === key);
    assert.ok(before && after);
    if (result === null) {
      assert.deepEqual(after, before);
    } else {
      assert.equal(after.state, 'failed');
      assert.equal(after.last_error, result);
      assert.ok(after.updated_at > before.updated_at);
      assert.deepEqual(after, {
        ...before,
        state: 'failed',
        last_error: result,
        updated_at: after.updated_at,
      });
    }
  }

  await t.test(
    'retired mail payloads survive migration and state updates but reject new writes of tier',
    async () => {
      const retained = await app.readOne<{ payload_bytes: Buffer }>({
        text: `SELECT pg_catalog.jsonb_send(payload) AS payload_bytes
             FROM email_send WHERE business_key = 'sent'`,
      });
      assert.ok(retained);
      await runMigrations(owner, {
        applicationRolePassword,
        release: 'gate-1',
      });

      const retiredTierError =
        /email_send payload cannot write the retired tier key/u;
      await assert.rejects(
        app.execute({
          text: `INSERT INTO email_send (id, subscriber_id, template, provider, business_key, state, payload)
               VALUES ($1, $2, 'verification', 'resend', 'new-mail', 'sent', '{"tier":1}'::jsonb)`,
          values: [randomUUID(), subscriberId],
        }),
        retiredTierError,
      );
      assert.equal(
        await app.execute({
          text: `UPDATE email_send SET state = 'delivered' WHERE business_key = 'sent'`,
        }),
        1,
      );
      assert.deepEqual(
        await app.readOne({
          text: `SELECT state, pg_catalog.jsonb_send(payload) AS payload_bytes
               FROM email_send WHERE business_key = 'sent'`,
        }),
        { state: 'delivered', ...retained },
      );
      await assert.rejects(
        owner.execute({
          text: `UPDATE email_send SET payload = '{"tier":2}'::jsonb WHERE business_key = 'sent'`,
        }),
        retiredTierError,
      );
    },
  );
});
