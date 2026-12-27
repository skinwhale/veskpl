import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPool } from '../../src/server/db/pool.ts';
import { createPartnerSignupIssuer } from '../../src/server/partner/signup-link.ts';
import { getCampaignSettings } from '../../src/server/settings/index.ts';
import {
  seedSteamSession,
  submitMemberEmail,
  verifyFixtureMember,
} from './steam-member-fixture.ts';

// The application contact is independent of the member who owns the dashboard.
export async function seedPartnerDashboard(
  database,
  subscriberId,
  applicationUrl,
  code = 'DASHBARDX2345',
  { type = 'creator', issueSignup = false, contactMethod = 'email' } = {},
) {
  const [subject] = (
    await database.query('SELECT steam_id64 FROM subscriber WHERE id = $1', [
      subscriberId,
    ])
  ).rows;
  assert.ok(subject);
  const pool = createPool(applicationUrl);
  const now = new Date();
  try {
    let contactId = subscriberId;
    let steamId64 = subject.steam_id64;
    if (steamId64 === null && !issueSignup) {
      const member = await submitMemberEmail(pool, now);
      await verifyFixtureMember(pool, now, member.token);
      steamId64 = member.steamId64;
    } else if (contactMethod === 'email') {
      contactId = randomUUID();
      await database.query(
        `INSERT INTO subscriber (id, email, email_normalised, email_domain, status,
           verified_at, referral_code)
         VALUES ($1, $2, $2, 'example.test', 'verified', '2026-11-01Z', $3)`,
        [
          contactId,
          `${contactId}@example.test`,
          ('M' + contactId.replaceAll('-', '').toUpperCase())
            .slice(0, 12)
            .replaceAll('0', 'G')
            .replaceAll('1', 'H'),
        ],
      );
    }

    const partnerId = randomUUID();
    await database.query(
      `INSERT INTO partner (id, subscriber_id, status, status_changed_at,
        submitted_at, applied_at, partner_type, steam_id64, social_handles,
        promotion_platforms, follower_range, contact_method, contact_value, no_gambling,
        contract_sent_at, contract_signed_at, contract_version)
      VALUES ($1, $2, 'active', '2026-11-02Z', '2026-11-02Z', '2026-11-02Z',
        $3, $4, '{"tiktok":"@fixture"}', ARRAY['tiktok'], 'under_5000', $5, $6,
        true, '2026-11-02Z', '2026-11-02', 'fixture-v1')`,
      [
        partnerId,
        contactMethod === 'email' ? contactId : null,
        type,
        issueSignup ? null : steamId64,
        contactMethod,
        contactMethod === 'email' ? null : 'dashboard.fixture',
      ],
    );
    await database.query(
      "INSERT INTO referral_code (code, owner_kind, owner_id) VALUES ($2, 'partner', $1)",
      [partnerId, code],
    );
    if (issueSignup) {
      const issue = createPartnerSignupIssuer(pool, {
        canonicalHost: 'velskins.example',
        signupLinkTtlDays: getCampaignSettings().partners.signupLinkTtlDays,
      });
      const signup = await issue({ partnerId, actor: 'test:partners' });
      assert.ok(signup);
      const url = new URL(signup);
      return { partnerId, signupPath: url.pathname + url.search };
    }

    await database.query('SELECT set_partner_code_active($1, true)', [
      partnerId,
    ]);
    assert.ok(steamId64);
    return { partnerId, session: await seedSteamSession(pool, steamId64) };
  } finally {
    await pool.close();
  }
}
