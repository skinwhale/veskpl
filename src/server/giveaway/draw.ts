import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';

import type { ChainInfo, RandomnessBeacon } from 'drand-client';

import { createAuditService } from '../audit/service.ts';
import {
  getDrandConfiguration,
  getGiveawayEntryPeriodStart,
  type DrandConfiguration,
} from '../config.ts';
import { createGiveawayActivityCheckRepository } from '../db/giveaway-activity-check.ts';
import {
  createGiveawayDrawRepository,
  drawBatchLimit,
  type DrawRow,
  type SelectionRow,
} from '../db/giveaway-draw.ts';
import { createGiveawayEntryRepository } from '../db/giveaway-entry.ts';
import type { DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import type { FlagService } from '../flags/types.ts';
import { getCampaignSettings, getFreezeAt } from '../settings/index.ts';
import {
  createTopTwentyReviewGate,
  type TopTwentyReviewGate,
} from '../fraud/top-twenty-review.ts';
import type { AlertTransport } from '../verification-rate/p1-webhook.ts';

import {
  deriveDrawSeed,
  fetchVerifiedBeacon,
  readChainInfo,
  targetFutureRound,
  targetRoundAlreadyExists,
  verifyRecordedBeacon,
} from './beacon.ts';
import {
  currentDrawRulesFromFiles,
  type CurrentDrawRules,
} from './current-draw-rules.ts';
import { currentRulesFromFiles } from './current-rules-file.ts';
import { createGiveawayEntryReconciliationJob } from './reconcile.ts';
import { shippedOpenCountries, type CurrentGiveawayRules } from './accrue.ts';

const retryMaximumMilliseconds = 60 * 60 * 1_000;

export class DrawRefusedError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'DrawRefusedError';
  }
}

export class DrawUnavailableError extends DrawRefusedError {}

class TargetRoundPreexistingError extends DrawRefusedError {}

export interface DrawService {
  executeDraw(
    actor: string,
  ): Promise<{ id: string; targetRound: number; targetRoundAt: Date }>;
  advancePending(): Promise<boolean>;
  reproduceDraw(drawId: string): Promise<boolean>;
}

export interface DrawDependencies {
  readonly clock?: () => Date;
  readonly config?: DrandConfiguration | null;
  readonly currentRules?: () => Promise<CurrentDrawRules>;
  readonly fetch?: typeof fetch;
  readonly reviewGate?: Pick<TopTwentyReviewGate, 'assertReviewedAndCurrent'>;
  readonly reconcile?: () => Promise<void>;
  /** Defaults to the start the current rules version derives (item 16). */
  readonly periodStart?: Date | null;
  /**
   * The close of entries, the draw's earliest moment: defaults to the
   * freeze, `getFreezeAt()` (E4-09 items 11 and 27). `null`: no close yet.
   */
  readonly drawOpensAt?: Date | null;
  /** `campaign.giveaway1.winnerResponseDays` (P-050, item 20). */
  readonly winnerResponseDays?: number | null;
  /** The rules version the reconciliation stamps; defaults to the files. */
  readonly entryRules?: () => Promise<CurrentGiveawayRules>;
  /**
   * `campaign.giveaway1.openCountries` (E4-14, D-273 item 1): the draw
   * population, the reconciliation, the unreconciled-entries gate and the
   * default top-twenty review read it. Defaults to the settings.
   */
  readonly openCountries?: readonly string[];
}

/**
 * E8-05 (D-271 item 1): the snapshot hash is the SHA-256 of the public entry
 * list, byte for byte: this header, then one `snapshotLine` per snapshot
 * entry in entry-ID order. UTF-8, LF line endings, no BOM, no quoting.
 */
export const entryListHeader = 'entry_id,pseudonym\n';

export function snapshotLine(entryId: string, pseudonym: string): string {
  return `${entryId},${pseudonym}\n`;
}

/** A fresh random pseudonym: 16 bytes, lowercase hex (D-271 item 3). */
export function newPseudonym(): string {
  return randomBytes(16).toString('hex');
}

/** Each ledger row gets one independent exponential race ticket. */
export function entrySelectionScore(seed: string, entryId: string): number {
  if (!/^[a-f0-9]{64}$/u.test(seed)) throw new RangeError('Invalid draw seed.');
  const hex = createHmac('sha256', Buffer.from(seed, 'hex'))
    .update('velskins-giveaway-entry-v1:')
    .update(entryId)
    .digest('hex');
  const uniform = (Number.parseInt(hex.slice(0, 13), 16) + 0.5) / 2 ** 52;
  return -Math.log(uniform);
}

