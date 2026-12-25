import { getCampaignSettings } from '../../src/server/settings/index.ts';

// E7-01: fixtures take the sending domains from the settings, never a literal.
const { email } = getCampaignSettings();

function required(value: string | null, key: string): string {
  if (value === null)
    throw new Error(`${key} is empty in config/campaign.json`);
  return value;
}

/** `email.transactionalDomain`, the Resend sending domain. */
export const transactionalDomain = required(
  email.transactionalDomain,
  'email.transactionalDomain',
);

/** `email.broadcastDomain`, the Brevo sending domain. */
export const broadcastDomain = required(
  email.broadcastDomain,
  'email.broadcastDomain',
);

/** `email.fromName`, the sender name on every From line. */
export const senderName = email.fromName;
