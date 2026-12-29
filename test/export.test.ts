// E6-02: the partners and attributions export, against a real migrated
// database. One world holds a member in every status, a partner in every
// status and every kind of referral edge the plan's items name; the export
// runs over it, and each test reads the five files it wrote. SteamID64s are
// fake (below the real account range) and names invented.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { marketingOptInCopy } from '../src/copy/marketing.ts';
import {
  contactPartnerStatuses,
  exportBatchSize,
  exportedPartnerStatuses,
  openExportSnapshot,
  unexportedMemberStatuses,
} from '../src/server/db/export.ts';
import { exportDisplayName } from '../src/server/export/display-name.ts';
import {
  ExportLineInvalidError,
  runPrelaunchExport,
  type PrelaunchExportFile,
} from '../src/server/export/prelaunch.ts';
import {
  PrelaunchMemberLine,
  PrelaunchPartnerStatusLine,
  PrelaunchReferralLine,
} from '../src/server/export/site-lines.ts';
import {
  contractFiles,
  prelaunchExportFiles,
  validateExportDirectory,
} from '../src/server/export/validate.ts';
import { exportOutputDirectory } from '../scripts/export-prelaunch.ts';
import {
  createPartnerFixture,
  insertMember,
  insertPartner,
  partnerErasure,
  type PartnerFixture,
} from './helpers/partner-review-fixture.ts';
import { createMarketingRepository } from '../src/server/db/marketing.ts';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const run = promisify(execFile);

const joinedAt = new Date('2026-11-01T10:00:00.000Z');
const verifiedAt = new Date('2026-11-01T11:00:00.000Z');
const approvedAt = new Date('2026-11-03T09:30:00.000Z');
const attributedAt = new Date('2026-11-05T10:00:00.000Z');
const confirmedAt = new Date('2026-11-05T12:00:00.000Z');
const voidedAt = new Date('2026-11-06T08:00:00.000Z');
const terminatedAt = new Date('2026-11-07T08:00:00.000Z');
const consentAt = new Date('2026-11-02T09:15:30.250Z');
const withdrawnAt = new Date('2026-11-04T09:00:00.000Z');
// Stored to the microsecond, as signup's promotion can store it.
const consentAtMicros = '2026-11-02T09:15:30.123456Z';

/** The export's timestamp form: ISO 8601 UTC to the microsecond. */
function iso(instant: Date): string {
  return instant.toISOString().replace(/Z$/u, '000Z');
}

// Fake SteamID64s, 17 digits and below the real range (76561197960265728).
let nextSteamId = 10_000_000_000_001_000n;
let nextCode = 0;
const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function memberCode(): string {
  let value = nextCode++;
  let code = '';
  for (let index = 0; index < 6; index += 1) {
    code = codeAlphabet[value % codeAlphabet.length] + code;
    value = Math.floor(value / codeAlphabet.length);
  }
  return `M${code}`;
}

interface Member {
  readonly id: string;
  readonly steamId64: string;
  readonly email: string | null;
  readonly code: string | null;
}

/** A Steam member written as the owner role, in any status before erasure. */
async function insertSteamMember(
  fixture: PartnerFixture,
  options: {
    readonly status: string;
    readonly verified?: boolean;
    readonly persona?: string | null;
  },
): Promise<Member> {
  const id = randomUUID();
  const steamId64 = String(nextSteamId++);
  const email =
    options.status === 'signed_in'
      ? null
      : `member-${id.slice(0, 8)}@example.test`;
  const verified = options.verified ?? options.status === 'verified';
  const code = verified ? memberCode() : null;
  await fixture.owner.execute({
    text: `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised,
        email_domain, created_at, updated_at, verified_at, referral_code,
        steam_persona, signup_had_ref, unsubscribed_at, expired_at,
        disqualified_at, email_submitted_at)
      VALUES ($1, $2, $3, $4::text, lower($4::text),
        CASE WHEN $4::text IS NULL THEN NULL ELSE 'example.test' END,
        $5, $5, $6, $7, $8, false,
        CASE WHEN $3 = 'unsubscribed' THEN $5::timestamptz END,
        CASE WHEN $3 = 'expired' THEN $5::timestamptz END,
        CASE WHEN $3 = 'disqualified' THEN $5::timestamptz END,
        CASE WHEN $4::text IS NULL THEN NULL ELSE $5::timestamptz END)`,
    values: [
      id,
      steamId64,
      options.status,
      email,
      joinedAt,
      verified ? verifiedAt : null,
      code,
      options.persona === undefined
        ? `Persona ${steamId64.slice(-4)}`
        : options.persona,
    ],
  });
  return { id, steamId64, email, code };
}

/** A referral edge, written as the owner role like the Steam callback's. */
async function insertEdge(
  fixture: PartnerFixture,
  referrerId: string,
  friendId: string,
  options: {
    readonly state?: 'attributed' | 'confirmed' | 'rejected';
    readonly partnerId?: string;
    readonly voided?: boolean;
  } = {},
): Promise<string> {
  const id = randomUUID();
  const state = options.state ?? 'confirmed';
  await fixture.owner.execute({
    text: `INSERT INTO referral_edge (id, referrer_id, referred_id, state,
        rejected_reason, created_at, confirmed_at, partner_id, voided_at,
        void_reason, voided_by)
      VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'rejected' THEN 'manual' END,
        $5, CASE WHEN $4 = 'confirmed' THEN $6::timestamptz END, $7,
        CASE WHEN $8::boolean THEN $9::timestamptz END,
        CASE WHEN $8::boolean THEN 'Typed by the admin' END,
        CASE WHEN $8::boolean THEN 'admin.operator' END)`,
    values: [
      id,
      referrerId,
      friendId,
      state,
      attributedAt,
      confirmedAt,
      options.partnerId ?? null,
      options.voided === true,
      voidedAt,
    ],
  });
  return id;
}

/** The `partner.approved` audit record the review service writes. */
async function recordApproval(fixture: PartnerFixture, partnerId: string) {
  await fixture.owner.execute({
    text: `INSERT INTO audit_log (id, at, actor, action, subject_type, subject_id, detail)
      VALUES ($1, $2, 'admin.operator', 'partner.approved', 'partner', $3,
        jsonb_build_object('before', jsonb_build_object('status', 'applied'),
          'after', jsonb_build_object('status', 'approved', 'status_changed_at', $4::text)))`,
    values: [randomUUID(), approvedAt, partnerId, approvedAt.toISOString()],
  });
}

