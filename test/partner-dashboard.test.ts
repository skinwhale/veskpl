import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';

import { displayNameDisclosureVersion } from '../src/server/partner/config.ts';
import {
  createPartnerDashboardService,
  readPartnerSettings,
} from '../src/server/partner/dashboard.ts';
import {
  seedSteamSession,
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';
import { createPartnerLeaderboardJob } from '../src/server/partner/leaderboard.ts';
import { createPartnerApplicationPurgeJob } from '../src/server/partner/retention.ts';
import {
  deriveEmailToken,
  emailTokenSecret,
  hashEmailToken,
} from '../src/server/verification/token-derivation.ts';
import {
  createPartnerFixture,
  insertPartner,
  insertConfirmedPartner,
  insertReferral as insertReferralRow,
  linkVerifiedPartner,
  partnerErasure,
  type PartnerFixture,
} from './helpers/partner-review-fixture.ts';

let fixture: PartnerFixture;
const initialTime = new Date('2026-11-23T10:00:00Z');
const fifteenMinutes = 15 * 60 * 1000;
const secret = emailTokenSecret();

before(async () => {
  fixture = await createPartnerFixture('partner-dashboard');
});

after(async () => {
  await fixture?.dispose();
});

const membershipInstant = new Date('2026-11-01T10:00:00.000Z');

// Referred friends count only as verified Steam members (E4-02 items 11 and
// 41); partner owners stay e-mail-only rows until E4-06 links Steam.
async function insertReferral(
  fixture: PartnerFixture,
  referrerId: string,
  options?: Parameters<typeof insertReferralRow>[2],
) {
  const friend = await submitMemberEmail(fixture.app, membershipInstant);
  if (options?.state !== 'attributed')
    await verifyFixtureMember(fixture.app, membershipInstant, friend.token);
  return insertReferralRow(fixture, referrerId, {
    ...options,
    referredMember: friend,
  });
}

async function insertMemberPartner(
  fixture: PartnerFixture,
  options: Parameters<typeof insertPartner>[1],
  linkedEmail?: string,
) {
  const partner =
    linkedEmail === undefined
      ? await insertPartner(fixture, options)
      : await insertConfirmedPartner(fixture, linkedEmail, membershipInstant);
  const member = await linkVerifiedPartner(
    fixture,
    partner.id,
    initialTime,
    linkedEmail === undefined ? {} : { email: linkedEmail },
  );
  const session = await seedSteamSession(
    fixture.app,
    member.steamId64,
    () => initialTime,
  );
  return { ...partner, member, session };
}

function form(fields: Record<string, string>) {
  const result = new FormData();
  for (const [key, value] of Object.entries(fields)) result.set(key, value);
  return result;
}

function settingsForm(token: string, name: string, show = false) {
  return form({
    settings_token: token,
    display_name: name,
    ...(show
      ? { show_on_leaderboard: 'yes', nonessential_email_enabled: 'yes' }
      : {}),
  });
}

function scenario() {
  let current = new Date(initialTime);
  let enabled = true;
  const clock = () => current;
  const isEnabled = async () => enabled;
  const dashboard = createPartnerDashboardService(fixture.app, {
    clock,
    isEnabled,
    tokenSecret: secret,
  });
  return {
    dashboard,
    clock,
    advance(ms: number) {
      current = new Date(current.getTime() + ms);
    },
    pauseProgramme() {
      enabled = false;
    },
    save(session: DashboardSession, fields: FormData, prefix: string) {
      fields.set('csrf', session.csrf);
      return dashboard.save(session, fields, prefix);
    },
  };
}

type DashboardSession = NonNullable<
  Parameters<ReturnType<typeof createPartnerDashboardService>['read']>[0]
>;

async function settingsFor(
  state: ReturnType<typeof scenario>,
  session: DashboardSession,
) {
  const view = await state.dashboard.read(session);
  assert.equal(view.kind, 'authenticated');
  return view.settingsToken;
}

async function settingsRow(partnerId: string) {
  return fixture.owner.readOne({
    text: 'SELECT display_name, display_name_disclosure_version, show_on_leaderboard, nonessential_email_enabled FROM partner WHERE id = $1',
    values: [partnerId],
  });
}

test('settings parsing trims names and rejects identifiers, control characters and ambiguous controls', () => {
  assert.deepEqual(readPartnerSettings(settingsForm('', '  Riley  ', true)), {
    displayName: 'Riley',
    confirmLeaderboardName: false,
    showOnLeaderboard: true,
    nonessentialEmailEnabled: true,
  });
  assert.deepEqual(readPartnerSettings(settingsForm('', '')), {
    displayName: null,
    confirmLeaderboardName: false,
    showOnLeaderboard: false,
    nonessentialEmailEnabled: false,
  });
  for (const name of [
    'friend@example.test',
    '192.0.2.90',
    'Ali\nce',
    'a'.repeat(201),
  ]) {
    assert.equal(readPartnerSettings(settingsForm('', name, true)), null);
  }
  assert.equal(
    readPartnerSettings(settingsForm('', '', true))?.showOnLeaderboard,
    false,
  );
  const ambiguousConfirmation = settingsForm('', 'Riley');
  ambiguousConfirmation.set('confirm_leaderboard_name', 'no');
  assert.equal(readPartnerSettings(ambiguousConfirmation), null);
  const duplicate = settingsForm('', 'Riley', true);
  duplicate.append('show_on_leaderboard', 'yes');
  assert.equal(readPartnerSettings(duplicate), null);
  assert.equal(
    readPartnerSettings(
      form({ display_name: 'Riley', nonessential_email_enabled: 'no' }),
    ),
    null,
  );
});

test('a stored bearer credential opens only the signed-out dashboard and remains unconsumed', async () => {
  const state = scenario();
  const partner = await insertPartner(fixture, { status: 'active' });
  const tokenId = randomUUID();
  const token = deriveEmailToken(tokenId, secret);
  await fixture.owner.execute({
    text: `INSERT INTO verification_token (id, subscriber_id, token_hash, purpose, expires_at)
      VALUES ($1, $2, $3, 'partner_dashboard', '2099-01-01Z')`,
    values: [tokenId, partner.subscriberId, hashEmailToken(token)],
  });
  const legacyLink = new URL('/partners/dashboard', 'https://velskins.example');
  legacyLink.searchParams.set('t', token);
  assert.equal(legacyLink.searchParams.get('t'), token);
  assert.deepEqual(await state.dashboard.read(null), { kind: 'signed_out' });
  assert.deepEqual(
    await fixture.owner.readOne({
      text: 'SELECT consumed_at FROM verification_token WHERE id = $1',
      values: [tokenId],
    }),
    { consumed_at: null },
  );
});

test('active and paused partners can read and save through their session; termination ends both', async () => {
  const state = scenario();
  const partner = await insertMemberPartner(fixture, { status: 'active' });
  assert.equal(
    (await state.dashboard.read(partner.session)).kind,
    'authenticated',
  );
  await fixture.owner.execute({
    text: "UPDATE partner SET status = 'paused', status_changed_at = $2 WHERE id = $1",
    values: [partner.id, state.clock()],
  });
  state.advance(fifteenMinutes);
  const formToken = await settingsFor(state, partner.session);
  assert.deepEqual(
    await state.save(
      partner.session,
      settingsForm(formToken, 'Paused partner'),
      'paused',
    ),
    { kind: 'saved' },
  );
  const pending = await settingsFor(state, partner.session);
  await fixture.owner.execute({
    text: "UPDATE partner SET status = 'terminated', status_changed_at = $2 WHERE id = $1",
    values: [partner.id, state.clock()],
  });
  assert.deepEqual(await state.dashboard.read(partner.session), {
    kind: 'invalid',
  });
  assert.deepEqual(
    await state.save(
      partner.session,
      settingsForm(pending, 'Terminated'),
      'paused',
    ),
    { kind: 'invalid' },
  );
  assert.equal((await settingsRow(partner.id))?.display_name, 'Paused partner');
});

test('settings require the owning linked session and its CSRF token', async () => {
  const state = scenario();
  const one = await insertMemberPartner(fixture, { status: 'active' });
  const two = await insertMemberPartner(fixture, { status: 'active' });
  const member = await submitMemberEmail(fixture.app, initialTime);
  const unlinked = await seedSteamSession(
    fixture.app,
    member.steamId64,
    state.clock,
  );
  const token = await settingsFor(state, one.session);
  assert.notEqual(token, await settingsFor(state, one.session));
  const settings = settingsForm(token, 'Riley', true);

  assert.deepEqual(
    await state.dashboard.save(one.session, settings, 'missing-csrf'),
    { kind: 'invalid' },
  );
  settings.set('csrf', two.session.csrf);
  assert.deepEqual(
    await state.dashboard.save(one.session, settings, 'wrong-csrf'),
    { kind: 'invalid' },
  );
  assert.deepEqual(await state.save(two.session, settings, 'cross-partner'), {
    kind: 'invalid',
  });
  assert.deepEqual(await state.save(unlinked, settings, 'unlinked'), {
    kind: 'invalid',
  });
  assert.deepEqual(
    await state.save(
      one.session,
      settingsForm(token.replace(one.id, two.id), 'Cross partner'),
      'tamper',
    ),
    { kind: 'invalid' },
  );

  assert.deepEqual(await state.save(one.session, settings, 'own-partner'), {
    kind: 'saved',
  });
  assert.deepEqual(await settingsRow(one.id), {
    display_name: 'Riley',
    display_name_disclosure_version: displayNameDisclosureVersion,
    show_on_leaderboard: true,
    nonessential_email_enabled: true,
  });
  assert.deepEqual(await settingsRow(two.id), {
    display_name: null,
    display_name_disclosure_version: null,
    show_on_leaderboard: false,
    nonessential_email_enabled: false,
  });
});

test('a failed settings write changes nothing and the same form can be retried', async () => {
  const state = scenario();
  const partner = await insertMemberPartner(fixture, { status: 'active' });
  const token = await settingsFor(state, partner.session);
  await fixture.owner.execute({
    text: "ALTER TABLE partner ADD CONSTRAINT test_settings_write_failure CHECK (display_name <> 'Induce failure')",
  });
  try {
    assert.deepEqual(
      await state.save(
        partner.session,
        settingsForm(token, 'Induce failure'),
        'atomic',
      ),
      { kind: 'unavailable' },
    );
    assert.equal((await settingsRow(partner.id))?.display_name, null);
    assert.deepEqual(
      await state.save(
        partner.session,
        settingsForm(token, 'Retried'),
        'atomic',
      ),
      { kind: 'saved' },
    );
  } finally {
    await fixture.owner.execute({
      text: 'ALTER TABLE partner DROP CONSTRAINT test_settings_write_failure',
    });
  }
});

test('the flag pauses reads and settings, and invalid settings attempts spend the IP bucket', async () => {
  const state = scenario();
  const partner = await insertMemberPartner(fixture, { status: 'active' });
  const token = await settingsFor(state, partner.session);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.deepEqual(
      await state.save(partner.session, new FormData(), 'settings-limit'),
      { kind: 'invalid' },
    );
  }
  assert.deepEqual(
    await state.save(
      partner.session,
      settingsForm(token, 'Rate limited'),
      'settings-limit',
    ),
    { kind: 'rate_limited' },
  );
  assert.equal((await settingsRow(partner.id))?.display_name, null);
  state.pauseProgramme();
  assert.deepEqual(await state.dashboard.read(partner.session), {
    kind: 'paused',
  });
  assert.deepEqual(
    await state.save(
      partner.session,
      settingsForm(token, 'Programme paused'),
      'another',
    ),
    { kind: 'paused' },
  );
  assert.equal((await settingsRow(partner.id))?.display_name, null);
});

