import type { PageLanguage } from '../languages/routes.ts';
import { pageCopy } from '../languages/copy.ts';
import { landingCopy as englishLandingCopy } from '../../copy/landing.ts';
import { layoutCopy as englishLayoutCopy } from '../../copy/layout.ts';
import { referralLadderCopy as englishReferralLadderCopy } from '../../copy/referral-ladder.ts';

import {
  accessWindowBands,
  accessWindowForReferrals,
  assertCouponLadder,
  computeCouponLadder,
  couponLadder,
  earlyAccessDate,
  waveOneReferralThreshold,
  type AccessWindow,
  type AccessWindowBand,
  type CouponLadder,
  type LadderCoupon,
} from './config.ts';
import type { RulesRevision } from '../giveaway/rules.ts';
import type { GiveawayBoxPolicy } from '../giveaway/age-policy.ts';
import type { PartnerWaveReason } from './status.ts';

/**
 * Everything the ladder copy states, as configuration (E11.7-04). Every
 * surface — the landing page, /verify, /me and the referral emails — reads its
 * figures through this, so changing the configuration changes the copy.
 */
export interface LadderPresentationConfiguration {
  readonly pageLanguage?: PageLanguage;
  readonly ladder: CouponLadder;
  readonly waveOneReferrals: number;
  readonly bands: readonly AccessWindowBand[];
}

export const ladderPresentationConfiguration: LadderPresentationConfiguration =
  Object.freeze({
    ladder: couponLadder,
    waveOneReferrals: waveOneReferralThreshold,
    bands: accessWindowBands,
  });

export function ladderPresentationFor(
  pageLanguage?: PageLanguage,
): LadderPresentationConfiguration {
  return pageLanguage === undefined || pageLanguage.language === 'en'
    ? ladderPresentationConfiguration
    : { ...ladderPresentationConfiguration, pageLanguage };
}

/** Illustrative progress, one confirmed referral short of wave 1. */
export function landingReferralProgress(
  configuration: LadderPresentationConfiguration = ladderPresentationConfiguration,
) {
  const { landingCopy } = pageCopy(configuration.pageLanguage, 'landing', {
    landingCopy: englishLandingCopy,
  });
  const target = configuration.waveOneReferrals;
  const count = target - 1;
  return {
    count,
    target,
    line: landingCopy.how.shareLine(target, waveOneMembers(configuration)),
    label: landingCopy.how.illustration.progress(count, target),
  };
}

/** The reassurance line above both signup forms. */
export function landingHeroNote(
  configuration: LadderPresentationConfiguration = ladderPresentationConfiguration,
): string {
  const { landingCopy } = pageCopy(configuration.pageLanguage, 'landing', {
    landingCopy: englishLandingCopy,
  });
  return landingCopy.hero.note;
}

/** The early-access line in the landing page's banner above the header. */
export function landingEarlyAccessLine(
  referralEnabled: boolean,
  configuration: LadderPresentationConfiguration = ladderPresentationConfiguration,
): string {
  const { landingCopy } = pageCopy(configuration.pageLanguage, 'landing', {
    landingCopy: englishLandingCopy,
  });
  const members = waveOneMembers(configuration);
  return referralEnabled
    ? landingCopy.hero.earlyAccess(members, configuration.waveOneReferrals)
    : landingCopy.hero.earlyAccessWithoutReferrals(members);
}

/** The closing signup's launch line, from the configured public-launch date. */
export function landingLaunchLine(
  configuration: LadderPresentationConfiguration = ladderPresentationConfiguration,
): string {
  const { landingCopy } = pageCopy(configuration.pageLanguage, 'landing', {
    landingCopy: englishLandingCopy,
  });
  return landingCopy.final.launch(launchDates(configuration).publicLaunch);
}

function waveOneMemberLimit(
  configuration: LadderPresentationConfiguration,
): number | null {
  return (
    configuration.bands.find(({ window }) => window === 'wave-1')
      ?.maximumVerificationOrder ?? null
  );
}

/** Wave 1's member limit as the landing page writes it: "1,000". */
function waveOneMembers(
  configuration: LadderPresentationConfiguration,
): string {
  const limit = waveOneMemberLimit(configuration);
  if (limit === null) {
    throw new RangeError('Wave 1 requires a verification-order limit.');
  }
  return limit.toLocaleString(
    configuration.pageLanguage?.language === 'en'
      ? 'en-US'
      : (configuration.pageLanguage?.language ?? 'en-US'),
  );
}

/** Every count at which the ladder changes, ascending. */
function ladderMarks(ladder: CouponLadder): readonly number[] {
  assertCouponLadder(ladder);
  const levels = Math.ceil(ladder.maximumPercent / ladder.stepPercent);
  const marks = ladder.unlocks.flatMap((unlock) =>
    Array.from(
      { length: levels },
      (_, level) => unlock + level * ladder.stepReferrals,
    ),
  );
  return [...new Set(marks)].sort((left, right) => left - right);
}

