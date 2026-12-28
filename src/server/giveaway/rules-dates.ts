import { documentPagesCopy } from '../../copy/document-pages.ts';
import { getCampaignSettings, getFreezeAt } from '../settings/index.ts';

const date = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const time = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * The rules pages' line with the closing date and the draw date (E4-09 item
 * 17): read from the freeze (`getFreezeAt()`) and `campaign.giveaway1.drawAt`,
 * outside the hashed article, each part only once its setting is set; `null`
 * while neither is.
 */
export function rulesDatesLine(
  close: Date | null = getFreezeAt(),
  drawAt: string | null = getCampaignSettings().campaign.giveaway1.drawAt,
  copy = documentPagesCopy.rules,
): string | null {
  const parts: string[] = [];
  if (close !== null)
    parts.push(copy.closes(date.format(close), time.format(close)));
  if (drawAt !== null) {
    const at = new Date(drawAt);
    parts.push(copy.draw(date.format(at), time.format(at)));
  }
  return parts.length === 0 ? null : parts.join(' ');
}
