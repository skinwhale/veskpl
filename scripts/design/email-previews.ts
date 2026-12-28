// Renders every email template from fixture payloads for review. Writes one
// HTML file per template and a contact-sheet manifest into a git-ignored
// directory; serve that directory and run contact-sheet.mjs over it to capture
// light and dark previews. Nothing is sent and no database is read.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { dsrRenderers } from '../../src/server/dsr/templates.ts';
import { partnerDigestRenderer } from '../../src/server/partner/digest-template.ts';
import {
  partnerApplicationRenderers,
  partnerInviteRenderer,
} from '../../src/server/partner/templates.ts';
import type {
  Message,
  TemplateRenderer,
} from '../../src/server/email/service.ts';
import { createTransactionalRenderers } from '../../src/server/email/transactional-templates.ts';
import { createLaunchAnnouncementTemplate } from '../../src/server/email/launch-announcement.ts';
import { createWeeklyTemplate } from '../../src/server/email/weekly-template.ts';
import { currentRulesFromFiles } from '../../src/server/giveaway/current-rules-file.ts';
import { getCampaignSettings } from '../../src/server/settings/index.ts';

// E7-01: the previews send from the configured domains.
const { email } = getCampaignSettings();
const transactionalDomain = email.transactionalDomain ?? 'example.test';
const broadcastDomain = email.broadcastDomain ?? 'example.test';

export const previewRulesVersion = (await currentRulesFromFiles()).rulesVersion;
const awardId = '11111111-1111-4111-8111-111111111111';

const payloads: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  verification_test: { token_id: 'verify-id' },
  verification_reminder: { token_id: 'verify-id' },
  welcome: { status_token_id: 'status-id' },
  giveaway_entry_receipt: {
    status_token_id: 'status-id',
    rules_version: previewRulesVersion,
  },
  giveaway_winner: { token_id: 'status-id', award_id: awardId },
  dsr_export: { token_id: 'dsr-id' },
  dsr_delete: { token_id: 'dsr-id' },
  partner_application_confirm: { token_id: 'partner-id' },
  partner_application_received: { status_token_id: 'status-id' },
  partner_approved: { status_token_id: 'status-id' },
  partner_rejected: { status_token_id: 'status-id' },
  partner_welcome: { status_token_id: 'status-id' },
  partner_first_signup: { status_token_id: 'status-id' },
  partner_invite: { status_token_id: 'status-id' },
  partner_digest: { period: '2026-10', status_token_id: 'status-id' },
  weekly_campaign_update: {
    snapshot_id: 'snapshot-id',
    status_token_id: 'status-id',
  },
  launch_announcement: { status_token_id: 'status-id' },
};

// E7-04 (item 6): the configured marketplace address, or a reserved test
// address while site.marketplaceUrl is empty (P-022), read when called.
export function previewMarketplaceUrl(): string {
  return (
    getCampaignSettings().site.marketplaceUrl ??
    'https://marketplace.example.test/'
  );
}

// D-198 item 1: the previews' site origin is the canonical host from the
// validated settings, read when called.
export function previewSiteOrigin(): string {
  return `https://${getCampaignSettings().site.canonicalHost}`;
}