export interface LadderNextStep {
  /** The count the meter starts from: the last step reached, or 0. */
  readonly from: number;
  /** The count of the next step. */
  readonly target: number;
  readonly remaining: number;
  readonly coupon: LadderCoupon;
  /** True when the next step unlocks a coupon rather than raising one. */
  readonly unlocksCoupon: boolean;
}

export interface LadderProgress {
  readonly confirmedReferrals: number;
  readonly coupons: readonly LadderCoupon[];
  readonly next: LadderNextStep | null;
  /** The founder's form: "Coupon 1: 30% · Coupon 2: 10% · 2 more confirmed referrals to 15%." */
  readonly line: string;
  readonly held: string;
}

export function ladderProgress(
  confirmedReferrals: number,
  configuration: LadderPresentationConfiguration = ladderPresentationConfiguration,
): LadderProgress {
  const { referralLadderCopy } = pageCopy(
    configuration.pageLanguage,
    'referral-ladder',
    { referralLadderCopy: englishReferralLadderCopy },
  );
  const { ladder } = configuration;
  const coupons = computeCouponLadder(confirmedReferrals, ladder);
  const marks = ladderMarks(ladder);
  const target = marks.find((mark) => mark > confirmedReferrals);
  let next: LadderNextStep | null = null;
  if (target !== undefined) {
    const reached = computeCouponLadder(target, ladder);
    const coupon = reached.find(
      (candidate) =>
        coupons.find(({ number }) => number === candidate.number)?.percent !==
        candidate.percent,
    );
    if (coupon === undefined) {
      throw new Error('A ladder step must change one coupon.');
    }
    next = {
      from: marks.filter((mark) => mark <= confirmedReferrals).at(-1) ?? 0,
      target,
      remaining: target - confirmedReferrals,
      coupon,
      unlocksCoupon: !coupons.some(({ number }) => number === coupon.number),
    };
  }
  const parts = [
    ...coupons.map(({ number, percent }) =>
      referralLadderCopy.coupon(number, percent),
    ),
    next === null
      ? referralLadderCopy.complete
      : next.unlocksCoupon
        ? referralLadderCopy.nextCoupon(
            next.remaining,
            next.coupon.number,
            next.coupon.percent,
          )
        : referralLadderCopy.nextPercent(next.remaining, next.coupon.percent),
  ];
  return {
    confirmedReferrals,
    coupons,
    next,
    line: `${parts.join(referralLadderCopy.separator)}.`,
    held: referralLadderCopy.held(ladder.expiryYears),
  };
}

export type WaveOneReason =
  'first_members' | 'referrals' | PartnerWaveReason | null;

export interface EarlyAccess {
  readonly inWaveOne: boolean;
  readonly reason: WaveOneReason;
  /** Confirmed referrals still needed; 0 in wave 1. */
  readonly remaining: number;
  readonly timing: string;
  readonly line: string;
}

/**
 * Whether the member gets early access, and why or what earns it (founder,
 * 2026-11-17). It applies the recompute's own rule to the member's state.
 */
export function earlyAccess(
  state: {
    readonly accessWindow: AccessWindow | null;
    readonly partnerWaveReason?: PartnerWaveReason | undefined;
    readonly verificationOrderWindow: AccessWindow | null;
    readonly confirmedReferrals: number;
  },
  configuration: LadderPresentationConfiguration = ladderPresentationConfiguration,
): EarlyAccess {
  const { referralLadderCopy } = pageCopy(
    configuration.pageLanguage,
    'referral-ladder',
    { referralLadderCopy: englishReferralLadderCopy },
  );
  const threshold = configuration.waveOneReferrals;
  const inWaveOne =
    state.partnerWaveReason !== undefined ||
    (state.verificationOrderWindow === null
      ? state.accessWindow === 'wave-1' || state.confirmedReferrals >= threshold
      : accessWindowForReferrals(
          state.verificationOrderWindow,
          state.confirmedReferrals,
          threshold,
        ) === 'wave-1');
  if (!inWaveOne) {
    const remaining = threshold - state.confirmedReferrals;
    return {
      inWaveOne,
      reason: null,
      remaining,
      timing: referralLadderCopy.earlyAccessOpens,
      line: referralLadderCopy.waveOne.notYet(remaining),
    };
  }
  const reason: WaveOneReason =
    state.verificationOrderWindow === 'wave-1'
      ? 'first_members'
      : state.confirmedReferrals >= threshold
        ? 'referrals'
        : (state.partnerWaveReason ?? null);
  const firstMembers = waveOneMemberLimit(configuration);
  return {
    inWaveOne,
    reason,
    remaining: 0,
    timing: referralLadderCopy.earlyAccessOpens,
    line:
      reason === 'first_members' && firstMembers !== null
        ? referralLadderCopy.waveOne.firstMembers(waveOneMembers(configuration))
        : reason === 'referrals'
          ? referralLadderCopy.waveOne.referrals(threshold)
          : reason === 'active_partner'
            ? referralLadderCopy.waveOne.activePartner
            : reason === 'partner_referral'
              ? referralLadderCopy.waveOne.partnerReferral
              : referralLadderCopy.waveOne.other,
  };
}