async function linkPartner(
  fixture: PartnerFixture,
  partnerId: string,
  member: Member,
) {
  await fixture.owner.execute({
    text: 'UPDATE partner SET steam_id64 = $2 WHERE id = $1',
    values: [partnerId, member.steamId64],
  });
}

async function setOwnName(
  fixture: PartnerFixture,
  partnerId: string,
  name: string,
) {
  await fixture.owner.execute({
    text: 'UPDATE partner SET display_name = $2 WHERE id = $1',
    values: [partnerId, name],
  });
}

async function purgePartner(fixture: PartnerFixture, partnerId: string) {
  await fixture.owner.execute({
    text: `UPDATE partner SET personal_data_purged_at = $2, subscriber_id = NULL,
        social_handles = NULL, promotion_platforms = NULL, follower_range = NULL,
        contact_method = NULL, contact_value = NULL, application_note = NULL,
        no_gambling = NULL, display_name = NULL, confirmation_token_id = NULL,
        contract_reference = NULL, notes = NULL
      WHERE id = $1`,
    values: [partnerId, terminatedAt],
  });
}

const longName = 'L'.repeat(200);
// The longest names the columns hold. Their checks count code points, as
// Zod's length limits do, so an emoji is one character on both sides.
const emojiPersona = '\u{1F600}'.repeat(128);
const emojiOwnName = '\u{1F600}'.repeat(200);
const surrogateName = `${'s'.repeat(63)}\u{1F600}tail`;

let fixture: PartnerFixture;
let directory: string;
const files = {} as Record<PrelaunchExportFile, string>;
const lines = {} as Record<PrelaunchExportFile, Record<string, unknown>[]>;
const world = {} as {
  members: Record<string, Member>;
  user: Member;
  noNameReferrer: Member;
  noNameReferrerFriend: Member;
  lapsedReferrer: Member;
  lapsedReferrerFriend: Member;
  erasedFriend: Member;
  detachedEdge: string;
  friends: Record<
    'credited' | 'attributed' | 'rejected' | 'voided' | 'left' | 'detached',
    Member
  >;
  consent: Record<'given' | 'givenAtSignup' | 'withdrawn', Member>;
  partners: Record<string, string>;
  linked: Member;
  pausedLinked: Member;
  partnerFriend: Member;
  linkedUserFriend: Member;
  noNamePartnerFriend: Member;
  terminatedFriend: Member;
};

async function exportOnce(batchSize?: number) {
  const output = {} as Record<PrelaunchExportFile, string>;
  for (const { name } of prelaunchExportFiles) output[name] = '';
  const counts = await runPrelaunchExport(
    fixture.app,
    async (file, chunk) => {
      output[file] += chunk;
    },
    batchSize === undefined ? {} : { batchSize },
  );
  return { output, counts };
}