/** Every registered template, keyed by its queue identifier. */
export function emailPreviewRenderers(
  baseUrl: string,
): ReadonlyMap<string, TemplateRenderer> {
  const origin = new URL(baseUrl).origin;
  return new Map([
    ...createTransactionalRenderers({
      baseUrl: origin,
      sendingDomain: transactionalDomain,
      data: {
        async referralStatus() {
          return {
            confirmedReferrals: 4,
            giveawayEntries: 6,
            ownRank: 4,
            referralLink: new URL('/?ref=ABCDEF234567', origin).toString(),
            subscriberStatus: 'verified',
          };
        },
        async receiptEntries() {
          return 6;
        },
        async winnerDetails() {
          return {
            deadline: new Date('2027-09-15T09:00:00.000Z'),
            rulesVersion: previewRulesVersion,
          };
        },
        async referralEnabled() {
          return true;
        },
        async giveawayOpen() {
          return false;
        },
        async socialEntries() {
          return false;
        },
      },
    }),
    ...dsrRenderers(origin, transactionalDomain),
    ...partnerApplicationRenderers(origin, transactionalDomain, {
      welcomeCode: async () => 'DASHBOARD2345',
    }),
    ['partner_invite', partnerInviteRenderer(origin, broadcastDomain)],
    // E7-04: the configured marketplace address, or a reserved test address
    // while site.marketplaceUrl is empty (P-022).
    [
      'launch_announcement',
      createLaunchAnnouncementTemplate({
        sendingDomain: broadcastDomain,
        marketplaceUrl: previewMarketplaceUrl,
      }),
    ],
    // E11.7-13's digest, registered on the broadcast domain (E11.7-15
    // audit finding E1: it was missing here, so no sheet or layout check
    // rendered it). The founder's note is the content file's once written.
    [
      'partner_digest',
      partnerDigestRenderer({
        baseUrl: origin,
        sendingDomain: broadcastDomain,
        note: () => 'A short note from the founder about the month.',
        async data() {
          return {
            confirmedInPeriod: 7,
            confirmedTotal: 24,
            rank: { kind: 'ranked', rank: 3, asOf: '2026-11-01T09:00:00.000Z' },
            waitlistVerifiedInPeriod: 412,
            waitlistVerifiedTotal: 1_830,
          };
        },
      }),
    ],
    [
      'weekly_campaign_update',
      createWeeklyTemplate({
        baseUrl: origin,
        sendingDomain: broadcastDomain,
        clock: () => new Date('2026-10-20T09:00:00.000Z'),
        // The member's own referral count, with `giveaway.open` off.
        data: {
          async referralStatus() {
            return {
              confirmedReferrals: 4,
              giveawayEntries: 6,
              ownRank: 4,
              referralLink: new URL('/?ref=ABCDEF234567', origin).toString(),
              subscriberStatus: 'verified',
            };
          },
          async giveawayOpen() {
            return false;
          },
        },
      }),
    ],
  ]);
}

export async function renderEmailPreviews(
  baseUrl: string,
): Promise<
  readonly { readonly template: string; readonly message: Message }[]
> {
  const unsubscribePageUrl = new URL('/unsubscribe', baseUrl);
  unsubscribePageUrl.searchParams.set('t', 'unsubscribe-signature');
  const rendered = [];
  for (const [template, renderer] of emailPreviewRenderers(baseUrl)) {
    const payload = payloads[template];
    if (payload === undefined)
      throw new Error(`No preview payload for ${template}.`);
    rendered.push({
      template,
      message: await renderer.render({
        email: 'reader@example.test',
        businessKey: 'partner-welcome:0eaee01c-c3ac-4f35-b25b-d593950bc3a8',
        subscriberId: 'eed3590d-cd74-480d-ad21-b4a8aa718cb2',
        payload,
        token: async (id) => `${id}-signature`,
        unsubscribePageUrl: unsubscribePageUrl.toString(),
      }),
    });
  }
  return rendered;
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  import.meta.url === pathToFileURL(resolve(entry)).href
) {
  const flag = process.argv.indexOf('--output');
  const output = resolve(
    flag < 0 ? '.design-contact-sheets/email-html' : process.argv[flag + 1],
  );
  await mkdir(output, { recursive: true });
  const previews = await renderEmailPreviews(previewSiteOrigin());
  for (const { template, message } of previews) {
    if (message.html === undefined)
      throw new Error(`${template} has no HTML part.`);
    await writeFile(join(output, `${template}.html`), message.html);
    await writeFile(join(output, `${template}.txt`), message.text);
  }
  await writeFile(
    join(output, 'manifest.json'),
    JSON.stringify(
      previews.map(({ template }) => ({
        route: `/${template}.html`,
        state: `email-${template}`,
      })),
      null,
      2,
    ),
  );
  process.stdout.write(
    `Rendered ${previews.length} email previews in ${output}\n`,
  );
}