test('counts include only the owner’s eligible edges', async () => {
  const state = scenario();
  const partner = await insertMemberPartner(fixture, {
    status: 'active',
    partnerType: 'vendor',
  });
  const other = await insertMemberPartner(fixture, { status: 'active' });
  await insertReferral(fixture, partner.member.id);
  await insertReferral(fixture, partner.member.id, {
    createdAt: new Date('2026-11-11T01:02:03Z'),
  });
  await insertReferral(fixture, partner.member.id, {
    state: 'attributed',
  });
  await insertReferral(fixture, partner.member.id, {
    voided: true,
  });
  await insertReferral(fixture, other.member.id);
  const view = await state.dashboard.read(partner.session);
  assert.equal(view.kind, 'authenticated');
  const { row } = view;
  assert.deepEqual([row.confirmed, row.pending, row.voided], [2, 1, 1]);
  assert.deepEqual(row.weeks, [
    { week: '2026-11-09', count: 1 },
    { week: '2026-11-02', count: 1 },
  ]);
  assert.equal(row.code, partner.code);
  assert.doesNotMatch(JSON.stringify(row), /@example\.test/u);
});

test('saved settings enter subject export and erasure clears settings', async () => {
  const state = scenario();
  const partner = await insertMemberPartner(fixture, { status: 'active' });
  assert.equal(
    (
      await state.save(
        partner.session,
        settingsForm(
          await settingsFor(state, partner.session),
          'Erasure Riley',
          true,
        ),
        'erasable',
      )
    ).kind,
    'saved',
  );
  const { exportSubjectPage } = await import('../src/server/db/dsr-export.ts');
  const rows = await exportSubjectPage(
    fixture.app,
    'partner',
    partner.subscriberId,
    0,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.data.display_name, 'Erasure Riley');
  assert.equal(
    rows[0]?.data.display_name_disclosure_version,
    displayNameDisclosureVersion,
  );
  const erasure = partnerErasure(fixture, async () => {});
  await (
    await erasure.signedConfirmation(partner.subscriberId)
  )();
  await erasure.fulfil();
  assert.deepEqual(await settingsRow(partner.id), {
    display_name: null,
    display_name_disclosure_version: null,
    show_on_leaderboard: false,
    nonessential_email_enabled: false,
  });
});

