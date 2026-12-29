// E11.7-15: local sample data for the partner programme.
//
//   DATABASE_URL=<local app-role URL> EMAIL_TOKEN_SECRET=<the app's> \
//     npm run seed:partners -- [--json=<file>]
//
// For local use only. It refuses a database host other than this machine, a
// production environment, and a database it has already seeded. Every row is
// written through the domain services the site itself uses, with the same
// checks, audit records and queued (never dispatched) emails:
//
// - members with a range of counts (0, 2, 3, 7, 10, 21 and 39
//   confirmed referrals), with pending referrals, voids and an un-void;
// - partners of each type and in each lifecycle status, from an unconfirmed
//   application to an active, a paused, a terminated and a rejected partner;
// - attempts through partner short links and typed codes, which cannot
//   attribute a friend until the partner has a verified Steam member.
//
// The clock is the wall clock, strictly increasing, because the database
// stamps creation times itself (`subscriber.created_at`, `audit_log.at`) and
// every service timestamp must follow them. It prints, and with `--json`
// writes, the local links that open each sample state: they carry bearer
// tokens for sample people and are for this machine only.
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { marketingOptInCopy } from '../src/copy/marketing.ts';
import { createPartnerSeedRepository } from '../src/server/db/partner-seed.ts';
import { createPool, type DatabasePool } from '../src/server/db/pool.ts';
import { createSubscriberRepository } from '../src/server/db/subscriber.ts';
import { withTransaction } from '../src/server/db/transaction.ts';
import { createEmailQueue } from '../src/server/email/queue.ts';
import { createFlagService } from '../src/server/flags/service.ts';
import { createPartnerActivationJob } from '../src/server/partner/activation.ts';
import {
  createPartnerApplicationProcessor,
  createPartnerSubmitService,
} from '../src/server/partner/application.ts';
import { createPartnerConfirmationService } from '../src/server/partner/confirm.ts';
import { createPartnerDashboardService } from '../src/server/partner/dashboard.ts';
import {
  emptyPartnerApplicationValues,
  parsePartnerApplication,
} from '../src/server/partner/fields.ts';
import { createPartnerLeaderboardJob } from '../src/server/partner/leaderboard.ts';
import { createPartnerIntakeJob } from '../src/server/partner/intake.ts';
import { createPartnerFirstSignupJob } from '../src/server/partner/notification-mail.ts';
import {
  partnerApplicationIpWindowMs,
  type PartnerType,
} from '../src/server/partner/config.ts';
import { createPartnerReviewService } from '../src/server/partner/review.ts';
import {
  createPartnerSignupIssuer,
  findPartnerSignupLink,
  linkPartnerToSteam,
} from '../src/server/partner/signup-link.ts';
import { createMemberSessionService } from '../src/server/session/index.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';
import { partnerShortLink } from '../src/server/partner/short-link.ts';
import { createPartnerWelcomeJob } from '../src/server/partner/welcome.ts';
import { consumeRateLimit } from '../src/server/ratelimit/consume.ts';
import { createPartnerCodeRules } from '../src/server/referral/partner-code.ts';
import { createReferralService } from '../src/server/referral/service.ts';
import { createReferralVoidService } from '../src/server/referral/void.ts';
import { normaliseEmail } from '../src/server/subscriber/normalise-email.ts';
import { createSignupService } from '../src/server/subscriber/signup.ts';
import { createVerificationCompletionService } from '../src/server/verification/complete.ts';
import {
  deriveEmailToken,
  emailTokenSecret,
} from '../src/server/verification/token-derivation.ts';

/** The founder-command actor every seeded review decision records. */
export const seedActor = 'founder:local-seed';
/** The address domain of every sample person (RFC 6761's reserved `.test`). */
export const seedEmailDomain = 'partner-seed.example.test';
/** The first verified members to seed. */
const firstSignupSampleSize = 5;

const localHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Refuses anything but a database on this machine, outside production. */
export function assertLocalSeedTarget(
  databaseUrl: string,
  environment: NodeJS.ProcessEnv,
): void {
  if (environment.NODE_ENV === 'production') {
    throw new Error('The partner seed never runs with NODE_ENV=production.');
  }
  let host: string;
  try {
    host = new URL(databaseUrl).hostname;
  } catch {
    throw new Error('DATABASE_URL is not a valid URL.');
  }
  if (!localHosts.has(host)) {
    throw new Error(
      `The partner seed runs only against a database on this machine, not ${host}.`,
    );
  }
}

