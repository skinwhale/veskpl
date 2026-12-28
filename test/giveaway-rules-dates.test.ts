// E4-09 item 11: Giveaway 1 entries close at the freeze, 24 hours before
// `launch.at`; the rules text says so, and the code's dates follow it.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { documentPagesCopy } from '../src/copy/document-pages.ts';
import type { DatabasePool } from '../src/server/db/pool.ts';
import { entryPeriodEnd } from '../src/server/giveaway/accrue.ts';
import { currentRulesFromFiles } from '../src/server/giveaway/current-rules-file.ts';
import {
  createDrawService,
  DrawRefusedError,
} from '../src/server/giveaway/draw.ts';
import { rulesDatesLine } from '../src/server/giveaway/rules-dates.ts';
import {
  getCampaignSettings,
  getFreezeAt,
} from '../src/server/settings/index.ts';

// A sample `launch.at`; the shipped setting stays empty until the founder
// sets it.
const sampleLaunchAt = '2027-07-15T12:00:00.000Z';
const sampleFreeze = new Date('2027-07-14T12:00:00.000Z');
const sampleSettings = {
  launch: { ...getCampaignSettings().launch, at: sampleLaunchAt },
};

/** The current version's article, read from its own content file. */
async function currentRevisionBody(): Promise<{
  rulesVersion: string;
  body: string;
}> {
  const { rulesVersion } = await currentRulesFromFiles();
  const source = await readFile(
    new URL(
      `../src/content/giveaway-rules/${rulesVersion}.md`,
      import.meta.url,
    ),
    'utf8',
  );
  const end = source.indexOf('\n---\n', 4);
  assert.notEqual(end, -1, 'the content file has frontmatter');
  return { rulesVersion, body: source.slice(end + 5) };
}

test('the code dates equal the dates the current rules revision states', async () => {
  const { rulesVersion, body } = await currentRevisionBody();
  assert.match(rulesVersion, /^VS-GW1-\d{8}-r[1-9]\d*$/u);
  // The article states the close as the freeze; its date is shown outside
  // the hashed article once `launch.at` is set (item 17).
  assert.match(body, /Entries close 24 hours before launch\./u);

  // The freeze is the instant 24 hours before `launch.at`, and the code's
  // close defaults to it.
  assert.equal(
    getFreezeAt(sampleSettings)?.toISOString(),
    sampleFreeze.toISOString(),
  );
  assert.equal(
    getFreezeAt(sampleSettings)!.getTime(),
    Date.parse(sampleLaunchAt) - 24 * 60 * 60 * 1_000,
  );
  assert.equal(
    getFreezeAt({ launch: { ...sampleSettings.launch, at: null } }),
    null,
    'entries have no close while launch.at is empty',
  );
  const shipped = getCampaignSettings().launch.at;
  assert.equal(
    getFreezeAt()?.getTime() ?? null,
    shipped === null ? null : Date.parse(shipped) - 24 * 60 * 60 * 1_000,
    'the shipped close follows the shipped launch.at',
  );
  assert.equal(
    entryPeriodEnd(undefined)?.getTime() ?? null,
    getFreezeAt()?.getTime() ?? null,
    "the entry period's close defaults to the freeze",
  );
  assert.equal(entryPeriodEnd(sampleFreeze), sampleFreeze);
  assert.equal(entryPeriodEnd(null), null);
});

test('the rules dates line shows the close and the draw, each only once set', () => {
  const copy = documentPagesCopy.rules;
  assert.equal(rulesDatesLine(null, null), null);
  assert.equal(
    rulesDatesLine(sampleFreeze, null),
    copy.closes('14 July 2027', '12:00'),
  );
  assert.equal(
    rulesDatesLine(null, '2027-07-20T09:30:00.000Z'),
    copy.draw('20 July 2027', '09:30'),
  );
  assert.equal(
    rulesDatesLine(sampleFreeze, '2027-07-20T09:30:00.000Z'),
    `${copy.closes('14 July 2027', '12:00')} ${copy.draw('20 July 2027', '09:30')}`,
  );
  assert.equal(
    rulesDatesLine(sampleFreeze, null),
    'Entries close 24 hours before launch, on 14 July 2027 at 12:00 UTC.',
  );
});

function drawAt(
  now: () => Date,
  drawOpensAt: Date | null | undefined,
  onRules: () => void,
) {
  const reachedRules = new Error('reached the rules check');
  const draw = createDrawService(
    // Nothing before the rules check touches the database.
    {} as DatabasePool,
    { isEnabled: async () => true },
    { send: async () => undefined },
    {
      clock: now,
      config: { chainHash: 'chain', publicKey: 'key', relays: [] },
      currentRules: async () => {
        onRules();
        throw reachedRules;
      },
      reviewGate: { assertReviewedAndCurrent: async () => undefined },
      reconcile: async () => undefined,
      periodStart: null,
      winnerResponseDays: 7,
      ...(drawOpensAt === undefined ? {} : { drawOpensAt }),
    },
  );
  return { draw, reachedRules };
}

test('the draw refuses to start before the close and opens at that instant', async () => {
  let now = new Date(0);
  let rulesReads = 0;
  const { draw, reachedRules } = drawAt(
    () => now,
    sampleFreeze,
    () => {
      rulesReads += 1;
    },
  );
  for (const before of [
    '2027-04-01T00:00:00.000Z',
    '2027-07-14T11:59:59.999Z',
  ]) {
    now = new Date(before);
    await assert.rejects(
      draw.executeDraw('founder:test'),
      (error: unknown) =>
        error instanceof DrawRefusedError &&
        error.message === 'Entries have not closed yet.',
      before,
    );
  }
  assert.equal(rulesReads, 0, 'a refused draw reads nothing further');
  for (const onOrAfter of [
    '2027-07-14T12:00:00.000Z',
    '2027-07-14T21:00:00.000Z',
  ]) {
    now = new Date(onOrAfter);
    await assert.rejects(
      draw.executeDraw('founder:test'),
      (error: unknown) => error === reachedRules,
      onOrAfter,
    );
  }
  assert.equal(rulesReads, 2);
});

test('the draw refuses while entries have no close, and its close defaults to the freeze', async () => {
  let rulesReads = 0;
  const later = () => new Date('2099-01-01T00:00:00.000Z');
  const noClose = drawAt(later, null, () => {
    rulesReads += 1;
  });
  await assert.rejects(
    noClose.draw.executeDraw('founder:test'),
    (error: unknown) =>
      error instanceof DrawRefusedError &&
      error.message === 'Entries have no close yet.',
  );
  assert.equal(rulesReads, 0);

  const byDefault = drawAt(later, undefined, () => {
    rulesReads += 1;
  });
  if (getFreezeAt() === null) {
    await assert.rejects(
      byDefault.draw.executeDraw('founder:test'),
      (error: unknown) =>
        error instanceof DrawRefusedError &&
        error.message === 'Entries have no close yet.',
    );
    assert.equal(rulesReads, 0);
  } else {
    await assert.rejects(
      byDefault.draw.executeDraw('founder:test'),
      (error: unknown) => error === byDefault.reachedRules,
    );
    assert.equal(rulesReads, 1);
  }
});
