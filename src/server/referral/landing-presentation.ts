import { landingCopy as englishLandingCopy } from '../../copy/landing.ts';
import type { GiveawayBoxPolicy } from '../giveaway/age-policy.ts';
import type { RulesRevision } from '../giveaway/rules.ts';
import { pageCopy } from '../languages/copy.ts';
import { formatLanguageDate } from '../languages/locale.ts';
import type { PageLanguage } from '../languages/routes.ts';
import { getCampaignSettings } from '../settings/index.ts';

function launchMonth(pageLanguage?: PageLanguage): string {
  const { month } = getCampaignSettings().launch;
  return formatLanguageDate(pageLanguage?.language ?? 'en', `${month}-01`, {
    month: 'long',
    year: 'numeric',
  });
}

/** The reassurance line above both signup forms. */
export function landingHeroNote(pageLanguage?: PageLanguage): string {
  const { landingCopy } = pageCopy(pageLanguage, 'landing', {
    landingCopy: englishLandingCopy,
  });
  return landingCopy.hero.note;
}

/** The closing signup's launch line, from the configured public-launch date. */
export function landingLaunchLine(pageLanguage?: PageLanguage): string {
  const { landingCopy } = pageCopy(pageLanguage, 'landing', {
    landingCopy: englishLandingCopy,
  });
  return landingCopy.final.launch(launchMonth(pageLanguage));
}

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
  /** `giveaway.open`: controls the giveaway question. */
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
 * The launch month comes from campaign settings and the prizes from the current rules revision.
 */
export function landingFaq(
  state: LandingFaqState,
  pageLanguage?: PageLanguage,
): readonly LandingFaqItem[] {
  const { landingCopy } = pageCopy(pageLanguage, 'landing', {
    landingCopy: englishLandingCopy,
  });
  const { questions, answers } = landingCopy.faq;
  if (state.giveawayOpen && state.rules === null) {
    throw new RangeError('The open giveaway requires its rules revision.');
  }
  if (state.giveawayOpen && state.boxPolicy === null) {
    throw new RangeError('The open giveaway requires its giveaway box policy.');
  }
  const item = (question: string, answer: string): LandingFaqItem => ({
    question,
    answer,
  });
  return [
    item(questions.launch, answers.launch(launchMonth(pageLanguage))),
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
    item(questions.leave, answers.leave),
  ];
}