test('legacy names stay private through email-only saves, then qualify and withdraw against the retained board', async () => {
  const state = scenario();
  const viewer = await insertMemberPartner(fixture, { status: 'active' });
  const sharedInbox = 'retained-board@example.test';
  const first = await insertMemberPartner(
    fixture,
    {
      status: 'active',
      fullName: 'Application Alpha',
    },
    sharedInbox,
  );
  const second = await insertMemberPartner(fixture, {
    status: 'active',
    fullName: 'Application Beta',
  });
  for (let i = 0; i < 3; i += 1) {
    await insertReferral(fixture, first.member.id);
    await insertReferral(fixture, second.member.id);
  }
  await insertReferral(fixture, first.member.id);
  await fixture.owner.execute({
    text: `UPDATE partner SET display_name = CASE WHEN id = $1 THEN 'Legacy Alpha' ELSE 'Legacy Beta' END,
      show_on_leaderboard = (id = $1) WHERE id IN ($1, $2)`,
    values: [first.id, second.id],
  });
  const boardJob = createPartnerLeaderboardJob(
    fixture.app,
    async () => true,
    state.clock,
  );
  await boardJob.run();
  state.advance(60 * 60 * 1000);
  await fixture.owner.execute({
    text: `ALTER TABLE partner_leaderboard_rank
      ADD CONSTRAINT reject_next_rank CHECK (confirmed_signups < 3) NOT VALID`,
  });
  try {
    await assert.rejects(boardJob.run(), /reject_next_rank/u);
  } finally {
    await fixture.owner.execute({
      text: 'ALTER TABLE partner_leaderboard_rank DROP CONSTRAINT reject_next_rank',
    });
  }

  async function readBoard() {
    const view = await state.dashboard.read(viewer.session);
    assert.equal(view.kind, 'authenticated');
    assert.equal(view.leaderboard?.asOf, initialTime.toISOString());
    return view.leaderboard.entries
      .filter((row) => row.confirmedSignups >= 3)
      .map((row) => row.label)
      .sort();
  }
  assert.deepEqual(await readBoard(), ['Partner', 'Partner']);
  const legacy = await state.dashboard.read(first.session);
  assert.equal(legacy.kind, 'authenticated');
  assert.equal(legacy.row.display_name, 'Legacy Alpha');
  assert.equal(legacy.needsNameConfirmation, true);

  const claims = `${first.id}.${randomUUID()}`;
  const oldToken = `${claims}.${deriveEmailToken(`partner_dashboard_settings:${claims}`, secret)}`;
  assert.deepEqual(
    await state.save(
      first.session,
      settingsForm(oldToken, 'Old form', true),
      'version',
    ),
    { kind: 'invalid' },
  );
  const tamperedVersion = legacy.settingsToken.replace(first.id, second.id);
  assert.deepEqual(
    await state.save(
      first.session,
      settingsForm(tamperedVersion, 'Tampered form', true),
      'version',
    ),
    { kind: 'invalid' },
  );
  assert.equal((await settingsRow(first.id))?.display_name, 'Legacy Alpha');

  const emailOnly = settingsForm(legacy.settingsToken, 'Legacy Alpha');
  emailOnly.set('nonessential_email_enabled', 'yes');
  assert.equal(
    (await state.save(first.session, emailOnly, 'email-only')).kind,
    'saved',
  );
  assert.deepEqual(await settingsRow(first.id), {
    display_name: 'Legacy Alpha',
    display_name_disclosure_version: null,
    show_on_leaderboard: true,
    nonessential_email_enabled: true,
  });
  assert.deepEqual(await readBoard(), ['Partner', 'Partner']);

  const staleEarlierForm = await settingsFor(state, second.session);
  const firstConfirmed = settingsForm(
    await settingsFor(state, first.session),
    'Legacy Alpha',
  );
  firstConfirmed.set('confirm_leaderboard_name', 'yes');
  const secondConfirmed = settingsForm(
    await settingsFor(state, second.session),
    'Legacy Beta',
    true,
  );
  secondConfirmed.set('confirm_leaderboard_name', 'yes');
  assert.equal(
    (await state.save(first.session, firstConfirmed, 'first-confirmed')).kind,
    'saved',
  );
  assert.equal(
    (await state.save(second.session, secondConfirmed, 'second-confirmed'))
      .kind,
    'saved',
  );
  assert.deepEqual(await readBoard(), ['L. A.', 'Legacy Beta']);
  assert.equal((await settingsRow(first.id))?.show_on_leaderboard, false);

  const staleFullNameForm = await settingsFor(state, second.session);
  const withdrawFullName = settingsForm(
    await settingsFor(state, second.session),
    'Legacy Beta',
  );
  withdrawFullName.set('nonessential_email_enabled', 'yes');
  assert.equal(
    (await state.save(second.session, withdrawFullName, 'withdraw-full-name'))
      .kind,
    'saved',
  );
  assert.deepEqual(await readBoard(), ['L. A.', 'L. B.']);
  const staleEmailOnly = settingsForm(staleFullNameForm, 'Legacy Beta', true);
  staleEmailOnly.delete('nonessential_email_enabled');
  assert.deepEqual(
    await state.save(second.session, staleEmailOnly, 'stale-email-only'),
    { kind: 'invalid' },
  );
  assert.deepEqual(await readBoard(), ['L. A.', 'L. B.']);
  assert.equal((await settingsRow(second.id))?.show_on_leaderboard, false);
  assert.equal(
    (await settingsRow(second.id))?.nonessential_email_enabled,
    true,
  );
  assert.equal(
    (
      await state.save(
        second.session,
        settingsForm(await settingsFor(state, second.session), '', true),
        'withdraw-all',
      )
    ).kind,
    'saved',
  );
  assert.deepEqual(await readBoard(), ['L. A.', 'Partner']);
  assert.equal(
    (await settingsRow(second.id))?.display_name_disclosure_version,
    null,
  );

  assert.deepEqual(
    await state.save(
      second.session,
      settingsForm(staleEarlierForm, 'Legacy Beta'),
      'earlier-form-after-clear',
    ),
    { kind: 'invalid' },
  );
  assert.deepEqual(await readBoard(), ['L. A.', 'Partner']);
  assert.equal((await settingsRow(second.id))?.display_name, null);
  assert.equal(
    (await settingsRow(second.id))?.display_name_disclosure_version,
    null,
  );

  const erase = partnerErasure(fixture, async () => {});
  await (
    await erase.mailboxConfirmation(sharedInbox)
  )();
  assert.deepEqual(await readBoard(), ['Partner']);
  assert.equal(
    (await settingsRow(first.id))?.display_name_disclosure_version,
    displayNameDisclosureVersion,
  );
  await erase.fulfil();
  assert.deepEqual(await readBoard(), ['Partner']);
  assert.equal(
    (await settingsRow(first.id))?.display_name_disclosure_version,
    null,
  );
});