function retryDelay(attempt: number): number {
  return Math.min(
    retryMaximumMilliseconds,
    30_000 * 2 ** Math.min(attempt - 1, 7),
  );
}

export function createDrawService(
  database: DatabasePool,
  flags: Pick<FlagService, 'isEnabled'>,
  alerts: AlertTransport,
  dependencies: DrawDependencies = {},
): DrawService {
  const clock = dependencies.clock ?? (() => new Date());
  const config =
    dependencies.config === undefined
      ? getDrandConfiguration()
      : dependencies.config;
  const currentRules = dependencies.currentRules ?? currentDrawRulesFromFiles;
  const request = dependencies.fetch ?? fetch;
  const openCountries = dependencies.openCountries ?? shippedOpenCountries();
  const reviewGate =
    dependencies.reviewGate ??
    createTopTwentyReviewGate(database, openCountries);
  const drawOpensAt = () =>
    dependencies.drawOpensAt === undefined
      ? getFreezeAt()
      : dependencies.drawOpensAt;
  const winnerResponseDays = () =>
    dependencies.winnerResponseDays === undefined
      ? getCampaignSettings().campaign.giveaway1.winnerResponseDays
      : dependencies.winnerResponseDays;
  const periodStartFor = (rules: CurrentDrawRules) =>
    dependencies.periodStart === undefined
      ? getGiveawayEntryPeriodStart(process.env, rules)
      : dependencies.periodStart;
  const reconcileFor = (periodStart: Date | null, close: Date) =>
    dependencies.reconcile ??
    (async () => {
      const job = createGiveawayEntryReconciliationJob(
        database,
        flags,
        dependencies.entryRules ?? currentRulesFromFiles,
        periodStart,
        undefined,
        undefined,
        close,
        openCountries,
      );
      for (let batch = 0; batch < 10_000; batch += 1) {
        const result = await job.run(drawBatchLimit);
        if (result.checked < drawBatchLimit) return;
      }
      throw new DrawRefusedError(
        'Entry reconciliation exceeded its bounded run.',
      );
    });

  async function assertReady(): Promise<DrandConfiguration> {
    if (!(await flags.isEnabled('giveaway.open')) || config === null) {
      throw new DrawUnavailableError('The giveaway draw is unavailable.');
    }
    return config;
  }

  async function commitOneSnapshot(
    actor: string,
    rules: CurrentDrawRules & { readonly prizeCount: number },
    window: { readonly periodStart: Date; readonly close: Date },
    info: ChainInfo,
    drand: DrandConfiguration,
  ): Promise<{ id: string; targetRound: number; targetRoundAt: Date }> {
    return withTransaction(database, async (connection) => {
      const repository = createGiveawayDrawRepository(connection);
      await repository.lockEntryLedger();
      if (await repository.pending()) {
        throw new DrawRefusedError('A draw is already committed.');
      }
      // The first draw draws every prize; a replacement draw draws the
      // prizes of the replaced winners of the draw it replaces (item 14).
      let replacesDrawId: string | null = null;
      let prizeCount = rules.prizeCount;
      if ((await repository.firstDraw()) !== null) {
        const target = await repository.replacementTarget();
        if (target === null) {
          throw new DrawRefusedError('A draw is already committed.');
        }
        replacesDrawId = target.id;
        prizeCount = target.open;
      }
      // AC5: the activity check is recorded as done, with actor and time.
      if (
        (await createGiveawayActivityCheckRepository(
          connection,
        ).completed()) === null
      ) {
        throw new DrawRefusedError('The activity check is not recorded.');
      }
      await reviewGate.assertReviewedAndCurrent();
      if (
        (
          await createGiveawayEntryRepository(connection).missingEntitlements(
            window.periodStart,
            window.close,
            1,
            getCampaignSettings().campaign.giveaway1.entries,
            openCountries,
          )
        ).length > 0
      ) {
        throw new DrawRefusedError('Unreconciled giveaway entries remain.');
      }
      if ((await repository.eligiblePersonCount(openCountries)) < prizeCount) {
        throw new DrawRefusedError('There are fewer entrants than prizes.');
      }
      const id = randomUUID();
      await repository.createPending(id, actor, replacesDrawId);
      const hash = createHash('sha256').update(entryListHeader);
      let count = 0;
      let afterId: string | null = null;
      while (true) {
        const page = await repository.ledgerPage(afterId, openCountries);
        if (page.length === 0) break;
        // E8-05: each person gets one pseudonym in this draw, written before
        // their entries are hashed and copied.
        const people = [...new Set(page.map((entry) => entry.subscriber_id))];
        await repository.writePseudonyms(
          id,
          people,
          people.map(() => newPseudonym()),
        );
        const pseudonyms = new Map(
          (await repository.pseudonyms(id, people)).map((row) => [
            row.subscriber_id,
            row.pseudonym,
          ]),
        );
        for (const entry of page) {
          const pseudonym = pseudonyms.get(entry.subscriber_id);
          if (pseudonym === undefined)
            throw new Error('A snapshot entry has no pseudonym.');
          hash.update(snapshotLine(entry.id, pseudonym));
        }
        const copied = await repository.copySnapshot(
          id,
          page.map((entry) => entry.id),
          openCountries,
        );
        if (copied !== page.length)
          throw new Error('The entry snapshot copy is incomplete.');
        count += page.length;
        afterId = page[page.length - 1].id;
        if (page.length < drawBatchLimit) break;
      }
      const committedAt = clock();
      const target = targetFutureRound(committedAt, info);
      if (await targetRoundAlreadyExists(drand, target.round, request)) {
        throw new TargetRoundPreexistingError(
          'The target drand round already exists; recommit required.',
        );
      }
      if (
        (await repository.commitSnapshot({
          drawId: id,
          hash: hash.digest(),
          count,
          committedAt,
          info,
          round: target.round,
          roundAt: target.scheduledAt,
          prizeCount,
          rulesVersion: rules.rulesVersion,
          rulesSha256: rules.rulesSha256,
        })) !== 1
      )
        throw new Error('The snapshot commitment failed.');
      await createAuditService(connection).record({
        action: 'draw.executed',
        actor,
        subjectId: id,
        subjectType: 'giveaway_draw',
        detail: {
          phase: 'snapshot_committed',
          entry_count: count,
          target_round: target.round,
          ...(replacesDrawId === null
            ? {}
            : { replaces_draw_id: replacesDrawId }),
        },
      });
      return {
        id,
        targetRound: target.round,
        targetRoundAt: target.scheduledAt,
      };
    });
  }

  async function reproduceDraw(drawId: string): Promise<boolean> {
    const repository = createGiveawayDrawRepository(database);
    const draw = await repository.byId(drawId);
    if (
      draw?.entry_snapshot_hash === null ||
      draw?.entry_snapshot_hash === undefined ||
      draw.seed === null ||
      draw.snapshot_committed_at === null ||
      draw.seed_generated_at === null ||
      draw.drand_chain_info === null ||
      draw.target_round === null ||
      draw.target_round_at === null ||
      draw.beacon_round === null ||
      draw.beacon_randomness === null ||
      draw.beacon_signature === null ||
      draw.drand_chain_hash === null ||
      draw.prize_count === null ||
      draw.winners === null ||
      draw.beacon_verified_relays === null ||
      draw.beacon_verified_relays.length < 2 ||
      draw.beacon_relay_used === null
    )
      return false;
    const targetRound = Number(draw.target_round);
    const recordedChain: DrandConfiguration = {
      chainHash: draw.drand_chain_hash.toString('hex'),
      publicKey: draw.drand_chain_info.public_key,
      relays: [],
    };
    const expectedTarget = targetFutureRound(
      draw.snapshot_committed_at,
      draw.drand_chain_info,
    );
    if (
      Number(draw.beacon_round) !== targetRound ||
      draw.seed_generated_at <= draw.snapshot_committed_at ||
      draw.target_round_at.getTime() !== expectedTarget.scheduledAt.getTime() ||
      targetRound !== expectedTarget.round ||
      !draw.beacon_verified_relays.includes(draw.beacon_relay_used)
    )
      return false;
    const beacon: RandomnessBeacon =
      draw.beacon_previous_signature === null
        ? {
            round: targetRound,
            randomness: draw.beacon_randomness.toString('hex'),
            signature: draw.beacon_signature.toString('hex'),
          }
        : {
            round: targetRound,
            randomness: draw.beacon_randomness.toString('hex'),
            signature: draw.beacon_signature.toString('hex'),
            previous_signature: draw.beacon_previous_signature.toString('hex'),
          };
    if (
      !(await verifyRecordedBeacon(
        draw.drand_chain_info,
        beacon,
        targetRound,
        recordedChain,
      )) ||
      deriveDrawSeed(
        draw.entry_snapshot_hash,
        targetRound,
        beacon.randomness,
      ) !== draw.seed
    )
      return false;

    const hash = createHash('sha256').update(entryListHeader);
    let count = 0;
    let afterId: string | null = null;
    while (true) {
      const page = await repository.snapshotPage(drawId, afterId);
      if (page.length === 0) break;
      for (const entry of page) {
        // E8-05: an entry without a pseudonym cannot be on the public list.
        if (entry.pseudonym === null) return false;
        hash.update(snapshotLine(entry.id, entry.pseudonym));
        if (entry.selection_score !== entrySelectionScore(draw.seed, entry.id))
          return false;
      }
      count += page.length;
      afterId = page[page.length - 1].id;
      if (page.length < drawBatchLimit) break;
    }
    if (
      !hash.digest().equals(draw.entry_snapshot_hash) ||
      count !== Number(draw.snapshot_count)
    )
      return false;

    let expectedScore: number | null = null;
    let expectedId: string | null = null;
    let actualPosition: string | null = null;
    let uniqueCount = 0;
    const winnerIds: string[] = [];
    while (true) {
      const expected: readonly SelectionRow[] =
        await repository.expectedUniquePage(drawId, expectedScore, expectedId);
      const actual: readonly SelectionRow[] = await repository.selectionsPage(
        drawId,
        actualPosition,
      );
      if (expected.length !== actual.length) return false;
      for (let index = 0; index < expected.length; index += 1) {
        if (
          expected[index].subscriber_id !== actual[index].subscriber_id ||
          expected[index].entry_id !== actual[index].entry_id ||
          actual[index].is_winner !== uniqueCount < draw.prize_count
        )
          return false;
        if (uniqueCount < draw.prize_count)
          winnerIds.push(actual[index].subscriber_id);
        uniqueCount += 1;
      }
      if (expected.length === 0) break;
      expectedScore = expected[expected.length - 1].selection_score ?? null;
      expectedId = expected[expected.length - 1].entry_id;
      actualPosition = actual[actual.length - 1].position;
      if (expected.length < drawBatchLimit) break;
    }
    return (
      uniqueCount >= draw.prize_count &&
      JSON.stringify(winnerIds) === JSON.stringify(draw.winners)
    );
  }

  async function scheduleRetry(
    draw: DrawRow,
    severity: 'P1' | 'P2',
    reason: string,
  ): Promise<void> {
    const at = clock();
    const attempt = draw.attempt_count + 1;
    await withTransaction(database, async (connection) => {
      const repo = createGiveawayDrawRepository(connection);
      await repo.scheduleRetry(
        draw.id,
        attempt,
        new Date(at.getTime() + retryDelay(attempt)),
        at,
      );
      await createAuditService(connection).record({
        action: 'draw.executed',
        actor: 'system:draw-worker',
        subjectId: draw.id,
        subjectType: 'giveaway_draw',
        detail: { phase: 'pending_retry', attempt, reason },
      });
    });
    await alerts.send({
      severity,
      occurredAt: at,
      event: 'giveaway_draw_pending',
      detail: { draw_id: draw.id, attempt, reason },
    });
  }

  async function advancePending(): Promise<boolean> {
    if (!(await flags.isEnabled('giveaway.open')) || config === null)
      return false;
    const drand = config;
    const now = clock();
    const active = await createGiveawayDrawRepository(database).pending();
    if (
      active?.state !== 'pending' ||
      active.next_attempt_at === null ||
      active.next_attempt_at > now
    )
      return false;
    if (active.seed === null) {
      let verified;
      try {
        verified = await fetchVerifiedBeacon(
          drand,
          active.drand_chain_info!,
          Number(active.target_round),
          request,
        );
      } catch {
        await scheduleRetry(active, 'P1', 'beacon_unavailable_or_invalid');
        return false;
      }
      await withTransaction(database, async (connection) => {
        const repo = createGiveawayDrawRepository(connection);
        const draw = await repo.duePending(clock());
        if (draw === null || draw.id !== active.id || draw.seed !== null)
          return;
        const seed = deriveDrawSeed(
          draw.entry_snapshot_hash!,
          Number(draw.target_round),
          verified.beacon.randomness,
        );
        let afterId: string | null = null;
        while (true) {
          const page = await repo.snapshotPage(draw.id, afterId);
          if (page.length === 0) break;
          const scores = page.map((entry) =>
            entrySelectionScore(seed, entry.id),
          );
          if (
            (await repo.storeScores(
              draw.id,
              page.map((entry) => entry.id),
              scores,
            )) !== page.length
          ) {
            throw new Error('Draw scores were not fully stored.');
          }
          afterId = page[page.length - 1].id;
          if (page.length < drawBatchLimit) break;
        }
        let afterScore: number | null = null;
        let afterEntryId: string | null = null;
        let position = 0;
        while (true) {
          const page = await repo.scoredPage(draw.id, afterScore, afterEntryId);
          if (page.length === 0) break;
          const positions = page.map(() => ++position);
          await repo.insertSelections(
            draw.id,
            positions,
            page.map((entry) => entry.subscriber_id),
            page.map((entry) => entry.id),
          );
          afterScore = page[page.length - 1].selection_score;
          afterEntryId = page[page.length - 1].id;
          if (page.length < drawBatchLimit) break;
        }
        if (
          (await repo.markWinners(draw.id, draw.prize_count!)) !==
          draw.prize_count
        ) {
          throw new DrawRefusedError(
            'The draw has fewer unique entrants than prizes.',
          );
        }
        const winners = await repo.winnerIds(draw.id, draw.prize_count!);
        if (
          (await repo.storeBeacon({
            drawId: draw.id,
            seed,
            beacon: verified.beacon,
            relay: verified.relay,
            verifiedRelays: verified.verifiedRelays,
            at: clock(),
            winners,
          })) !== 1
        )
          throw new Error('The verified drand beacon was not stored.');
        await createAuditService(connection).record({
          action: 'draw.executed',
          actor: draw.executed_by,
          subjectId: draw.id,
          subjectType: 'giveaway_draw',
          detail: {
            phase: 'beacon_verified',
            round: Number(draw.target_round),
            winners: winners.length,
            relay: verified.relay,
          },
        });
      });
    }
    if (!(await reproduceDraw(active.id))) {
      await scheduleRetry(active, 'P1', 'reproduction_mismatch');
      return false;
    }
    try {
      await reviewGate.assertReviewedAndCurrent();
    } catch {
      await scheduleRetry(active, 'P1', 'top_twenty_review_required');
      return false;
    }
    await withTransaction(database, async (connection) => {
      const repo = createGiveawayDrawRepository(connection);
      if ((await repo.publish(active.id, clock())) !== 1) {
        throw new Error('The reproduced draw could not be published.');
      }
      await createAuditService(connection).record({
        action: 'draw.executed',
        actor: active.executed_by,
        subjectId: active.id,
        subjectType: 'giveaway_draw',
        detail: { phase: 'published' },
      });
    });
    return true;
  }

  return {
    async executeDraw(actor) {
      const drand = await assertReady();
      if (actor.trim().length === 0)
        throw new DrawRefusedError('An actor is required.');
      // Entries close at the freeze (item 11); the draw takes its snapshot
      // only from then on, and never while there is no close yet.
      const close = drawOpensAt();
      if (close === null) {
        throw new DrawRefusedError('Entries have no close yet.');
      }
      if (clock() < close) {
        throw new DrawRefusedError('Entries have not closed yet.');
      }
      if (winnerResponseDays() === null) {
        throw new DrawRefusedError('The winner response days are not set.');
      }
      const rules = await currentRules();
      const prizeCount = rules.prizeCount;
      if (prizeCount === null) {
        throw new DrawRefusedError('The current rules state no prize count.');
      }
      const periodStart = periodStartFor(rules);
      if (periodStart === null) {
        throw new DrawRefusedError('Entries have no start.');
      }
      await reconcileFor(periodStart, close)();
      const info = await readChainInfo(drand, request);
      for (let attempt = 0; attempt < 2; attempt += 1) {
        let result;
        try {
          result = await commitOneSnapshot(
            actor,
            { ...rules, prizeCount },
            { periodStart, close },
            info,
            drand,
          );
        } catch (error) {
          if (error instanceof TargetRoundPreexistingError) continue;
          throw error;
        }
        let alreadyExists: boolean;
        try {
          alreadyExists = await targetRoundAlreadyExists(
            drand,
            result.targetRound,
            request,
          );
          if (!alreadyExists) return result;
        } catch (error) {
          await withTransaction(database, async (connection) => {
            await createGiveawayDrawRepository(connection).abort(result.id);
            await createAuditService(connection).record({
              action: 'draw.executed',
              actor,
              subjectId: result.id,
              subjectType: 'giveaway_draw',
              detail: { phase: 'commit_validation_unavailable' },
            });
          });
          throw error;
        }
        await withTransaction(database, async (connection) => {
          const repo = createGiveawayDrawRepository(connection);
          await repo.abort(result.id);
          await createAuditService(connection).record({
            action: 'draw.executed',
            actor,
            subjectId: result.id,
            subjectType: 'giveaway_draw',
            detail: { phase: 'target_round_preexisting' },
          });
        });
      }
      throw new DrawRefusedError(
        'The target drand round was already published.',
      );
    },
    advancePending,
    reproduceDraw,
  };
}
