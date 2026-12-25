import { createCampaignFlagRepository } from '../db/campaign-flags.ts';
import { createEmailTemplateRepository } from '../db/email-template.ts';
import type { DatabasePool } from '../db/pool.ts';
import { isFlagKey } from '../flags/registry.ts';
import { createFlagServiceWithDependencies } from '../flags/service.ts';
import { createReferralService } from '../referral/service.ts';

import type { TransactionalTemplateData } from './transactional-templates.ts';

const socialEntriesFlag: string = 'giveaway.social_entries';

export function createTransactionalTemplateData(
  database: DatabasePool,
): TransactionalTemplateData {
  const repository = createEmailTemplateRepository(database);
  // A read-only flag reader: the templates read flags at render time and
  // never change them.
  const flags = createFlagServiceWithDependencies(
    createCampaignFlagRepository(database),
    async () => {
      throw new Error('Transactional template flag reader is read-only.');
    },
  );
  async function subject(statusTokenId: string): Promise<string> {
    const subscriberId = await repository.statusTokenSubject(statusTokenId);
    if (subscriberId === null)
      throw new Error('email_template_status_token_missing');
    return subscriberId;
  }
  return {
    async referralStatus(statusTokenId) {
      return createReferralService(database).status(
        await subject(statusTokenId),
      );
    },
    async receiptEntries(statusTokenId, rulesVersion) {
      return repository.receiptEntries(
        await subject(statusTokenId),
        rulesVersion,
      );
    },
    async winnerDetails(awardId, statusTokenId) {
      const details = await repository.winnerDetails(
        awardId,
        await subject(statusTokenId),
      );
      if (details === null) throw new Error('email_template_winner_missing');
      return details;
    },
    async referralEnabled() {
      return flags.isEnabled('referral.enabled');
    },
    async giveawayOpen() {
      return flags.isEnabled('giveaway.open');
    },
    async socialEntries() {
      // E7-02 item 9: E4-08 registers `giveaway.social_entries`; until then
      // the X and Discord rows are off, the flag's registered default.
      return isFlagKey(socialEntriesFlag)
        ? flags.isEnabled(socialEntriesFlag)
        : false;
    },
  };
}