before(async () => {
  fixture = await createPartnerFixture('test:e6-02');
  const erasure = partnerErasure(fixture, async () => {});

  // A member in every status (item 7).
  world.members = {};
  for (const status of [
    'signed_in',
    'pending',
    'verified',
    'expired',
    'bounced',
    'unsubscribed',
  ]) {
    world.members[status] = await insertSteamMember(fixture, { status });
  }
  world.members.disqualified = await insertSteamMember(fixture, {
    status: 'disqualified',
    verified: true,
  });
  world.members.noPersona = await insertSteamMember(fixture, {
    status: 'signed_in',
    persona: null,
  });
  world.members.emojiName = await insertSteamMember(fixture, {
    status: 'signed_in',
    persona: emojiPersona,
  });
  world.members.erasure_pending = await insertSteamMember(fixture, {
    status: 'verified',
  });
  world.members.erased = await insertSteamMember(fixture, {
    status: 'verified',
  });

  // News consent (E6-04): given on the member status page, given at signup
  // to the microsecond, and given then withdrawn.
  const marketing = createMarketingRepository(fixture.app);
  world.consent = {
    given: await insertSteamMember(fixture, { status: 'verified' }),
    givenAtSignup: await insertSteamMember(fixture, { status: 'verified' }),
    withdrawn: await insertSteamMember(fixture, { status: 'verified' }),
  };
  await marketing.grant(
    world.consent.given.id,
    marketingOptInCopy.version,
    consentAt,
  );
  await fixture.owner.execute({
    text: `UPDATE subscriber SET marketing_consent_at = $2::timestamptz,
        marketing_consent_version = $3, marketing_consent_source = 'signup'
      WHERE id = $1`,
    values: [
      world.consent.givenAtSignup.id,
      consentAtMicros,
      marketingOptInCopy.version,
    ],
  });
  await marketing.grant(
    world.consent.withdrawn.id,
    marketingOptInCopy.version,
    consentAt,
  );
  await marketing.withdraw(world.consent.withdrawn.id, withdrawnAt);

  // A member referrer and every kind of edge (item 1).
  world.user = await insertSteamMember(fixture, { status: 'verified' });
  world.friends = {
    credited: await insertSteamMember(fixture, { status: 'verified' }),
    attributed: await insertSteamMember(fixture, { status: 'pending' }),
    rejected: await insertSteamMember(fixture, { status: 'verified' }),
    voided: await insertSteamMember(fixture, { status: 'verified' }),
    left: await insertSteamMember(fixture, { status: 'unsubscribed' }),
    detached: await insertSteamMember(fixture, { status: 'verified' }),
  };
  await insertEdge(fixture, world.user.id, world.friends.credited.id);
  await insertEdge(fixture, world.user.id, world.friends.attributed.id, {
    state: 'attributed',
  });
  await insertEdge(fixture, world.user.id, world.friends.rejected.id, {
    state: 'rejected',
  });
  await insertEdge(fixture, world.user.id, world.friends.voided.id, {
    voided: true,
  });
  await insertEdge(fixture, world.user.id, world.friends.left.id);
  // The detached edge: its referrer is erased below (item 5).
  const erasedReferrer = await insertSteamMember(fixture, {
    status: 'verified',
  });
  world.detachedEdge = await insertEdge(
    fixture,
    erasedReferrer.id,
    world.friends.detached.id,
  );
  // An edge whose friend is erased below (item 10).
  world.erasedFriend = await insertSteamMember(fixture, { status: 'verified' });
  await insertEdge(fixture, world.user.id, world.erasedFriend.id);
  // A verified referrer with no Steam name has no user line (item 4).
  world.noNameReferrer = await insertSteamMember(fixture, {
    status: 'verified',
    persona: null,
  });
  world.noNameReferrerFriend = await insertSteamMember(fixture, {
    status: 'verified',
  });
  await insertEdge(
    fixture,
    world.noNameReferrer.id,
    world.noNameReferrerFriend.id,
  );
  // A referrer no longer verified, who keeps a verified_at, a code and a
  // Steam name, has no user line (item 2).
  world.lapsedReferrer = await insertSteamMember(fixture, {
    status: 'disqualified',
    verified: true,
  });
  world.lapsedReferrerFriend = await insertSteamMember(fixture, {
    status: 'verified',
  });
  await insertEdge(
    fixture,
    world.lapsedReferrer.id,
    world.lapsedReferrerFriend.id,
  );

  // A partner in every status (items 6 and 9), approved ones with their
  // approval record, active and paused ones linked to a Steam member.
  world.partners = {};
  for (const status of [
    'unconfirmed',
    'applied',
    'approved',
    'contract_sent',
    'active',
    'paused',
    'terminated',
    'rejected',
  ] as const) {
    const partner = await insertPartner(fixture, {
      status: status === 'terminated' ? 'active' : status,
      partnerType: status === 'paused' ? 'community' : 'creator',
    });
    world.partners[status] = partner.id;
    if (!['unconfirmed', 'applied', 'rejected'].includes(status)) {
      await recordApproval(fixture, partner.id);
    }
  }
  await setOwnName(fixture, world.partners.approved!, emojiOwnName);
  world.linked = await insertSteamMember(fixture, {
    status: 'verified',
    persona: 'Linked Persona',
  });
  await linkPartner(fixture, world.partners.active!, world.linked);
  await setOwnName(fixture, world.partners.active!, 'Partner Own Name');
  world.partnerFriend = await insertSteamMember(fixture, {
    status: 'verified',
  });
  await insertEdge(fixture, world.linked.id, world.partnerFriend.id, {
    partnerId: world.partners.active!,
  });
  // The same member's edge with no partner stays under its user line (item 3).
  world.linkedUserFriend = await insertSteamMember(fixture, {
    status: 'verified',
  });
  await insertEdge(fixture, world.linked.id, world.linkedUserFriend.id);

  world.pausedLinked = await insertSteamMember(fixture, {
    status: 'verified',
    persona: 'Paused Linked',
  });
  await linkPartner(fixture, world.partners.paused!, world.pausedLinked);

  // Terminated after an edge was written while it was active (item 6).
  const terminatedLinked = await insertSteamMember(fixture, {
    status: 'verified',
    persona: 'Terminated Linked',
  });
  await linkPartner(fixture, world.partners.terminated!, terminatedLinked);
  world.terminatedFriend = await insertSteamMember(fixture, {
    status: 'verified',
  });
  await insertEdge(fixture, terminatedLinked.id, world.terminatedFriend.id, {
    partnerId: world.partners.terminated!,
  });
  await fixture.owner.execute({
    text: `UPDATE partner SET status = 'terminated', status_changed_at = $2 WHERE id = $1`,
    values: [world.partners.terminated!, terminatedAt],
  });

  // Names (item 4): a 200-character name, a name whose 64th code unit starts
  // a surrogate pair, and an active partner with no name at all.
  for (const [key, name] of [
    ['long', longName],
    ['surrogate', surrogateName],
  ] as const) {
    const partner = await insertPartner(fixture, {
      status: 'active',
      partnerType: 'vendor',
    });
    await recordApproval(fixture, partner.id);
    await setOwnName(fixture, partner.id, name);
    world.partners[key] = partner.id;
  }
  const noName = await insertPartner(fixture, { status: 'active' });
  await recordApproval(fixture, noName.id);
  const noNameLinked = await insertSteamMember(fixture, {
    status: 'verified',
    persona: null,
  });
  await linkPartner(fixture, noName.id, noNameLinked);
  world.noNamePartnerFriend = await insertSteamMember(fixture, {
    status: 'verified',
  });
  await insertEdge(fixture, noNameLinked.id, world.noNamePartnerFriend.id, {
    partnerId: noName.id,
  });
  world.partners.noName = noName.id;

  // Purged partners (items 6 and 9): a rejected application and an active
  // partner, both purged.
  for (const [key, status] of [
    ['purgedRejected', 'rejected'],
    ['purgedActive', 'active'],
  ] as const) {
    const partner = await insertPartner(fixture, { status });
    if (status === 'active') await recordApproval(fixture, partner.id);
    await setOwnName(fixture, partner.id, `Purged ${key}`);
    await purgePartner(fixture, partner.id);
    world.partners[key] = partner.id;
  }

  // A partner with contact details stored (item 9).
  world.partners.contact = randomUUID();
  await fixture.owner.execute({
    text: `INSERT INTO partner (id, subscriber_id, status, status_changed_at,
        submitted_at, applied_at, partner_type, social_handles,
        promotion_platforms, follower_range, contact_method, contact_value,
        application_note, no_gambling)
      VALUES ($1, NULL, 'applied', $2, $2, $2, NULL, '{"x":"@contacthandle"}',
        ARRAY['x'], '5000_19999', 'discord', 'contact-value-1234',
        'An application note.', true)`,
    values: [world.partners.contact, joinedAt],
  });
  // Signed partners whose contact the site stores as a value (E6-04): an
  // active WhatsApp and a paused Telegram contact, and a terminated Discord
  // contact that stays off the line.
  for (const [key, status, method, value] of [
    ['whatsappActive', 'active', 'whatsapp', 'whatsapp-contact-5678'],
    ['telegramPaused', 'paused', 'telegram', 'telegram-contact-9012'],
    ['discordTerminated', 'terminated', 'discord', 'discord-contact-3456'],
  ] as const) {
    const id = randomUUID();
    await fixture.owner.execute({
      text: `INSERT INTO partner (id, subscriber_id, status, status_changed_at,
          submitted_at, applied_at, partner_type, social_handles,
          promotion_platforms, follower_range, contact_method, contact_value,
          no_gambling, contract_sent_at, contract_signed_at, contract_version)
        VALUES ($1, NULL, $2, $3, $3, $3, 'creator', '{"x":"@signedhandle"}',
          ARRAY['x'], '5000_19999', $4, $5, true, $3,
          ($3 AT TIME ZONE 'UTC')::date, 'v1')`,
      values: [id, status, joinedAt, method, value],
    });
    world.partners[key] = id;
  }
  // An e-mail-only partner contact is not a Steam member (item 7).
  world.members.emailOnly = {
    ...(await insertMember(fixture, { status: 'verified' })),
    steamId64: '',
    code: null,
  };

  // Erasure: the referrer of the detached edge, the erased friend and the
  // erased member, then a member left pending erasure.
  const erase = async (...ids: string[]) => {
    for (const id of ids) {
      const confirm = await erasure.signedConfirmation(id);
      assert.deepEqual(await confirm(), { kind: 'pending' });
    }
  };
  await erase(
    erasedReferrer.id,
    world.erasedFriend.id,
    world.members.erased!.id,
  );
  assert.equal(await erasure.fulfil(), 3);
  await erase(world.members.erasure_pending!.id);

  const { output } = await exportOnce();
  directory = await mkdtemp(join(tmpdir(), 'velskins-e6-02-'));
  const { writeFile } = await import('node:fs/promises');
  for (const { name } of prelaunchExportFiles) {
    files[name] = output[name];
    await writeFile(join(directory, name), output[name]);
    lines[name] = output[name]
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }
});