test('a replacement for an earlier name qualifies under the current wording on the cached board', async () => {
  const state = scenario();
  const partner = await insertMemberPartner(fixture, { status: 'active' });
  await insertReferral(fixture, partner.member.id);
  await fixture.owner.execute({
    text: "UPDATE partner SET display_name = 'Earlier Name', show_on_leaderboard = true WHERE id = $1",
    values: [partner.id],
  });
  state.advance(60 * 60 * 1000);
  await createPartnerLeaderboardJob(
    fixture.app,
    async () => true,
    state.clock,
  ).run();
  const before = await state.dashboard.read(partner.session);
  assert.equal(before.kind, 'authenticated');
  assert.equal(before.needsNameConfirmation, true);
  assert.ok(before.leaderboard);
  const ownEntry = before.leaderboard.entries.find(
    ({ rank }) => rank === before.leaderboard?.ownRank,
  );
  assert.equal(ownEntry?.label, 'Partner');

  assert.equal(
    (
      await state.save(
        partner.session,
        settingsForm(before.settingsToken, 'Replacement Name', true),
        'replace-earlier-name',
      )
    ).kind,
    'saved',
  );
  assert.equal(
    (await settingsRow(partner.id))?.display_name_disclosure_version,
    displayNameDisclosureVersion,
  );
  const after = await state.dashboard.read(partner.session);
  assert.equal(after.kind, 'authenticated');
  assert.equal(after.needsNameConfirmation, false);
  assert.equal(after.leaderboard?.asOf, before.leaderboard.asOf);
  assert.deepEqual(
    after.leaderboard?.entries.find(({ rank }) => rank === ownEntry.rank),
    { ...ownEntry, label: 'Replacement Name' },
  );
});

test('application retention clears a display name and its disclosure version together', async () => {
  const partner = await insertPartner(fixture, {
    status: 'rejected',
    at: new Date('2026-07-01T12:00:00Z'),
  });
  await fixture.owner.execute({
    text: "UPDATE partner SET display_name = 'Purged Name', display_name_disclosure_version = $2 WHERE id = $1",
    values: [partner.id, displayNameDisclosureVersion],
  });
  assert.equal(
    (await settingsRow(partner.id))?.display_name_disclosure_version,
    displayNameDisclosureVersion,
  );
  assert.equal(
    await createPartnerApplicationPurgeJob(fixture.app, {
      clock: () => initialTime,
    }).run(100),
    1,
  );
  const row = await settingsRow(partner.id);
  assert.equal(row?.display_name, null);
  assert.equal(row.display_name_disclosure_version, null);
});
