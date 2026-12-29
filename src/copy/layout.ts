import { VERIFY_EXACT_URL } from './security.ts';

/**
 * The navigation links design spec §4.1 and §4.14 name, in the spec's order.
 * A `target` is a landing-page section id or a route. A link renders only
 * while its target is on `existingNavTargets` (E5-01, founder decision
 * 2026-12-25 item 4): no link points at a section that does not exist yet.
 */
export type NavTarget =
  'how-joining' | 'giveaway' | 'referrals' | '/partners' | 'comparison' | 'faq';

const footerCopyright = (year: number) => `© ${year} Velskins`;

/**
 * E5-17: the one line naming the company that runs Velskins, from the
 * `company.name` and `company.address` settings: the footer and every e-mail
 * footer use it. No line while the name is empty; the name alone while the
 * address is. The registration number is never part of it.
 */
export function companyLine(company: {
  readonly name: string | null;
  readonly address: string | null;
}): string | null {
  if (company.name === null) return null;
  return company.address === null
    ? company.name
    : `${company.name}, ${company.address}`;
}

export const layoutCopy = {
  skipToContent: 'Skip to content',
  siteName: 'Velskins', // BG §2.4
  // design spec §4.1
  siteDescriptor: 'CS2 P2P marketplace',
  headerNavLabel: 'Page sections',
  menuLabel: 'Menu',
  closeMenuLabel: 'Close menu',
  // design spec §4.1, in the spec's order
  navLinks: [
    { target: 'how-joining', label: 'How it works' },
    { target: 'giveaway', label: 'Giveaway' },
    { target: 'referrals', label: 'Referrals' },
    { target: '/partners', label: 'Partners' },
    { target: 'comparison', label: 'Fees' },
    { target: 'faq', label: 'FAQ' },
  ] satisfies readonly { target: NavTarget; label: string }[],
  /**
   * The targets that exist today. E5-04 adds `how-joining`, E5-06
   * `comparison`, E5-07 `giveaway` and E5-08 `referrals` when each creates
   * its section.
   */
  existingNavTargets: [
    'faq',
    '/partners',
    'comparison',
    'how-joining',
    'giveaway',
    'referrals',
  ] satisfies readonly NavTarget[],
  signInLabel: 'Sign in with Steam', // design spec §4.1
  // design spec §4.1: shown while no Steam persona is stored or
  // `steam.profile` is off (E4-03 decision 14)
  signedInLabel: 'Signed in',
  joinAnchor: '#join',
  joinLabel: 'Join the waitlist',
  verifyUrl: VERIFY_EXACT_URL, // copy rules §3, BG §2.5
  footerNavLabel: 'Site links',
  // design spec §4.14: the columns, in the mock-up's reading order. Fees
  // and FAQ follow the navigation targets; Contact shows only while
  // `contact.email` is set.
  footerColumns: [
    [
      { href: '/giveaway/rules', label: 'Giveaway rules' },
      { target: '/partners', label: 'Partner program' },
      { target: 'comparison', label: 'Fees' },
    ],
    [
      { target: 'faq', label: 'FAQ' },
      { contact: true, label: 'Contact' },
    ],
    [
      { href: '/terms', label: 'Terms' },
      { href: '/privacy', label: 'Privacy' },
    ],
  ] satisfies readonly (readonly (
    | { href: string; label: string }
    | { target: NavTarget; label: string }
    | { contact: true; label: string }
  )[])[],
  // E5-17: the company line under the copyright line (PL-OQ-14)
  companyLine,
  footerBoilerplate: 'Peer-to-peer CS2 skins marketplace.', // design spec §4.14
  // design spec §4.14; the fee comes from `fees.sellerFeeBps` (OQ-04)
  footerFacts: (sellerFee: string) =>
    `${sellerFee} to sell, payout times published, no gambling.`,
  // copy rules §3: every fee figure before OQ-04 is answered
  feeTargetNote:
    'Fee figures are targets until confirmed with our payment providers.',
  footerCopyright,
  // design spec §4.14
  footerLine: (year: number) =>
    `${footerCopyright(year)} · ${VERIFY_EXACT_URL}`,
  socialNavLabel: 'Velskins elsewhere',
  // design spec §4.14 (PL-OQ-18, OQ-47): each shows only while its setting
  // is set, and Trustpilot never shows a score.
  socialLabels: {
    x: 'Velskins on X',
    discord: 'Velskins on Discord',
    tiktok: 'Velskins on TikTok',
    instagram: 'Velskins on Instagram',
    youtube: 'Velskins on YouTube',
    reddit: 'Velskins on Reddit',
    trustpilot: 'Velskins on Trustpilot',
  },
} as const;