after(async () => {
  if (directory !== undefined)
    await rm(directory, { recursive: true, force: true });
  await fixture?.dispose();
});

function byKey(file: PrelaunchExportFile, key: string, value: string) {
  return lines[file].filter((line) => line[key] === value);
}

const partnerIds = () =>
  lines['partners.jsonl'].map((line) => line.externalPartnerId);

test('every contract line passes the E6-01 validator and every site line its schema', async () => {
  const contract = await validateExportDirectory(directory);
  assert.deepEqual(
    contract.files.flatMap((file) => file.errors),
    [],
  );
  assert.equal(contract.valid, true);
  const all = await validateExportDirectory(directory, prelaunchExportFiles);
  assert.deepEqual(
    all.files.map(({ file, errors }) => [file, errors]),
    prelaunchExportFiles.map(({ name }) => [name, []]),
  );
  assert.deepEqual(
    contractFiles.map(({ name }) => name),
    ['partners.jsonl', 'attributions.jsonl'],
  );
  for (const { name } of prelaunchExportFiles) {
    assert.ok(lines[name].length > 0, name);
    assert.ok(files[name].endsWith('\n'), name);
  }
});

test('two runs on the same data are byte-identical, whatever the page size', async () => {
  const again = await exportOnce();
  const paged = await exportOnce(2);
  for (const { name } of prelaunchExportFiles) {
    assert.equal(again.output[name], files[name], name);
    assert.equal(paged.output[name], files[name], `${name} in pages of 2`);
  }
  assert.deepEqual(
    again.counts,
    Object.fromEntries(
      prelaunchExportFiles.map(({ name }) => [name, lines[name].length]),
    ),
  );
});

test('each file is sorted by its key in byte order', () => {
  const keys: Record<PrelaunchExportFile, string> = {
    'partners.jsonl': 'externalPartnerId',
    'attributions.jsonl': 'referredSteamId64',
    'members.jsonl': 'steamId64',
    'partner-statuses.jsonl': 'externalPartnerId',
    'referrals.jsonl': 'referredSteamId64',
  };
  for (const [file, key] of Object.entries(keys) as [
    PrelaunchExportFile,
    string,
  ][]) {
    const values = lines[file].map((line) => String(line[key]));
    const sorted = [...values].sort((a, b) =>
      Buffer.compare(Buffer.from(a), Buffer.from(b)),
    );
    assert.deepEqual(values, sorted, file);
    assert.equal(new Set(values).size, values.length, file);
  }
});

test('reads are capped at the batch size', async () => {
  await assert.rejects(
    runPrelaunchExport(fixture.app, async () => {}, {
      batchSize: exportBatchSize + 1,
    }),
    RangeError,
  );
  const snapshot = await openExportSnapshot(fixture.app);
  try {
    await assert.rejects(snapshot.members(null, 0), RangeError);
    assert.equal((await snapshot.members(null, 1)).length, 1);
  } finally {
    await snapshot.close();
  }
});

test('item 1: a credited edge is one attribution line with the edge created_at', () => {
  const [line, ...rest] = byKey(
    'attributions.jsonl',
    'referredSteamId64',
    world.friends.credited.steamId64,
  );
  assert.deepEqual(rest, []);
  assert.deepEqual(line, {
    referredSteamId64: world.friends.credited.steamId64,
    externalPartnerId: world.user.id,
    attributedAt: iso(attributedAt),
  });
});

test('item 1: attributed-only, rejected, voided, detached and left edges are not attributions', () => {
  for (const [kind, friend] of Object.entries(world.friends)) {
    if (kind === 'credited') continue;
    assert.deepEqual(
      byKey('attributions.jsonl', 'referredSteamId64', friend.steamId64),
      [],
      kind,
    );
  }
});