export interface LandingLadder {
  readonly threshold: number;
  readonly percent: number;
  /** Set when the first coupon's unlock also puts a member in wave 1. */
  readonly qualifiesForWaveOne: boolean;
  readonly sentence: string;
  readonly steps: string;
  readonly moreCoupons: string | null;
  /**
   * When early access opens or, when wave 1's threshold differs from the
   * first unlock, what earns it.
   */
  readonly waveOne: string;
  readonly held: string;
}

/** The landing page's referral card, from configuration alone. */
export function landingLadder(
  configuration: LadderPresentationConfiguration = ladderPresentationConfiguration,
): LandingLadder {
  const { referralLadderCopy } = pageCopy(
    configuration.pageLanguage,
    'referral-ladder',
    { referralLadderCopy: englishReferralLadderCopy },
  );
  const { ladder } = configuration;
  assertCouponLadder(ladder);
  const [threshold, ...later] = ladder.unlocks as [number, ...number[]];
  const together = configuration.waveOneReferrals === threshold;
  return {
    threshold,
    percent: ladder.stepPercent,
    qualifiesForWaveOne: together,
    sentence: referralLadderCopy.landing.sentence(
      threshold,
      ladder.stepPercent,
      together,
    ),
    steps: referralLadderCopy.landing.steps(
      ladder.stepPercent,
      ladder.stepReferrals,
      ladder.maximumPercent,
    ),
    moreCoupons:
      later.length === 0
        ? null
        : referralLadderCopy.landing.moreCoupons(
            later.map((_, index) => index + 2),
            later,
          ),
    waveOne: together
      ? referralLadderCopy.earlyAccessOpens
      : `${referralLadderCopy.landing.waveOne(configuration.waveOneReferrals)} ${referralLadderCopy.earlyAccessOpens}`,
    held: referralLadderCopy.landing.held(ladder.expiryYears),
  };
}

/** The landing rewards, and the member page's coupon chart. */
export function landingRewardLadder(
  configuration: LadderPresentationConfiguration = ladderPresentationConfiguration,
) {
  const { landingCopy } = pageCopy(configuration.pageLanguage, 'landing', {
    landingCopy: englishLandingCopy,
  });
  const { referralLadderCopy } = pageCopy(
    configuration.pageLanguage,
    'referral-ladder',
    { referralLadderCopy: englishReferralLadderCopy },
  );
  const { ladder, waveOneReferrals } = configuration;
  const labels = landingCopy.rewards;
  const presentation = landingLadder(configuration);
  return {
    access: {
      members: labels.firstMembers(waveOneMembers(configuration)),
      referrals: labels.referralAccess(waveOneReferrals),
    },
    coupon: {
      heading: labels.couponHeading(ladder.maximumPercent),
      line: labels.couponLine,
      equation: labels.couponEquation.coupon(ladder.maximumPercent),
      condition: referralLadderCopy.landing.condition,
      firstName: referralLadderCopy.couponName(1),
      firstSteps: Array.from(
        { length: Math.ceil(ladder.maximumPercent / ladder.stepPercent) },
        (_, index) => {
          const count = presentation.threshold + index * ladder.stepReferrals;
          const percent = Math.min(
            (index + 1) * ladder.stepPercent,
            ladder.maximumPercent,
          );
          return {
            count,
            percent: referralLadderCopy.percent(percent),
            fraction: percent / ladder.maximumPercent,
          };
        },
      ),
      laterCoupons: ladder.unlocks.slice(1).map((count, index) => ({
        name: referralLadderCopy.couponName(index + 2),
        count: labels.couponAt(count),
      })),
    },
  };
}

/**
 * The launch dates as the copy names them: "12 September 2027" and
 * "12 December 2027" (founder, 2026-12-12, replacing D-090 Q1 A's conditional
 * early access).
 */
export interface LaunchDates {
  /** The configured early-access date. */
  readonly earlyAccess: string;
  /** The configured public-launch date. */
  readonly publicLaunch: string;
}

const dayLabel = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

function utcDay(date: string, name: string): Date {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(date);
  const day =
    parts === null
      ? null
      : new Date(
          Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])),
        );
  if (
    parts === null ||
    day === null ||
    day.getUTCDate() !== Number(parts[3]) ||
    day.getUTCMonth() !== Number(parts[2]) - 1
  ) {
    throw new RangeError(`The ${name} date must be a valid YYYY-MM-DD.`);
  }
  return day;
}

