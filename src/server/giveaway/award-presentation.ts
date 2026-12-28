import { giveawayAwardCopy as englishCopy } from '../../copy/giveaway-award.ts';
import type { OwnAward } from './award.ts';

export type AwardCardState =
  | 'unavailable'
  | 'replaced'
  | 'notified'
  | 'confirmed'
  | 'delivered';

/**
 * Which card the read-only status page renders for the bearer's own award
 * (E4-09 item 20, P-050). Presentation only; the page has no form.
 */
export function awardCardState(award: OwnAward | null): AwardCardState {
  return award === null ? 'unavailable' : award.state;
}

/** The status line of each card state. */
export function awardMessage(
  state: AwardCardState,
  copy = englishCopy,
): string {
  return copy[state];
}

/**
 * The final-design tile for each card state (E11.5-11t, Task.dc.html): the
 * gift on the accent tile while the prize is the bearer's, the check on a
 * success tile once confirmed or sent, and a neutral tile when the prize has
 * passed on or the link is not available.
 */
export function awardTile(state: AwardCardState): {
  readonly icon: 'gift' | 'check-circle' | 'link';
  readonly tone: 'accent' | 'neutral' | 'success';
} {
  switch (state) {
    case 'notified':
      return { icon: 'gift', tone: 'accent' };
    case 'confirmed':
    case 'delivered':
      return { icon: 'check-circle', tone: 'success' };
    case 'unavailable':
      return { icon: 'link', tone: 'neutral' };
    case 'replaced':
      return { icon: 'gift', tone: 'neutral' };
  }
}

/** The notice kind of each card state. */
export function awardNoticeTone(
  state: AwardCardState,
): 'info' | 'success' {
  return state === 'confirmed' || state === 'delivered' ? 'success' : 'info';
}