test('item 1: attributed-only, rejected, voided and left edges are referral lines; a detached edge is neither', async () => {
  const expected = {
    attributed: { state: 'attributed' },
    rejected: { state: 'rejected', rejectedReason: 'manual' },
    voided: {
      state: 'confirmed',
      confirmedAt: iso(confirmedAt),
      voided: true,
      voidedAt: iso(voidedAt),
    },
    left: { state: 'confirmed', confirmedAt: iso(confirmedAt) },
  } as const;
  for (const [kind, fields] of Object.entries(expected)) {
    const friend = world.friends[kind as keyof typeof expected];
    const rest = fields as Record<string, unknown>;
    assert.deepEqual(
      byKey('referrals.jsonl', 'referredSteamId64', friend.steamId64),
      [
        {
          referredSteamId64: friend.steamId64,
          referrerId: world.user.id,
          state: rest.state,
          ...(rest.rejectedReason === undefined
            ? {}
            : { rejectedReason: rest.rejectedReason }),
          attributedAt: iso(attributedAt),
          ...(rest.confirmedAt === undefined
            ? {}
            : { confirmedAt: rest.confirmedAt }),
          voided: rest.voided === true,
          ...(rest.voidedAt === undefined ? {} : { voidedAt: rest.voidedAt }),
        },
      ],
      kind,
    );
  }
  // Item 11: the detached edge (its referrer erased) is on neither file, and
  // its friend keeps their own member line.
  const detached = world.friends.detached;
  const edge = await fixture.owner.readOne<{
    referrer_id: string | null;
    referred_id: string | null;
  }>({
    text: 'SELECT referrer_id, referred_id FROM referral_edge WHERE id = $1',
    values: [world.detachedEdge],
  });
  assert.deepEqual({ ...edge }, { referrer_id: null, referred_id: null });
  for (const file of ['referrals.jsonl', 'attributions.jsonl'] as const) {
    assert.deepEqual(
      byKey(file, 'referredSteamId64', detached.steamId64),
      [],
      file,
    );
    assert.equal(files[file].includes(detached.steamId64), false, file);
  }
  assert.deepEqual(
    byKey('members.jsonl', 'steamId64', detached.steamId64).map((line) => [
      line.memberId,
      line.status,
    ]),
    [[detached.id, 'verified']],
  );
});

test('a voided referral appears only as a voided record, never as an attribution', () => {
  const steamId64 = world.friends.voided.steamId64;
  assert.equal(files['attributions.jsonl'].includes(steamId64), false);
  const [referral] = byKey('referrals.jsonl', 'referredSteamId64', steamId64);
  assert.equal(referral?.voided, true);
  assert.equal(referral?.voidedAt, iso(voidedAt));
  // The admin's reason and name stay on the site (item 10).
  assert.equal(files['referrals.jsonl'].includes('Typed by the admin'), false);
  assert.equal(files['referrals.jsonl'].includes('admin.operator'), false);
  for (const line of lines['referrals.jsonl']) {
    assert.equal('void_reason' in line || 'voidReason' in line, false);
    assert.equal('voided_by' in line || 'voidedBy' in line, false);
  }
});

test('item 2: a user line for a still-verified referrer of an attribution line', () => {
  assert.deepEqual(
    byKey('partners.jsonl', 'externalPartnerId', world.user.id),
    [
      {
        externalPartnerId: world.user.id,
        kind: 'user',
        displayName: `Persona ${world.user.steamId64.slice(-4)}`,
        steamId64: world.user.steamId64,
        referralCode: world.user.code,
        approvedAt: iso(verifiedAt),
      },
    ],
  );
  // A partner's attribution names the partner's id, not its member's.
  assert.deepEqual(
    byKey(
      'attributions.jsonl',
      'referredSteamId64',
      world.partnerFriend.steamId64,
    ),
    [
      {
        referredSteamId64: world.partnerFriend.steamId64,
        externalPartnerId: world.partners.active,
        attributedAt: iso(attributedAt),
      },
    ],
  );
  // Members whose edges earn nothing have no user line.
  for (const member of Object.values(world.friends)) {
    assert.deepEqual(
      byKey('partners.jsonl', 'externalPartnerId', member.id),
      [],
    );
  }
  // A referrer no longer verified, with a verified_at, a code and a Steam
  // name kept, has no user line; the friend's credited edge is a referral
  // line only.
  const lapsed = world.lapsedReferrer;
  const lapsedFriend = world.lapsedReferrerFriend;
  assert.ok(lapsed.code);
  assert.deepEqual(byKey('partners.jsonl', 'externalPartnerId', lapsed.id), []);
  assert.equal(files['partners.jsonl'].includes(lapsed.steamId64), false);
  assert.deepEqual(
    byKey('attributions.jsonl', 'referredSteamId64', lapsedFriend.steamId64),
    [],
  );
  assert.deepEqual(
    byKey('referrals.jsonl', 'referredSteamId64', lapsedFriend.steamId64),
    [
      {
        referredSteamId64: lapsedFriend.steamId64,
        referrerId: lapsed.id,
        state: 'confirmed',
        attributedAt: iso(attributedAt),
        confirmedAt: iso(confirmedAt),
        voided: false,
      },
    ],
  );
});

test('item 3: a member linked to an exported partner keeps the SteamID64 on the partner line only', () => {
  const [partner] = byKey(
    'partners.jsonl',
    'externalPartnerId',
    world.partners.active!,
  );
  assert.equal(partner?.steamId64, world.linked.steamId64);
  const [user, ...rest] = byKey(
    'partners.jsonl',
    'externalPartnerId',
    world.linked.id,
  );
  assert.deepEqual(rest, []);
  assert.deepEqual(user, {
    externalPartnerId: world.linked.id,
    kind: 'user',
    displayName: 'Linked Persona',
    referralCode: world.linked.code,
    approvedAt: iso(verifiedAt),
  });
  // Its edge with no partner stays under the user line.
  assert.deepEqual(
    byKey(
      'attributions.jsonl',
      'referredSteamId64',
      world.linkedUserFriend.steamId64,
    ).map((line) => line.externalPartnerId),
    [world.linked.id],
  );
  const steamIds = lines['partners.jsonl']
    .map((line) => line.steamId64)
    .filter((value) => value !== undefined);
  assert.equal(new Set(steamIds).size, steamIds.length);
});