export interface SeedLink {
  readonly label: string;
  readonly path: string;
}

export interface SeedManifest {
  readonly baseUrl: string;
  readonly members: readonly (SeedLink & {
    readonly key: string;
    readonly code: string;
    readonly steamId64: string;
  })[];
  readonly partners: readonly {
    readonly key: string;
    readonly label: string;
    readonly type: string;
    readonly status: string;
    readonly code: string | null;
    readonly dashboardPath: string | null;
    readonly steamId64: string | null;
    readonly shortLinkPath: string | null;
  }[];
  readonly friends: readonly (SeedLink & {
    readonly key: string;
    readonly steamId64: string;
  })[];
  readonly verifyReplays: readonly (SeedLink & { readonly key: string })[];
}

interface Pending {
  readonly id: string;
  readonly email: string;
  readonly verifyToken: string;
  readonly steamId64: string;
}

interface Verified extends Pending {
  readonly code: string;
}

/** Seeds the programme through the domain services; returns its links. */
export async function seedPartnerProgramme(
  database: DatabasePool,
  options: { readonly baseUrl: string },
): Promise<SeedManifest> {
  // The process's own secret, which the verification completion and every
  // other service here derive their tokens from, so each link opens.
  const tokenSecret = emailTokenSecret();
  let last = 0;
  // The wall clock, strictly increasing (see the header).
  const clock = () => {
    last = Math.max(last + 1, new Date().getTime());
    return new Date(last);
  };
  const flags = createFlagService(database);
  await flags.set('partners.enabled', true, seedActor);
  const review = createPartnerReviewService(database, clock);
  const voids = createReferralVoidService(database, clock);
  const codeRules = createPartnerCodeRules(database);
  const seedRepository = createPartnerSeedRepository(database);
  const subscribers = createSubscriberRepository(database);
  const referrals = createReferralService(database, { clock });
  const prefix = () => randomBytes(16).toString('hex');

  const pendingTokens = new Map<string, string>();
  const signup = createSignupService(database, {
    clock,
    raiseFraudFlag: async () => undefined,
    // Sample addresses use a reserved domain with no mail exchanger, so the
    // live MX screen is not consulted.
    screenEmailDomain: async () => ({ flags: [] }),
    sendVerificationMail: async (mail) => {
      pendingTokens.set(mail.businessKey, mail.verificationUrl);
    },
  });
  const complete = createVerificationCompletionService(database, {
    clock,
  });

  let sequence = 0;
  const address = (role: string) => {
    sequence += 1;
    return `${role}-${String(sequence).padStart(3, '0')}@${seedEmailDomain}`;
  };

  /** A signup as the form makes it; returns the emailed verify token. */
  async function signUp(role: string, marketing = false): Promise<Pending> {
    const email = address(role);
    const steamId64 = `7656119${String(sequence).padStart(10, '0')}`;
    await subscribers.createSteamMember(steamId64, null, clock());
    pendingTokens.clear();
    const outcome = await signup({
      steamId64,
      email,
      marketingOptInVersion: marketing ? marketingOptInCopy.version : null,
      signupIpPrefixHash: null,
      // The service hands the token to this callback; the queued mail keeps
      // only its id.
      verificationUrl: (token) => token,
    });
    if (outcome.kind !== 'created') {
      throw new Error(
        outcome.kind === 'existing' || outcome.kind === 'already_verified'
          ? 'This database already holds the partner seed; use a fresh one.'
          : `A sample signup was refused (${outcome.kind}).`,
      );
    }
    const [verifyToken] = [...pendingTokens.values()];
    if (verifyToken === undefined)
      throw new Error('A sample signup queued no verification link.');
    return { id: outcome.subscriber.id, email, verifyToken, steamId64 };
  }

  async function verify(pending: Pending): Promise<Verified> {
    const completed = await complete(pending.verifyToken);
    if (completed.outcome !== 'verified' || completed.referralCode === null) {
      throw new Error(`A sample verification ended ${completed.outcome}.`);
    }
    return {
      ...pending,
      code: completed.referralCode,
    };
  }

  const member = async (role: string, marketing = false) =>
    verify(await signUp(role, marketing));

  /**
   * A friend who signs up through `code` and, unless pending, verifies. A
   * partner's link is `/r/{CODE}`, followed as a visitor follows it: an
   * inactive code redirects with no referrer, and only a live one reaches
   * the signed capture. A member's link carries `?ref=` directly.
   */
  async function friend(
    code: string,
    settings: {
      readonly method?: 'link' | 'code';
      readonly partnerLink?: boolean;
      readonly pending?: boolean;
    } = {},
  ): Promise<{ id: string; verified: Verified | null }> {
    const method = settings.method ?? 'link';
    let referralCode: string | null = code;
    if (method === 'link' && settings.partnerLink === true) {
      const location = (await partnerShortLink(database, code)).headers.get(
        'location',
      );
      referralCode = new URL(location ?? '/', options.baseUrl).searchParams.get(
        'ref',
      );
    }
    const pending = await signUp('friend');
    if (referralCode !== null) {
      const attributed = await referrals.attribute(
        pending.id,
        referralCode,
        true,
        method,
      );
      if (attributed.kind !== 'attributed')
        throw new Error(`A sample member referral ended ${attributed.kind}.`);
    }
    if (settings.pending === true) return { id: pending.id, verified: null };
    const verified = await verify(pending);
    return { id: verified.id, verified };
  }

  /** `count` friends, every third typing the code instead of the link. */
  async function friends(code: string, count: number, partnerLink = false) {
    const made = [];
    for (let index = 0; index < count; index += 1)
      made.push(
        await friend(code, {
          method: index % 3 === 2 ? 'code' : 'link',
          partnerLink,
        }),
      );
    return made;
  }

  async function voidReferral(referredId: string, reason: string) {
    await voids.voidReferral(referredId, reason, seedActor);
  }

  // ---------------------------------------------------------------------------
  // Partners: an application as the form submits it, applied by the intake
  // worker, confirmed by its link.
  const submit = createPartnerSubmitService(database, {
    clock,
    tokenSecret,
    screenEmailDomain: async () => ({ flags: [] }),
  });
  const intake = createPartnerIntakeJob(database, {
    clock,
    application: createPartnerApplicationProcessor(database, {
      clock,
      raiseFraudFlag: async () => undefined,
    }),
    reportFailure: async () => {
      throw new Error('A sample application failed in the intake worker.');
    },
  });
  const confirm = createPartnerConfirmationService(database, {
    clock,
    isEnabled: () => flags.isEnabled('partners.enabled'),
    consumeIpRateLimit: (prefixHash, now) =>
      consumeRateLimit(
        database,
        `partner:confirm:ip:${prefixHash}`,
        partnerApplicationIpWindowMs,
        now,
      ),
  });

  interface Application {
    readonly handle: string;
    readonly type: PartnerType;
    readonly code: string;
  }

  async function apply(
    application: Application,
    email: string,
    confirmed: boolean,
  ): Promise<{ partnerId: string; type: PartnerType; code: string }> {
    const check = await codeRules.check(application.code);
    const requestedCode =
      check.outcome === 'available' ? check.code : check.alternatives[0];
    if (requestedCode === undefined)
      throw new Error(`No sample code is available for ${application.code}.`);
    const parsed = parsePartnerApplication({
      ...emptyPartnerApplicationValues,
      handle_x: application.handle,
      email_address: email,
      contact_method: 'email',
      promotion_platforms: ['x'],
      follower_range:
        application.type === 'creator' ? '20000_49999' : '5000_19999',
      application_note: 'Short videos and a pinned link.',
      no_gambling: true,
    });
    if (!parsed.ok)
      throw new Error(
        `A sample application was refused: ${Object.keys(parsed.errors).join(', ')}.`,
      );
    const submitted = await submit(
      {
        fields: parsed.fields,
        signupIpPrefixHash: randomBytes(32),
        challengeTimedOut: false,
        challengeToken: prefix(),
      },
      () => undefined,
    );
    if (submitted.kind !== 'accepted')
      throw new Error(`A sample application ended ${submitted.kind}.`);
    await intake.run();
    const normalised = normaliseEmail(email)?.normalised;
    const unconfirmed =
      normalised === undefined
        ? null
        : await seedRepository.unconfirmedApplication(normalised);
    if (unconfirmed === null)
      throw new Error('A sample application has no confirmation link.');
    if (confirmed) {
      const outcome = await confirm(
        deriveEmailToken(unconfirmed.confirmation_token_id, tokenSecret),
        prefix(),
      );
      if (outcome.kind !== 'confirmed')
        throw new Error(`A sample confirmation ended ${outcome.kind}.`);
    }
    return {
      partnerId: unconfirmed.id,
      type: application.type,
      code: requestedCode,
    };
  }

  const contract = () => ({
    date: clock().toISOString().slice(0, 10),
    version: 'partner-v1',
    reference: 'sample-contract',
  });

  const settings = getCampaignSettings();
  const issueSignup = createPartnerSignupIssuer(
    database,
    {
      canonicalHost: settings.site.canonicalHost,
      signupLinkTtlDays: settings.partners.signupLinkTtlDays,
    },
    clock,
  );
  const partnerSteamIds = new Map<string, string>();

  async function activate(
    application: Awaited<ReturnType<typeof apply>>,
    existing?: Verified,
  ): Promise<string> {
    const { partnerId, type, code } = application;
    await review.approve(partnerId, code, type, seedActor);
    await review.contractSent(partnerId, seedActor);
    await review.contractSigned(partnerId, contract(), seedActor);
    const issued = await issueSignup({ partnerId, actor: seedActor });
    if (issued === null)
      throw new Error('The sample partner did not receive a sign-up link.');
    const pending = existing ?? (await signUp('linked-partner'));
    await withTransaction(database, async (connection) => {
      const link = await findPartnerSignupLink(
        connection,
        new URL(issued).searchParams.get('t'),
        clock(),
      );
      const signedIn = await createSubscriberRepository(
        connection,
      ).findSteamMember(pending.steamId64, true);
      if (
        link === null ||
        signedIn === null ||
        !(await linkPartnerToSteam(connection, link.id, signedIn, clock))
      ) {
        throw new Error('The sample partner could not link its Steam account.');
      }
    });
    if (existing === undefined) await verify(pending);
    partnerSteamIds.set(partnerId, pending.steamId64);
    await drainActivation();
    return code;
  }

  const activation = createPartnerActivationJob(database);
  async function drainActivation() {
    while ((await activation.run(100)) > 0) {
      // Each batch is capped; run until nothing is left.
    }
  }

  // ---------------------------------------------------------------------------
  // The run.
  const members: SeedManifest['members'][number][] = [];
  const recordMember = (key: string, label: string, verified: Verified) =>
    members.push({
      key,
      label,
      code: verified.code,
      path: '/me',
      steamId64: verified.steamId64,
    });

  const early = [];
  for (let index = 0; index < firstSignupSampleSize; index += 1)
    early.push(await member('early'));
  recordMember(
    'first-signups-no-referrals',
    'One of the first signups, no referrals',
    early[0]!,
  );

  const memberStages: readonly [string, string, number, boolean][] = [
    ['no-referrals', 'No referrals', 0, false],
    ['two-referrals', '2 confirmed referrals', 2, false],
    ['three-referrals', '3 confirmed referrals', 3, false],
    ['seven-referrals', '7 confirmed and 1 pending', 7, false],
    [
      'ten-referrals',
      '10 confirmed with marketing consent: auto-invite candidate',
      10,
      true,
    ],
    ['twenty-one-referrals', '21 confirmed', 21, false],
    ['thirty-nine-referrals', '39 confirmed', 39, false],
  ];
  for (const [key, label, count, marketing] of memberStages) {
    const referrer = await member('member', marketing);
    await friends(referrer.code, count);
    if (key === 'seven-referrals')
      await friend(referrer.code, { pending: true });
    recordMember(key, label, referrer);
  }

  // Voids: 5 confirmed, 3 voided.
  const voided = await member('member');
  const voidedFriends = await friends(voided.code, 5);
  for (const made of voidedFriends.slice(0, 3))
    await voidReferral(made.id, 'Sample void: one household');
  recordMember('voided-below-threshold', '5 confirmed, 3 voided', voided);
  // An un-void restores: 4 confirmed, 2 voided, 1 restored, back to 3.
  const restored = await member('member');
  const restoredFriends = await friends(restored.code, 4);
  for (const made of restoredFriends.slice(0, 2))
    await voidReferral(made.id, 'Sample void: under review');
  await voids.unvoidReferral(
    restoredFriends[0]!.id,
    'Sample un-void: review cleared',
    seedActor,
  );
  recordMember(
    'unvoided-restored',
    '4 confirmed, 2 voided, 1 restored',
    restored,
  );

  // ---------------------------------------------------------------------------
  // Partners.
  const partners: SeedManifest['partners'][number][] = [];
  const friendLinks: SeedManifest['friends'][number][] = [];
  const verifyReplays: SeedManifest['verifyReplays'][number][] = [];
  const live = new Map<string, string>();

  // The creator's three earlier referrals remain on the Steam member.
  // The linking step binds the Steam member and preserves its earlier referrals.
  const creator = await member('partner');
  const retroactive = await friends(creator.code, 3);
  const creatorApplication = await apply(
    { handle: 'Maya Sample', type: 'creator', code: 'MAYASTUDIO' },
    creator.email,
    true,
  );
  const creatorCode = await activate(creatorApplication, creator);
  await drainActivation();
  const creatorFriends = [];
  for (let index = 0; index < 41; index += 1)
    creatorFriends.push(
      await friend(creatorCode, {
        method: index % 4 === 3 ? 'code' : 'link',
        partnerLink: true,
      }),
    );
  await friend(creatorCode, { partnerLink: true, pending: true });
  await friend(creatorCode, { partnerLink: true, pending: true });
  await voidReferral(creatorFriends[5]!.id, 'sample partner referral');
  await voidReferral(creatorFriends[6]!.id, 'sample restored partner referral');
  await voids.unvoidReferral(
    creatorFriends[6]!.id,
    'sample referral restored',
    seedActor,
  );
  live.set('active-creator', creatorApplication.partnerId);
  friendLinks.push(
    {
      key: 'partner-friend-retroactive',
      label: 'Referred before the partner was approved',
      path: '/me',
      steamId64: retroactive[0]!.verified!.steamId64,
    },
    {
      key: 'partner-friend-10',
      label: 'Joined through a partner link',
      path: '/me',
      steamId64: creatorFriends[0]!.verified!.steamId64,
    },
    {
      key: 'partner-friend-15',
      label: 'Joined through a partner code',
      path: '/me',
      steamId64: creatorFriends[25]!.verified!.steamId64,
    },
    {
      key: 'partner-friend-20',
      label: 'Joined through a partner referral',
      path: '/me',
      steamId64: creatorFriends[40]!.verified!.steamId64,
    },
    {
      key: 'partner-friend-voided',
      label: 'A voided partner referral',
      path: '/me',
      steamId64: creatorFriends[5]!.verified!.steamId64,
    },
  );
  verifyReplays.push(
    {
      key: 'verified-partner-friend',
      label:
        'Verification success for a partner-referred friend (replayed link)',
      path: `/verify?token=${encodeURIComponent(creatorFriends[40]!.verified!.verifyToken)}`,
    },
    {
      key: 'verified-member-friend',
      label:
        'Verification success for a member-referred friend (replayed link)',
      path: `/verify?token=${encodeURIComponent(voidedFriends[4]!.verified!.verifyToken)}`,
    },
  );

  const secondStandardApplication = await apply(
    { handle: 'Kai Sample', type: 'community', code: 'KAIPLAYS' },
    address('partner'),
    true,
  );
  const secondStandardCode = await activate(secondStandardApplication);
  const secondStandardFriends = await friends(secondStandardCode, 4, true);
  live.set('active-standard-second', secondStandardApplication.partnerId);
  friendLinks.push({
    key: 'standard-friend',
    label: 'Joined through a community partner',
    path: '/me',
    steamId64: secondStandardFriends[0]!.verified!.steamId64,
  });

  // The active vendor partner.
  const standardApplication = await apply(
    { handle: 'Lena Sample', type: 'vendor', code: 'LENAPLAYS' },
    address('partner'),
    true,
  );
  const standardCode = await activate(standardApplication);
  await friends(standardCode, 2, true);
  await friend(standardCode, { partnerLink: true, pending: true });
  live.set('active-standard', standardApplication.partnerId);

  // Paused: three partner friends, then a signup through the member's own
  // code after the pause, which is a plain member referral with no perks.
  const pausedMember = await member('partner');
  const pausedApplication = await apply(
    { handle: 'River Sample', type: 'creator', code: 'RIVERNOTES' },
    pausedMember.email,
    true,
  );
  const pausedCode = await activate(pausedApplication, pausedMember);
  await friends(pausedCode, 3, true);
  await review.pause(pausedApplication.partnerId, seedActor);
  await friend(pausedMember.code, { method: 'code' });
  live.set('paused-creator', pausedApplication.partnerId);

  // Terminated after one partner friend.
  const terminatedApplication = await apply(
    { handle: 'Tomas Sample', type: 'community', code: 'TOMASLIST' },
    address('partner'),
    true,
  );
  const terminatedCode = await activate(terminatedApplication);
  await friends(terminatedCode, 1, true);
  live.set('terminated-standard', terminatedApplication.partnerId);
  await review.terminate(terminatedApplication.partnerId, seedActor);

  // The waiting statuses, and a rejection with its email.
  const approved = await apply(
    { handle: 'Ivy Sample', type: 'community', code: 'IVYPICKS' },
    address('partner'),
    true,
  );
  await review.approve(
    approved.partnerId,
    approved.code,
    approved.type,
    seedActor,
  );
  const contractSent = await apply(
    { handle: 'Noah Sample', type: 'community', code: 'NOAHPLAYS' },
    address('partner'),
    true,
  );
  await review.approve(
    contractSent.partnerId,
    contractSent.code,
    contractSent.type,
    seedActor,
  );
  await review.contractSent(contractSent.partnerId, seedActor);
  const applied = await apply(
    { handle: 'Zara Sample', type: 'creator', code: 'ZARAMAKES' },
    address('partner'),
    true,
  );
  const rejected = await apply(
    { handle: 'Bruno Sample', type: 'creator', code: 'BRUNOCLIPS' },
    address('partner'),
    true,
  );
  await review.reject(rejected.partnerId, true, seedActor);
  const unconfirmed = await apply(
    { handle: 'Ellie Sample', type: 'community', code: 'ELLIEPICKS' },
    address('partner'),
    false,
  );

  // The jobs the maintenance worker runs: retroactive attribution, the
  // partner welcome, the first-signup email and the leaderboard snapshot.
  await drainActivation();
  const queue = createEmailQueue(database, clock);
  const welcome = createPartnerWelcomeJob(database, {
    clock,
    email: queue,
    tokenSecret,
  });
  while ((await welcome.run(100)) > 0) {
    // Capped batches until every live partner is welcomed.
  }
  const firstSignup = createPartnerFirstSignupJob(database, {
    clock,
    email: queue,
    tokenSecret,
  });
  while ((await firstSignup.run(100)) > 0) {
    // As above.
  }

  const dashboard = createPartnerDashboardService(database, {
    clock,
    isEnabled: () => flags.isEnabled('partners.enabled'),
    tokenSecret,
  });
  async function saveSettings(
    partnerId: string,
    settings: {
      readonly displayName: string;
      readonly show: boolean;
      readonly optionalEmail: boolean;
    },
  ) {
    const steamId64 = partnerSteamIds.get(partnerId);
    if (steamId64 === undefined)
      throw new Error('The sample has no linked account.');
    const sessions = createMemberSessionService(
      database,
      getCampaignSettings().session,
      clock,
    );
    const { token } = await sessions.create(steamId64);
    const session = await sessions.resolve(token, false);
    const read = await dashboard.read(session);
    if (read.kind !== 'authenticated' || session === null)
      throw new Error(`A sample dashboard read ended ${read.kind}.`);
    const form = new FormData();
    form.set('settings_token', read.settingsToken);
    form.set('csrf', session.csrf);
    form.set('display_name', settings.displayName);
    if (settings.show) form.set('show_on_leaderboard', 'yes');
    if (settings.optionalEmail) form.set('nonessential_email_enabled', 'yes');
    const saved = await dashboard.save(session, form, prefix());
    if (saved.kind !== 'saved')
      throw new Error(`A sample settings save ended ${saved.kind}.`);
  }

  await saveSettings(live.get('active-creator')!, {
    displayName: 'Maya Studio',
    show: true,
    optionalEmail: true,
  });
  await saveSettings(live.get('active-standard-second')!, {
    displayName: 'Kai Sample',
    show: false,
    optionalEmail: true,
  });
  await createPartnerLeaderboardJob(
    database,
    () => flags.isEnabled('partners.enabled'),
    clock,
  ).run();

  const codes = new Map<string, string>([
    ['active-creator', creatorCode],
    ['active-standard-second', secondStandardCode],
    ['active-standard', standardCode],
    ['paused-creator', pausedCode],
    ['terminated-standard', terminatedCode],
  ]);
  const describe = [
    [
      'active-creator',
      'Active creator, 41 partner referrals',
      'creator',
      'active',
    ],
    [
      'active-standard-second',
      'Second active community partner',
      'community',
      'active',
    ],
    ['active-standard', 'Active vendor partner', 'vendor', 'active'],
    ['paused-creator', 'Paused creator', 'creator', 'paused'],
    [
      'terminated-standard',
      'Terminated partnership',
      'community',
      'terminated',
    ],
  ] as const;
  for (const [key, label, type, status] of describe) {
    const steamId64 = partnerSteamIds.get(live.get(key)!) ?? null;
    const code = codes.get(key)!;
    partners.push({
      key,
      label,
      type,
      status,
      code,
      dashboardPath: '/partners/dashboard',
      steamId64,
      shortLinkPath: `/r/${code}`,
    });
  }
  for (const [key, label, type, status] of [
    ['approved-standard', 'Approved, code inactive', 'community', 'approved'],
    ['contract-sent-standard', 'Contract sent', 'community', 'contract_sent'],
    ['applied-creator', 'Applied, waiting for review', '', 'applied'],
    ['rejected-creator', 'Rejected, with the email', '', 'rejected'],
    [
      'unconfirmed-standard',
      'Submitted, link not confirmed',
      '',
      'unconfirmed',
    ],
  ] as const)
    partners.push({
      key,
      label,
      type,
      status,
      code: null,
      dashboardPath: null,
      steamId64: null,
      shortLinkPath: null,
    });
  // Keep the waiting partners' ids referenced, so a refactor that drops one
  // of them fails here rather than silently.
  for (const made of [approved, contractSent, applied, rejected, unconfirmed])
    if (made.partnerId === '') throw new Error('A sample partner has no id.');

  return {
    baseUrl: options.baseUrl,
    members,
    partners,
    friends: friendLinks,
    verifyReplays,
  };
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl === undefined || databaseUrl === '')
    throw new Error(
      'DATABASE_URL is required (the app role, as the app uses).',
    );
  assertLocalSeedTarget(databaseUrl, process.env);
  const tokenSecret = process.env.EMAIL_TOKEN_SECRET;
  if (tokenSecret === undefined || tokenSecret.length < 32)
    throw new Error(
      "EMAIL_TOKEN_SECRET is required: the local app's own value, so the links open.",
    );
  // The queued emails' links and the printed links use the app's base URL.
  process.env.EMAIL_BASE_URL ??= 'http://localhost:4321';
  const baseUrl = process.env.EMAIL_BASE_URL;
  const json = process.argv
    .slice(2)
    .find((argument) => argument.startsWith('--json='))
    ?.slice('--json='.length);

  const database = createPool(databaseUrl);
  try {
    const manifest = await seedPartnerProgramme(database, { baseUrl });
    if (json !== undefined)
      await writeFile(json, `${JSON.stringify(manifest, null, 2)}\n`, {
        flag: 'wx',
        mode: 0o600,
      });
    const lines = [
      'Partner programme sample data seeded. Local links (this machine only):',
      ...manifest.members.map(
        (entry) => `  member  ${entry.label}: ${entry.steamId64}`,
      ),
      ...manifest.friends.map(
        (entry) => `  friend  ${entry.label}: ${entry.steamId64}`,
      ),
      ...manifest.partners.map((entry) =>
        entry.dashboardPath === null
          ? `  partner ${entry.label} (${entry.status})`
          : `  partner ${entry.label}: ${baseUrl}${entry.dashboardPath}`,
      ),
    ];
    process.stdout.write(`${lines.join('\n')}\n`);
  } finally {
    await database.close();
  }
}

const invoked = process.argv[1];
if (
  invoked !== undefined &&
  import.meta.url === pathToFileURL(resolve(invoked)).href
) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
