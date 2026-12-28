import { randomUUID } from 'node:crypto';

import { createAuditService } from '../audit/service.ts';
import {
  awardBatchLimit,
  createGiveawayAwardRepository,
  type AwardRow,
  type AwardSelection,
  type ReplacementReason,
  type WinnerCheckKind,
  type WinnerCheckOutcome,
} from '../db/giveaway-award.ts';
import type { DatabasePool, DatabaseConnection } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import { createEmailQueue } from '../email/queue.ts';
import { createEmailRepository } from '../db/email.ts';
import type { FlagService } from '../flags/types.ts';
import { getCampaignSettings } from '../settings/index.ts';
import { createVerificationService } from '../verification/service.ts';

const dayMilliseconds = 24 * 60 * 60 * 1_000;
const awardActor = 'system:award';

/**
 * FOUNDER-INPUT P-051: the 37-day hold counts from the publication of the
 * draw that picked the winner (E4-09 item 21). The founder decides whether
 * it counts from there or from the day the winner's identity is confirmed
 * (PL-OQ-06 f); this is the one place that says so.
 */
export function prizeHoldUntil(
  drawPublishedAt: Date,
  prizeHoldDays: number,
): Date {
  return afterDays(drawPublishedAt, prizeHoldDays);
}

/** The reasons a person replaces a winner with (decision 5, item 19). */
export const adminReplacementReasons = [
  'identity',
  'x_entry',
  'discord_entry',
  'trade',
] as const satisfies readonly ReplacementReason[];
export type AdminReplacementReason = (typeof adminReplacementReasons)[number];

export type OwnAward =
  | {
      readonly id: string;
      readonly state: 'notified' | 'confirmed' | 'delivered';
    }
  | { readonly id: string; readonly state: 'replaced' };

export type WinnerDecisionOutcome =
  | 'recorded'
  | 'disabled'
  | 'not_found'
  | 'conflict'
  | 'too_early';

export interface AwardServiceDependencies {
  readonly flags: Pick<FlagService, 'isEnabled'>;
  readonly clock?: () => Date;
  /** `campaign.giveaway1.winnerResponseDays` (P-050). */
  readonly winnerResponseDays?: number | null;
  /** `campaign.giveaway1.prizeHoldDays`. */
  readonly prizeHoldDays?: number;
  readonly reportP3?: (at: Date, count: number) => void;
}

function afterDays(at: Date, days: number): Date {
  return new Date(at.getTime() + days * dayMilliseconds);
}

function requiredActor(actor: string): string {
  if (actor.trim() === '' || actor.startsWith('system:')) {
    throw new TypeError('A winner decision requires a person as its actor.');
  }
  return actor;
}

async function authenticate(
  connection: DatabaseConnection,
  token: string,
  now: Date,
): Promise<string | null> {
  if (token === '') return null;
  const result = await createVerificationService(connection, {
    clock: () => now,
  }).consumeForPurpose(token, 'status');
  return result.outcome === 'verified' || result.outcome === 'already'
    ? result.subscriberId
    : null;
}

/**
 * The Giveaway 1 winner process (decision 5, E4-09 items 14, 20 and 21).
 * Each published draw's winners get one award each; the founder checks the
 * winner's identity, and from the end of the hold whether the Steam account
 * can receive the trade, and replaces a winner who fails. A replaced winner
 * is drawn again by a new draw (`/api/admin/draw`), never by a reserve. The
 * winner is asked for nothing on the site (P-050).
 */