test('item 4: display names come from one function, shortened without splitting a pair', () => {
  const name = (key: string) =>
    byKey('partners.jsonl', 'externalPartnerId', world.partners[key]!)[0]
      ?.displayName;
  assert.equal(name('long'), 'L'.repeat(64));
  assert.equal(name('surrogate'), 's'.repeat(63));
  assert.equal(name('active'), 'Partner Own Name');
  // A partner without its own name takes its linked member's Steam name.
  assert.equal(name('paused'), 'Paused Linked');
  // A partner with no name at all has no line, and its edge is a referral only.
  assert.equal(name('noName'), undefined);
  assert.deepEqual(
    byKey(
      'attributions.jsonl',
      'referredSteamId64',
      world.noNamePartnerFriend.steamId64,
    ),
    [],
  );
  assert.deepEqual(
    byKey(
      'referrals.jsonl',
      'referredSteamId64',
      world.noNamePartnerFriend.steamId64,
    ).map((line) => line.partnerId),
    [world.partners.noName],
  );
  // So does a verified referrer without a Steam name.
  assert.deepEqual(
    byKey('partners.jsonl', 'externalPartnerId', world.noNameReferrer.id),
    [],
  );
  assert.deepEqual(
    byKey(
      'attributions.jsonl',
      'referredSteamId64',
      world.noNameReferrerFriend.steamId64,
    ),
    [],
  );

  assert.equal(exportDisplayName(longName, 'Steam'), 'L'.repeat(64));
  assert.equal(exportDisplayName(surrogateName, null), 's'.repeat(63));
  assert.equal(
    exportDisplayName(`${'s'.repeat(62)}\u{1F600}`, null)?.length,
    64,
  );
  assert.equal(exportDisplayName(null, 'Steam name'), 'Steam name');
  assert.equal(exportDisplayName('Own', 'Steam name'), 'Own');
  assert.equal(exportDisplayName(null, null), null);
});

test('item 5: every attribution names a partners.jsonl line in the same export', () => {
  const ids = new Set(partnerIds());
  assert.ok(lines['attributions.jsonl'].length >= 3);
  for (const line of lines['attributions.jsonl']) {
    assert.ok(ids.has(line.externalPartnerId), String(line.externalPartnerId));
  }
});

test('item 6: only active and paused, unpurged partners are partners.jsonl lines; every partner has a status line', () => {
  assert.deepEqual([...exportedPartnerStatuses], ['active', 'paused']);
  const exported = new Set(partnerIds());
  const statusLines = new Map(
    lines['partner-statuses.jsonl'].map((line) => [
      line.externalPartnerId,
      line,
    ]),
  );
  for (const [key, id] of Object.entries(world.partners)) {
    const shouldExport = ['active', 'paused', 'long', 'surrogate'].includes(
      key,
    );
    assert.equal(exported.has(id), shouldExport, key);
    assert.ok(statusLines.has(id), key);
  }
  for (const status of [
    'unconfirmed',
    'applied',
    'approved',
    'contract_sent',
    'active',
    'paused',
    'terminated',
    'rejected',
  ]) {
    assert.equal(statusLines.get(world.partners[status])?.status, status);
  }
  assert.equal(
    lines['partner-statuses.jsonl'].length,
    Object.keys(world.partners).length,
  );
  assert.deepEqual(
    lines['partners.jsonl']
      .filter((line) => line.kind !== 'user')
      .map((line) => line.externalPartnerId)
      .sort(),
    [
      world.partners.active,
      world.partners.paused,
      world.partners.long,
      world.partners.surrogate,
    ].sort(),
  );
  // A terminated partner's edge is on the referral line only.
  assert.deepEqual(
    byKey(
      'attributions.jsonl',
      'referredSteamId64',
      world.terminatedFriend.steamId64,
    ),
    [],
  );
  assert.deepEqual(
    byKey(
      'referrals.jsonl',
      'referredSteamId64',
      world.terminatedFriend.steamId64,
    ).map((line) => [line.partnerId, line.state]),
    [[world.partners.terminated, 'confirmed']],
  );
  // An approved partner's status line carries its programme data.
  const approved = statusLines.get(world.partners.approved);
  assert.equal(approved?.kind, 'creator');
  assert.match(String(approved?.referralCode), /^P/u);
  assert.equal(approved?.approvedAt, iso(approvedAt));
  // An application not approved has no kind, code or approval time.
  const applied = statusLines.get(world.partners.applied);
  assert.deepEqual(Object.keys(applied ?? {}), [
    'externalPartnerId',
    'status',
    'statusChangedAt',
    'submittedAt',
    'appliedAt',
  ]);
  const unconfirmed = statusLines.get(world.partners.unconfirmed);
  assert.equal('appliedAt' in (unconfirmed ?? {}), false);
});

test('item 7: the member line holds every Steam member except those who left or asked to be deleted', () => {
  assert.deepEqual(
    [...unexportedMemberStatuses],
    ['unsubscribed', 'erasure_pending', 'erased'],
  );
  const members = new Map(
    lines['members.jsonl'].map((line) => [line.memberId, line]),
  );
  const expected: Record<string, string | null> = {
    signed_in: 'signed_in',
    pending: 'pending',
    verified: 'verified',
    expired: 'expired',
    bounced: 'bounced',
    disqualified: 'disqualified',
    unsubscribed: null,
    erasure_pending: null,
    erased: null,
    emailOnly: null,
  };
  for (const [key, status] of Object.entries(expected)) {
    const member = world.members[key]!;
    assert.equal(members.get(member.id)?.status, status ?? undefined, key);
  }
  const statuses = new Set(lines['members.jsonl'].map((line) => line.status));
  for (const status of unexportedMemberStatuses) {
    assert.equal(statuses.has(status), false, status);
  }
  // A friend who left keeps the referral line but has no member line.
  assert.equal(members.has(world.friends.left.id), false);
});

test('item 8: the member line carries exactly the documented fields, and the e-mail only once verified', () => {
  const [verified] = byKey(
    'members.jsonl',
    'memberId',
    world.members.verified!.id,
  );
  assert.deepEqual(verified, {
    memberId: world.members.verified!.id,
    steamId64: world.members.verified!.steamId64,
    steamName: `Persona ${world.members.verified!.steamId64.slice(-4)}`,
    status: 'verified',
    firstSignInAt: iso(joinedAt),
    email: world.members.verified!.email,
    emailVerifiedAt: iso(verifiedAt),
  });
  // An unverified member's line has no e-mail even when one is stored.
  const pending = world.members.pending!;
  assert.ok(pending.email);
  const [line] = byKey('members.jsonl', 'memberId', pending.id);
  assert.deepEqual(Object.keys(line ?? {}), [
    'memberId',
    'steamId64',
    'steamName',
    'status',
    'firstSignInAt',
  ]);
  assert.equal(files['members.jsonl'].includes(pending.email), false);
  // No Steam name stored: none exported.
  const [noPersona] = byKey(
    'members.jsonl',
    'memberId',
    world.members.noPersona!.id,
  );
  assert.equal('steamName' in (noPersona ?? {}), false);
  // The longest Steam name the column holds is exported whole.
  const [emoji] = byKey(
    'members.jsonl',
    'memberId',
    world.members.emojiName!.id,
  );
  assert.equal(emoji?.steamName, emojiPersona);
  assert.equal(
    PrelaunchMemberLine.safeParse({
      ...verified,
      steamName: `${emojiPersona}x`,
    }).success,
    false,
  );
  assert.equal(
    PrelaunchMemberLine.safeParse({ ...verified, limited: false }).success,
    false,
  );
  assert.equal(
    PrelaunchMemberLine.safeParse({ ...line, email: pending.email }).success,
    false,
  );
});

