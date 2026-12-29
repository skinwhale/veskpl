import { landingCopy } from '../../copy/landing.ts';
import { campaignFlagRegistry } from '../flags/registry.ts';
import { getCampaignSettings } from '../settings/index.ts';

function launchMonth(): string {
  const { month } = getCampaignSettings().launch;
  return new Intl.DateTimeFormat('en', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${month}-01`));
}

/** The closing panel's heading, with the month from `launch.month`. */
export function landingCloseHeading(): string {
  return landingCopy.close.heading(launchMonth());
}

export interface LandingFaqItem {
  readonly question: string;
  readonly answer: string;
}

/** A rate in basis points as a percentage, for example 180 as "1.8%". */
function percent(bps: number): string {
  return `${new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(bps / 100)}%`;
}

/**
 * The seven FAQ items of design spec §4.12, in its order (E5-12 founder
 * decision 2). While `giveaway.visible` is off, the question that names
 * giveaways is left out; no other flag changes the list. The fees come from the `fees.*` settings
 * and the launch month from `launch.month`.
 */
export function landingFaq(
  giveawayVisible: boolean = campaignFlagRegistry['giveaway.visible'],
): readonly LandingFaqItem[] {
  const { questions, answers } = landingCopy.faq;
  const { fees } = getCampaignSettings();
  return [
    { question: questions.verification, answer: answers.verification },
    { question: questions.protection, answer: answers.protection },
    {
      question: questions.fees,
      answer: answers.fees(
        percent(fees.sellerFeeBps),
        percent(fees.buyerFeeBps),
        percent(fees.withdrawalFeeBps),
      ),
    },
    { question: questions.earlyPayout, answer: answers.earlyPayout },
    { question: questions.nonGambling, answer: answers.nonGambling },
    ...(giveawayVisible
      ? [{ question: questions.campaigns, answer: answers.campaigns }]
      : []),
    { question: questions.launch, answer: answers.launch(launchMonth()) },
  ];
}

/** The FAQ's schema.org FAQPage structured data, from the same items. */
export function landingFaqPageData(items: readonly LandingFaqItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  };
}
