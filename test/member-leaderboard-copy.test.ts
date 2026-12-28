import assert from 'node:assert/strict';
import test from 'node:test';

import {
  leaderboardCopy,
  leaderboardPanelCopy,
} from '../src/copy/leaderboard.ts';
import { marketingOptInCopy } from '../src/copy/marketing.ts';
import { memberStatusCopy } from '../src/copy/member-status.ts';
import { presentReferralStatus } from '../src/server/referral/status-presentation.ts';
import { computeReferralStatus } from '../src/server/referral/status.ts';

const words = (text: string) => text.trim().split(/\s+/u).length;

// Never built, as wording: a retention plea, a confirmation maze,
// manufactured urgency or scarcity, or a position claim. The voice states
// facts (docs/brand/copy-rules.md#2-voice), and manufactured scarcity is
// permanently out of scope (AGENTS.md §5).
const neverBuild = [
  /are you sure/iu,
  /miss out/iu,
  /sad to see/iu,
  /before you go/iu,
  /don['’]t go/iu,
  /we['’]ll miss/iu,
  /you['’]ll lose/iu,
  /reconsider/iu,
  /last chance/iu,
  /hurry/iu,
  /countdown/iu,
  /only \d+ (?:left|spots?|places?)/iu,
  /spots? (?:left|remaining)/iu,
  /expires? (?:in|soon)/iu,
  /you['’]re #/iu,
];

function neverBuildMatches(strings: readonly string[]): string[] {
  return strings.filter((text) =>
    neverBuild.some((pattern) => pattern.test(text)),
  );
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  // A wording function is scanned with a sample argument for each parameter.
  if (typeof value === 'function') {
    const wording = value as (...parameters: string[]) => unknown;
    return strings(
      wording(...Array.from({ length: wording.length }, () => '3')),
    );
  }
  if (Array.isArray(value)) return value.flatMap(strings);
  if (typeof value === 'object' && value !== null)
    return Object.values(value).flatMap(strings);
  return [];
}

test('E11.5-08 the shared presentation keys every field without changing a value', () => {
  const view = presentReferralStatus(
    computeReferralStatus(25, 'KEYS23456789', {
      giveawayEntries: 5,
      ownRank: 7,
    }),
  );
  assert.deepEqual(
    view.fields.map(({ key, value }) => [key, value]),
    [
      [
        'subscriberStatus',
        memberStatusCopy.authenticated.statusValues.verified,
      ],
      ['confirmedReferrals', '25'],
      ['ownRank', '7'],
      ['giveawayEntries', '5'],
    ],
  );
});

test('E11.5-08 leave and marketing copy carries no never-build pattern', () => {
  const surfaces = [
    ...strings(memberStatusCopy.leave),
    ...strings(memberStatusCopy.left),
    ...strings(memberStatusCopy.marketing),
    marketingOptInCopy.wording,
  ];
  assert.ok(surfaces.length > 10);
  assert.deepEqual(neverBuildMatches(surfaces), []);
  // The whole member and leaderboard copy is held to the same rule.
  assert.deepEqual(
    neverBuildMatches([
      ...strings(memberStatusCopy),
      ...strings(leaderboardCopy),
      ...strings(leaderboardPanelCopy),
    ]),
    [],
  );
  // Leaving is one plain action: one submit label, no confirmation step.
  assert.equal(
    Object.keys(memberStatusCopy.leave).filter((key) => /confirm/iu.test(key))
      .length,
    0,
  );
});

test('E11.5-08 the never-build scan catches a planted retention plea and urgency', () => {
  assert.deepEqual(
    neverBuildMatches([
      'Are you sure? You will miss out on launch access.',
      'Only 3 spots left — hurry!',
      'Leave the waitlist',
    ]),
    [
      'Are you sure? You will miss out on launch access.',
      'Only 3 spots left — hurry!',
    ],
  );
});

test('E11.5-08 member and leaderboard copy stays within the E11.5 copy budget', () => {
  const headings = [
    memberStatusCopy.authenticated.heading,
    memberStatusCopy.referral.heading,
    memberStatusCopy.preferences.heading,
    memberStatusCopy.marketing.heading,
    memberStatusCopy.dataRights.heading,
    memberStatusCopy.leave.heading,
    memberStatusCopy.left.heading,
    memberStatusCopy.disabled.heading,
    memberStatusCopy.recovery.heading,
    leaderboardCopy.heading,
    leaderboardPanelCopy.counts.heading,
    leaderboardPanelCopy.cta.heading,
  ];
  const cardText = [
    memberStatusCopy.referral.copy,
    memberStatusCopy.referral.share,
    memberStatusCopy.referral.copied,
    memberStatusCopy.referral.copyFailed,
    memberStatusCopy.marketing.turnOn,
    memberStatusCopy.marketing.turnOff,
    memberStatusCopy.leave.submit,
    memberStatusCopy.recovery.submit,
    leaderboardPanelCopy.cta.join,
    // E5-09 named rewrite (founder-authorised 2026-12-28): the column
    // headers replace the rank and count wording (design spec §4.9).
    leaderboardCopy.columns.rank,
    leaderboardCopy.columns.name,
    leaderboardCopy.columns.referrals,
  ];
  const supportingLines = [
    memberStatusCopy.authenticated.body,
    memberStatusCopy.marketing.wording,
    memberStatusCopy.leave.body,
    memberStatusCopy.left.body,
    memberStatusCopy.disabled.body,
    memberStatusCopy.recovery.body,
    memberStatusCopy.recovery.sent,
    leaderboardCopy.introduction,
    ...leaderboardPanelCopy.counts.lines,
    leaderboardPanelCopy.cta.member,
    leaderboardCopy.empty,
    leaderboardCopy.unavailable,
  ];
  for (const heading of headings) assert.ok(words(heading) <= 7, heading);
  for (const text of cardText) assert.ok(words(text) <= 15, text);
  for (const line of supportingLines) assert.ok(words(line) <= 20, line);
  assert.equal(leaderboardPanelCopy.counts.lines.length, 2);
});

test('E11.5-08 leaderboard figures compose back to the copy-layer wording', () => {
  // E5-09 named rewrite (founder-authorised 2026-12-28): the figures stand
  // alone under the design spec §4.9 column headers, and the snapshot time
  // composes back into the "Updated {time}" line.
  assert.deepEqual(leaderboardCopy.columns, {
    rank: 'Rank',
    name: 'Name',
    referrals: 'Completed referrals',
  });
  for (const time of [
    'Oct 28, 2026, 06:40 AM UTC',
    'Jan 1, 2027, 12:00 AM UTC',
  ]) {
    assert.equal(`Updated ${time}`, leaderboardCopy.updated(time));
  }
});