test('item 9: a purged partner has only its id, status and times; an unsigned partner has no contact details', () => {
  const statusLine = (key: string) =>
    byKey(
      'partner-statuses.jsonl',
      'externalPartnerId',
      world.partners[key]!,
    )[0];
  for (const key of ['purgedRejected', 'purgedActive']) {
    assert.deepEqual(Object.keys(statusLine(key) ?? {}), [
      'externalPartnerId',
      'status',
      'statusChangedAt',
      'submittedAt',
      'appliedAt',
    ]);
  }
  assert.equal(statusLine('purgedActive')?.status, 'active');
  const contact = statusLine('contact');
  assert.deepEqual(contact, {
    externalPartnerId: world.partners.contact,
    status: 'applied',
    statusChangedAt: iso(joinedAt),
    submittedAt: iso(joinedAt),
    appliedAt: iso(joinedAt),
  });
  for (const value of [
    'contact-value-1234',
    'discord',
    '@contacthandle',
    'An application note.',
  ]) {
    assert.equal(files['partner-statuses.jsonl'].includes(value), false, value);
  }
  // The partner's own name is carried in full, its Steam link and code too.
  assert.deepEqual(statusLine('long'), {
    externalPartnerId: world.partners.long,
    status: 'active',
    statusChangedAt: statusLine('long')?.statusChangedAt,
    submittedAt: statusLine('long')?.submittedAt,
    appliedAt: statusLine('long')?.appliedAt,
    kind: 'vendor',
    referralCode: statusLine('long')?.referralCode,
    approvedAt: iso(approvedAt),
    displayName: longName,
    contactMethod: 'email',
  });
  assert.equal(statusLine('active')?.steamId64, world.linked.steamId64);
  assert.equal(statusLine('paused')?.displayName, undefined);
  // The longest own name the column holds is carried whole.
  assert.equal(statusLine('approved')?.displayName, emojiOwnName);
  assert.equal(
    PrelaunchPartnerStatusLine.safeParse({
      ...statusLine('approved'),
      displayName: `${emojiOwnName}x`,
    }).success,
    false,
  );
  assert.equal(
    PrelaunchPartnerStatusLine.safeParse({
      ...contact,
      contactMethod: 'discord',
    }).success,
    false,
  );
});

test('E6-04: a member whose consent is in force carries its exact time and version; one who withdrew has none', () => {
  const member = (key: 'given' | 'givenAtSignup' | 'withdrawn') =>
    byKey('members.jsonl', 'memberId', world.consent[key].id)[0];
  assert.deepEqual(member('given'), {
    memberId: world.consent.given.id,
    steamId64: world.consent.given.steamId64,
    steamName: `Persona ${world.consent.given.steamId64.slice(-4)}`,
    status: 'verified',
    firstSignInAt: iso(joinedAt),
    email: world.consent.given.email,
    emailVerifiedAt: iso(verifiedAt),
    marketingConsent: { givenAt: iso(consentAt), version: 'v4' },
  });
  assert.equal(marketingOptInCopy.version, 'v4');
  assert.deepEqual(member('givenAtSignup')?.marketingConsent, {
    givenAt: consentAtMicros,
    version: 'v4',
  });
  // Withdrawn: the object is left out, never null.
  const withdrawn = member('withdrawn');
  assert.ok(withdrawn);
  assert.equal('marketingConsent' in withdrawn, false);
  assert.deepEqual(Object.keys(withdrawn), [
    'memberId',
    'steamId64',
    'steamName',
    'status',
    'firstSignInAt',
    'email',
    'emailVerifiedAt',
  ]);
  assert.equal(
    files['members.jsonl'].includes('"marketingConsent":null'),
    false,
  );
  // Only the three consent members carry it in this world.
  assert.deepEqual(
    lines['members.jsonl']
      .filter((line) => 'marketingConsent' in line)
      .map((line) => line.memberId)
      .sort(),
    [world.consent.given.id, world.consent.givenAtSignup.id].sort(),
  );
  // The schema stays strict: no null, no unknown version, no other field.
  const given = member('given')!;
  for (const marketingConsent of [
    null,
    { givenAt: iso(consentAt) },
    { givenAt: iso(consentAt), version: 'v3' },
    { givenAt: iso(consentAt), version: 'v4', source: 'signup' },
    { givenAt: 'yesterday', version: 'v4' },
  ]) {
    assert.equal(
      PrelaunchMemberLine.safeParse({ ...given, marketingConsent }).success,
      false,
      JSON.stringify(marketingConsent),
    );
  }
});

