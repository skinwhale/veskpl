import { emailCopy } from '../../copy/email.ts';
import { countdownParts } from '../../islands/countdown.ts';
import type { ReferralStatus } from '../referral/status.ts';
import {
  getCampaignSettings,
  type CampaignSettings,
} from '../settings/index.ts';

import {
  renderEmailDocument,
  senderAddress,
  type EmailDocument,
  type EmailLink,
} from './template-layout.ts';
import { emailTemplates } from './template-copy.ts';
import type { TemplateRenderer } from './service.ts';
import type { WeeklyNoteService } from './weekly-note.ts';

/**
 * E7-03: the weekly update's read-only data reader. It reads the member's own
 * figures and the `giveaway.open` flag at render time, and changes nothing.
 */
export interface WeeklyTemplateData {
  /** The member's own referral status, by the payload's status token. */
  referralStatus(statusTokenId: string): Promise<ReferralStatus>;
  /** `giveaway.open`, read at render time (plan E7-03 item 1). */
  giveawayOpen(): Promise<boolean>;
}

export type WeeklyLaunchSettings = CampaignSettings['launch'];

const launchDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const launchTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const launchMonth = new Intl.DateTimeFormat('en', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
});

/**
 * The one launch line (ADR-003): the countdown to `launch.at` while it is set,
 * the live line once it has passed, and otherwise `launch.month` alone. Never
 * both, so the update states no second date.
 */
export function weeklyLaunchLine(
  launch: WeeklyLaunchSettings,
  now: Date,
): string {
  const copy = emailCopy.weekly.launch;
  if (launch.at === null)
    return copy.inMonth(launchMonth.format(new Date(`${launch.month}-01`)));
  const at = new Date(launch.at);
  const remaining = countdownParts(at.getTime() - now.getTime());
  if (remaining === null) return copy.live;
  return copy.countdown(
    remaining.days,
    copy.when(launchDate.format(at), launchTime.format(at)),
  );
}

export function createWeeklyTemplate(input: {
  readonly baseUrl: string;
  readonly sendingDomain: string;
  /** The member's own figures and `giveaway.open`, read-only (E7-03). */
  readonly data: WeeklyTemplateData;
  readonly clock: () => Date;
  /** The launch settings; defaults to `launch` in the campaign settings. */
  readonly launch?: () => WeeklyLaunchSettings;
  /**
   * E11.8-03: the founder note for a message whose run recorded one. Without
   * it, no message carries a note.
   */
  readonly note?: Pick<WeeklyNoteService, 'forDispatch'>;
}): TemplateRenderer {
  const baseUrl = new URL(input.baseUrl).origin;
  const launch = input.launch ?? (() => getCampaignSettings().launch);

  async function noteSection(
    period: unknown,
    heading: string,
  ): Promise<EmailDocument['note'] | undefined> {
    // The payload carries the run's ISO week only when its run recorded a
    // note (E11.8-03); the payload check constrains its form.
    if (period === undefined) return undefined;
    if (typeof period !== 'string') throw new Error('weekly_reference_missing');
    const note = await input.note?.forDispatch(period);
    if (note === null || note === undefined) return undefined;
    const links: EmailLink[] = [];
    if (note.link !== null) {
      const url = new URL(note.link.path, baseUrl);
      if (url.origin !== baseUrl) throw new Error('weekly_note_off_origin');
      links.push({ label: note.link.label, url: url.toString() });
    }
    return {
      paragraphs: [heading, ...note.paragraphs],
      links,
    };
  }

  return {
    kind: 'broadcast',
    async render({ email, payload, unsubscribePageUrl }) {
      const copy = emailTemplates.weekly_campaign_update();
      // The job still pins each run to the served leaderboard snapshot and
      // queues its ID (E8-07); the message no longer reads it.
      // FOUNDER-INPUT P-020: the update lists no other member (no top 10)
      // until the founder decides OQ-19 (docs/open-questions.md §6).
      const snapshotId = payload.snapshot_id;
      const statusTokenId = payload.status_token_id;
      if (typeof snapshotId !== 'string' || typeof statusTokenId !== 'string')
        throw new Error('weekly_reference_missing');
      const [status, giveawayOpen, note] = await Promise.all([
        input.data.referralStatus(statusTokenId),
        input.data.giveawayOpen(),
        noteSection(payload.period, copy.noteHeading),
      ]);
      return renderEmailDocument({
        from: senderAddress(input.sendingDomain),
        to: email,
        unsubscribePageUrl,
        document: {
          subject: copy.subject,
          preheader: copy.preheader,
          paragraphs: [
            copy.firstLine,
            weeklyLaunchLine(launch(), input.clock()),
          ],
          // The member's own figures only. The entry line shows only while
          // `giveaway.open` is on (plan E7-03 item 1); the referral count is
          // last, directly before the note.
          facts: [
            ...(giveawayOpen
              ? [copy.giveawayEntries(status.giveawayEntries)]
              : []),
            copy.confirmedReferrals(status.confirmedReferrals),
          ],
          ...(note === undefined ? {} : { note }),
          // The status button is the plain, tokenless /me (E4-01 item 3);
          // `status_token_id` only identifies the member.
          links: [
            {
              label: emailCopy.status,
              url: new URL('/me', baseUrl).toString(),
            },
          ],
        },
      });
    },
  };
}
