import { referralLadderCopy } from '../../copy/referral-ladder.ts';

import type { PartnerWelcomePerk } from './status.ts';

export function presentPartnerWelcomePerk(
  perk: PartnerWelcomePerk | undefined,
  copy = referralLadderCopy.partnerWelcome,
) {
  if (perk === undefined) return null;
  return perk.code === null
    ? { lead: copy.retained(perk.discount), code: null, benefits: '' }
    : {
        lead: copy.named,
        code: perk.code,
        benefits: copy.namedBenefits(perk.discount),
      };
}