test('E6-04: only an active or paused, unpurged partner carries its contact; the value only when the site stores one', () => {
  assert.deepEqual([...contactPartnerStatuses], ['active', 'paused']);
  const statusLine = (key: string) =>
    byKey(
      'partner-statuses.jsonl',
      'externalPartnerId',
      world.partners[key]!,
    )[0];
  assert.deepEqual(statusLine('whatsappActive'), {
    externalPartnerId: world.partners.whatsappActive,
    status: 'active',
    statusChangedAt: iso(joinedAt),
    submittedAt: iso(joinedAt),
    appliedAt: iso(joinedAt),
    kind: 'creator',
    contactMethod: 'whatsapp',
    contactValue: 'whatsapp-contact-5678',
  });
  assert.equal(statusLine('telegramPaused')?.contactMethod, 'telegram');
  assert.equal(
    statusLine('telegramPaused')?.contactValue,
    'telegram-contact-9012',
  );
  // E-mail: the method only; the address is on the linked member's line.
  for (const key of ['active', 'paused', 'long', 'surrogate']) {
    assert.equal(statusLine(key)?.contactMethod, 'email', key);
    assert.equal('contactValue' in (statusLine(key) ?? {}), false, key);
  }
  // Every other status, and a purged partner, has no contact field.
  for (const [key, id] of Object.entries(world.partners)) {
    const line = statusLine(key)!;
    const signed =
      (contactPartnerStatuses as readonly string[]).includes(
        String(line.status),
      ) && !key.startsWith('purged');
    if (signed) continue;
    assert.equal('contactMethod' in line, false, key);
    assert.equal('contactValue' in line, false, key);
    assert.equal(line.externalPartnerId, id);
  }
  assert.equal(statusLine('discordTerminated')?.status, 'terminated');
  assert.equal(statusLine('purgedActive')?.status, 'active');
  for (const value of [
    'discord',
    'discord-contact-3456',
    'contact-value-1234',
  ]) {
    assert.equal(files['partner-statuses.jsonl'].includes(value), false, value);
  }
  // The schema refuses a contact on any other status, a value for e-mail,
  // a missing value for a valued method, and null.
  const valued = statusLine('whatsappActive')!;
  const email = statusLine('active')!;
  for (const [base, change] of [
    [valued, { status: 'terminated' }],
    [valued, { status: 'approved' }],
    [valued, { contactValue: undefined }],
    [valued, { contactValue: null }],
    [valued, { contactValue: 'x'.repeat(101) }],
    [valued, { contactMethod: 'signal' }],
    [email, { contactValue: 'someone@example.test' }],
    [email, { contactMethod: undefined, contactValue: 'value' }],
  ] as const) {
    const candidate = Object.fromEntries(
      Object.entries({ ...base, ...change }).filter(
        ([, value]) => value !== undefined,
      ),
    );
    assert.equal(
      PrelaunchPartnerStatusLine.safeParse(candidate).success,
      false,
      JSON.stringify(change),
    );
  }
  assert.equal(
    PrelaunchPartnerStatusLine.safeParse({
      ...valued,
      contactValue: 'x'.repeat(100),
    }).success,
    true,
  );
});

test('item 10: an edge whose friend was erased is not exported', () => {
  assert.equal(
    lines['referrals.jsonl'].some(
      (line) => line.referredSteamId64 === world.erasedFriend.steamId64,
    ),
    false,
  );
  for (const file of prelaunchExportFiles) {
    assert.equal(
      files[file.name].includes(world.erasedFriend.steamId64),
      false,
      file.name,
    );
    assert.equal(
      files[file.name].includes(world.members.erased!.steamId64),
      false,
      file.name,
    );
  }
  const [left] = byKey(
    'referrals.jsonl',
    'referredSteamId64',
    world.friends.left.steamId64,
  );
  assert.equal(
    PrelaunchReferralLine.safeParse({ ...left, voidReason: 'x' }).success,
    false,
  );
  assert.equal(
    PrelaunchReferralLine.safeParse({ ...left, voided: true }).success,
    false,
  );
});

test('a line that fails its schema stops the export, naming the field and never the value', async () => {
  const bad = randomUUID();
  await fixture.owner.execute({
    text: `INSERT INTO subscriber (id, steam_id64, status, email, email_normalised,
        email_domain, created_at, updated_at, verified_at, signup_had_ref,
        email_submitted_at)
      VALUES ($1, '10000000000000999', 'pending', 'not an address',
        'not an address', 'example.test', $2, $2, $2, false, $2)`,
    values: [bad, joinedAt],
  });
  try {
    await assert.rejects(
      runPrelaunchExport(fixture.app, async () => {}),
      (error: unknown) => {
        assert.ok(error instanceof ExportLineInvalidError);
        assert.equal(error.code, 'invalid_input');
        assert.match(error.message, /^members\.jsonl:1: email: /u);
        assert.equal(error.message.includes('not an address'), false);
        return true;
      },
    );
  } finally {
    await fixture.owner.execute({
      text: 'DELETE FROM subscriber WHERE id = $1',
      values: [bad],
    });
  }
});

test('the output directory is refused inside the repository', () => {
  assert.throws(() => exportOutputDirectory([]), /Usage/u);
  assert.throws(() => exportOutputDirectory(['--output=']), /Usage/u);
  for (const inside of [root, join(root, 'dist'), join(root, 'public/x')]) {
    assert.throws(
      () => exportOutputDirectory([`--output=${inside}`]),
      /outside the repository/u,
    );
  }
  const outside = join(tmpdir(), 'velskins-export');
  assert.equal(exportOutputDirectory([`--output=${outside}`]), outside);
});

test('the script writes 0600 files in a new 0700 directory, validated, and refuses an existing one', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'velskins-e6-02-cli-'));
  const output = join(parent, 'export');
  const env = { ...process.env, DATABASE_URL: fixture.appDatabaseUrl };
  try {
    const { stdout } = await run(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/export-prelaunch.ts',
        `--output=${output}`,
        '--rehearsal',
      ],
      { cwd: root, env },
    );
    assert.deepEqual(
      JSON.parse(stdout),
      Object.fromEntries(
        prelaunchExportFiles.map(({ name }) => [name, lines[name].length]),
      ),
    );
    assert.equal((await stat(output)).mode & 0o777, 0o700);
    assert.deepEqual(
      (await readdir(output)).sort(),
      prelaunchExportFiles.map(({ name }) => name).sort(),
    );
    for (const { name } of prelaunchExportFiles) {
      assert.equal((await stat(join(output, name))).mode & 0o777, 0o600, name);
      assert.equal(
        await readFile(join(output, name), 'utf8'),
        files[name],
        name,
      );
    }
    await assert.rejects(
      run(
        process.execPath,
        [
          '--import',
          'tsx',
          'scripts/export-prelaunch.ts',
          `--output=${output}`,
          '--rehearsal',
        ],
        { cwd: root, env },
      ),
      /EEXIST/u,
    );
    // The earlier export is untouched.
    assert.equal(
      await readFile(join(output, 'partners.jsonl'), 'utf8'),
      files['partners.jsonl'],
    );
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