export function createAwardService(
  database: DatabasePool,
  dependencies: AwardServiceDependencies,
) {
  const clock = dependencies.clock ?? (() => new Date());
  const settings = () => getCampaignSettings().campaign.giveaway1;
  const responseDays = () =>
    dependencies.winnerResponseDays === undefined
      ? settings().winnerResponseDays
      : dependencies.winnerResponseDays;
  const holdDays = () =>
    dependencies.prizeHoldDays ?? settings().prizeHoldDays;
  const reportP3 =
    dependencies.reportP3 ??
    ((at: Date, count: number) => {
      process.stderr.write(
        `${JSON.stringify({
          event: 'giveaway_provisional_winner_replaced',
          severity: 'P3',
          count,
          occurred_at: at.toISOString(),
        })}\n`,
      );
    });

  async function audit(
    connection: DatabaseConnection,
    action:
      | 'giveaway.award_notified'
      | 'giveaway.award_checked'
      | 'giveaway.award_replaced',
    awardId: string,
    detail: Record<string, string | number | boolean>,
    actor: string,
  ): Promise<void> {
    await createAuditService(connection).record({
      action,
      actor,
      subjectId: awardId,
      subjectType: 'giveaway_award',
      detail,
    });
  }

  async function queueNotice(
    connection: DatabaseConnection,
    awardId: string,
    drawId: string,
    selection: AwardSelection,
    now: Date,
  ): Promise<void> {
    const businessKey = `giveaway-winner:${drawId}:${selection.entry_id}`;
    if (await createEmailRepository(connection).findByBusinessKey(businessKey))
      return;
    const status = await createVerificationService(connection, {
      clock: () => now,
    }).issue(selection.subscriber_id, 'status');
    const inserted = await createEmailQueue(database, () => now).queue(
      {
        subscriberId: selection.subscriber_id,
        businessKey,
        template: 'giveaway_winner',
        provider: 'resend',
        payload: { award_id: awardId, token_id: status.id },
      },
      connection,
    );
    if (inserted) {
      await audit(
        connection,
        'giveaway.award_notified',
        awardId,
        {
          draw_id: drawId,
          selection_position: Number(selection.position),
        },
        awardActor,
      );
    }
  }

  /** The winner leaves; a replacement draw draws the prize (item 14). */
  async function replace(
    connection: DatabaseConnection,
    award: AwardRow,
    reason: ReplacementReason,
    actor: string,
    now: Date,
  ): Promise<void> {
    const repo = createGiveawayAwardRepository(connection);
    if (
      (await repo.replaceCandidate({
        drawId: award.draw_id,
        position: award.selection_position,
        reason,
        actor,
        at: now,
      })) !== 1 ||
      (await repo.exhaust(award.id, now)) !== 1
    )
      throw new Error('The current winner could not be replaced.');
    await audit(
      connection,
      'giveaway.award_replaced',
      award.id,
      {
        reason,
        draw_id: award.draw_id,
        selection_position: Number(award.selection_position),
      },
      actor,
    );
  }

  return {
    async excludeErasure(
      connection: DatabaseConnection,
      subscriberId: string,
    ): Promise<void> {
      const repo = createGiveawayAwardRepository(connection);
      await repo.lockFlow();
      for (;;) {
        const rows = await repo.provisionalForSubject(subscriberId);
        for (const award of rows)
          await replace(connection, award, 'erasure', awardActor, clock());
        if (rows.length < awardBatchLimit) break;
      }
    },
    /** One award per winner of every published draw that has none yet. */
    async initialize(): Promise<number> {
      if (!(await dependencies.flags.isEnabled('giveaway.open'))) return 0;
      return withTransaction(database, async (connection) => {
        const repo = createGiveawayAwardRepository(connection);
        await repo.lockFlow();
        let count = 0;
        for (const draw of await repo.drawsAwaitingAwards()) {
          if (draw.prize_count > awardBatchLimit) {
            throw new Error('The award count exceeds the bounded award batch.');
          }
          const days = responseDays();
          if (days === null) {
            throw new Error('campaign.giveaway1.winnerResponseDays is empty.');
          }
          const page = await repo.winnerPage(draw.id, null);
          if (page.length !== draw.prize_count) {
            throw new Error(
              'The published draw winner count does not match prizes.',
            );
          }
          for (const [index, selection] of page.entries()) {
            const slot = index + 1;
            if ((await repo.awardForSlot(draw.id, slot)) !== null) continue;
            const now = clock();
            const id = randomUUID();
            await repo.insertAward({
              id,
              drawId: draw.id,
              slot,
              hash: draw.entry_snapshot_hash,
              selection,
              notifiedAt: now,
              deadlineAt: afterDays(now, days),
              holdUntil: prizeHoldUntil(draw.published_at, holdDays()),
            });
            await repo.claimCandidate({
              drawId: draw.id,
              awardId: id,
              selection,
            });
            if (await repo.erasedSubject(selection.subscriber_id)) {
              await replace(
                connection,
                (await repo.awardById(id))!,
                'erasure',
                awardActor,
                now,
              );
            } else {
              await queueNotice(connection, id, draw.id, selection, now);
            }
            count += 1;
          }
        }
        return count;
      });
    },
    /** The bearer's own award, for the read-only status page (P-050). */
    async ownAward(awardId: string, token: string): Promise<OwnAward | null> {
      if (!(await dependencies.flags.isEnabled('giveaway.open'))) return null;
      return withTransaction(database, async (connection) => {
        const person = await authenticate(connection, token, clock());
        if (person === null) return null;
        const award =
          await createGiveawayAwardRepository(connection).awardById(awardId);
        if (award === null || award.subscriber_id !== person) return null;
        return award.state === 'exhausted'
          ? { id: award.id, state: 'replaced' }
          : { id: award.id, state: award.state };
      });
    },
    /**
     * The founder records a check of the winner (decision 5): the identity
     * while the award awaits it, the trade once the identity passed and the
     * hold has ended (item 21). A passed identity check confirms the award.
     */
    async recordCheck(input: {
      readonly awardId: string;
      readonly kind: WinnerCheckKind;
      readonly outcome: WinnerCheckOutcome;
      readonly actor: string;
    }): Promise<WinnerDecisionOutcome> {
      const actor = requiredActor(input.actor);
      if (!(await dependencies.flags.isEnabled('giveaway.open')))
        return 'disabled';
      return withTransaction(database, async (connection) => {
        const repo = createGiveawayAwardRepository(connection);
        await repo.lockFlow();
        const now = clock();
        const award = await repo.awardById(input.awardId);
        if (award === null) return 'not_found';
        if ((await repo.check(award.id, input.kind)) !== null)
          return 'conflict';
        if (input.kind === 'identity' && award.state !== 'notified')
          return 'conflict';
        if (input.kind === 'trade') {
          if (award.state !== 'confirmed') return 'conflict';
          if (award.hold_until === null || now < award.hold_until)
            return 'too_early';
        }
        if (
          (await repo.insertCheck({
            awardId: award.id,
            kind: input.kind,
            outcome: input.outcome,
            actor,
            at: now,
          })) !== 1
        )
          return 'conflict';
        if (input.kind === 'identity' && input.outcome === 'passed') {
          if (
            (await repo.confirm(award.id, now)) !== 1 ||
            (await repo.confirmCandidate({
              drawId: award.draw_id,
              position: award.selection_position,
              at: now,
            })) !== 1
          )
            throw new Error('The award could not be confirmed.');
        }
        await audit(
          connection,
          'giveaway.award_checked',
          award.id,
          {
            check: input.kind,
            outcome: input.outcome,
            selection_position: Number(award.selection_position),
          },
          actor,
        );
        return 'recorded';
      });
    },
    /**
     * The founder replaces a winner (decision 5, item 19): for a failed
     * identity or trade check, which must be recorded first, or for a fake
     * X or Discord entry found through E4-08's draw check.
     */
    async replaceWinner(input: {
      readonly awardId: string;
      readonly reason: AdminReplacementReason;
      readonly actor: string;
    }): Promise<WinnerDecisionOutcome> {
      const actor = requiredActor(input.actor);
      if (!(await dependencies.flags.isEnabled('giveaway.open')))
        return 'disabled';
      return withTransaction(database, async (connection) => {
        const repo = createGiveawayAwardRepository(connection);
        await repo.lockFlow();
        const award = await repo.awardById(input.awardId);
        if (award === null) return 'not_found';
        if (award.state !== 'notified' && award.state !== 'confirmed')
          return 'conflict';
        if (input.reason === 'identity' || input.reason === 'trade') {
          const check = await repo.check(award.id, input.reason);
          if (check?.outcome !== 'failed') return 'conflict';
        }
        await replace(connection, award, input.reason, actor, clock());
        return 'recorded';
      });
    },
    /** The deadline sweep (P-050): a winner past the deadline is replaced. */
    async expireDue(): Promise<{ responses: number }> {
      if (!(await dependencies.flags.isEnabled('giveaway.open')))
        return { responses: 0 };
      const result = await withTransaction(database, async (connection) => {
        const repo = createGiveawayAwardRepository(connection);
        await repo.lockFlow();
        const now = clock();
        const responses = await repo.overduePage(now);
        for (const { id } of responses) {
          const award = await repo.awardById(id);
          if (award?.state === 'notified')
            await replace(connection, award, 'deadline', awardActor, now);
        }
        return { responses: responses.length };
      });
      if (result.responses > 0) reportP3(clock(), result.responses);
      return result;
    },
  };
}