/**
 * The configured early-access and public-launch dates (founder, 2026-12-12:
 * 12 September and 12 December 2027), in the page's language.
 */
export function launchDates(
  configuration: LadderPresentationConfiguration = ladderPresentationConfiguration,
  earlyAccess: string = earlyAccessDate,
): LaunchDates {
  const launchDate = utcDay(
    configuration.ladder.publicLaunchDate,
    'public-launch',
  );
  const earlyAccessDay = utcDay(earlyAccess, 'early-access');
  if (earlyAccessDay >= launchDate) {
    throw new RangeError('Early access must open before the public launch.');
  }
  const language = configuration.pageLanguage?.language;
  const label =
    language === undefined || language === 'en'
      ? dayLabel
      : new Intl.DateTimeFormat(language, {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        });
  return {
    earlyAccess: label.format(earlyAccessDay),
    publicLaunch: label.format(launchDate),
  };
}

/** One landing-page FAQ item, as the page renders it. */
export interface LandingFaqItem {
  readonly question: string;
  readonly answer: string;
}

/**
 * The flag states and the rules revision the landing FAQ follows (E11.9-11,
 * founder decision 1 of 2026-12-01). They are required: no default shows a
 * gated question.
 */
export interface LandingFaqState {
  /** `referral.enabled`: question 5 and question 4's referral way in. */
  readonly referralEnabled: boolean;
  /** `giveaway.open`: question 6. */
  readonly giveawayOpen: boolean;
  /** The revision `currentRules()` returns, or null while the flag is off. */
  readonly rules: Pick<
    RulesRevision,
    'prizeCount' | 'prizeApproxRetailValueEur'
  > | null;
  /** The policy the Rewards row uses, or null while the giveaway is off. */
  readonly boxPolicy: GiveawayBoxPolicy | null;
}

/**
 * The landing questions (E11.9-11), in the Build's order: ten with every flag
 * on. Each figure comes from its source: the launch date, wave 1 and the
 * coupon ladder from the configuration, the prizes from the current rules
 * revision, the delivery time from the guarantee's first promise.
 */
export function landingFaq(
  state: LandingFaqState,
  configuration: LadderPresentationConfiguration = ladderPresentationConfiguration,
): readonly LandingFaqItem[] {
  const { landingCopy } = pageCopy(configuration.pageLanguage, 'landing', {
    landingCopy: englishLandingCopy,
  });
  const { layoutCopy } = pageCopy(configuration.pageLanguage, 'layout', {
    layoutCopy: englishLayoutCopy,
  });
  const { questions, answers } = landingCopy.faq;
  if (state.giveawayOpen && state.rules === null) {
    throw new RangeError('The open giveaway requires its rules revision.');
  }
  if (state.giveawayOpen && state.boxPolicy === null) {
    throw new RangeError('The open giveaway requires its giveaway box policy.');
  }
  const members = waveOneMemberLimit(configuration);
  if (members === null) {
    throw new RangeError('Wave 1 requires a verification-order limit.');
  }
  const ladder = landingLadder(configuration);
  const [delivery] = landingCopy.trust.promises;
  const item = (question: string, answer: string): LandingFaqItem => ({
    question,
    answer,
  });
  return [
    item(questions.price, answers.price),
    item(questions.company, answers.company(layoutCopy.legalLine)),
    item(questions.launch, answers.launch(launchDates(configuration))),
    item(
      questions.earlyAccess,
      state.referralEnabled
        ? `${answers.earlyAccess(members)} ${answers.earlyAccessReferrals(configuration.waveOneReferrals)}`
        : answers.earlyAccess(members),
    ),
    ...(state.referralEnabled
      ? [
          item(
            questions.coupons,
            [
              answers.couponsFirst(ladder.threshold, ladder.percent),
              ladder.steps,
              ladder.moreCoupons,
              ladder.held,
            ]
              .filter((sentence) => sentence !== null)
              .join(' '),
          ),
        ]
      : []),
    ...(state.giveawayOpen && state.rules !== null && state.boxPolicy !== null
      ? [
          item(
            questions.giveaway,
            answers.giveaway(
              state.boxPolicy.boxRequiredForEveryone
                ? landingCopy.rewards.optInEntry
                : `${landingCopy.rewards.legacyOwnEntry} ${landingCopy.rewards.legacyOwnEntryCondition}`,
              state.rules.prizeCount,
              state.rules.prizeApproxRetailValueEur,
            ),
          ),
        ]
      : []),
    item(questions.cost, answers.cost),
    item(questions.email, answers.email),
    item(questions.delivery, answers.delivery(delivery.line)),
    item(questions.leave, answers.leave),
  ];
}
