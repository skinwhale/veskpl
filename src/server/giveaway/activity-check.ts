import { randomUUID } from 'node:crypto';

import { createAuditService } from '../audit/service.ts';
import { createGiveawayActivityCheckRepository } from '../db/giveaway-activity-check.ts';
import type { DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import type { FlagService } from '../flags/types.ts';
import { normaliseReferralVoidReason } from '../referral/void.ts';

export type ActivityCheckOutcome =
  'recorded' | 'disabled' | 'not_found' | 'conflict';

/**
 * The grounds on which a person may exclude a referral entry (E8-04). A
 * friend who never traded is not one: the activity list only starts a
 * check. The database holds the same list (migration 0099).
 */
// FOUNDER-INPUT P-057: the founder confirms or changes the grounds, and the
// Giveaway 1 rules (P-012) must name the same ones.
export const entryExclusionGrounds = [
  'self_referral',
  'duplicate_identity',
  'fake_account',
] as const;

export type EntryExclusionGround = (typeof entryExclusionGrounds)[number];

/**
 * Only an exclusion carries a ground, and every exclusion carries one from
 * the closed list (D-269 item 2).
 */
function requiredGround(
  decision: 'kept' | 'excluded',
  ground: string | null,
): EntryExclusionGround | null {
  if (decision === 'kept') {
    if (ground !== null)
      throw new TypeError('A kept entry carries no exclusion ground.');
    return null;
  }
  if (!entryExclusionGrounds.includes(ground as EntryExclusionGround))
    throw new TypeError('An exclusion needs a ground from the closed list.');
  return ground as EntryExclusionGround;
}

function requiredActor(actor: string): string {
  if (actor.trim() === '' || actor.startsWith('system:')) {
    throw new TypeError('The activity check requires a person as its actor.');
  }
  return actor;
}

/**
 * The activity check (OQ-18, decision 7, E4-09 item 13). Before the draw, a
 * person decides for each referral entry whose friend never became active
 * whether it is kept or excluded, then records the check as done. Nothing is
 * decided without a person: every write takes the admin actor, and no code
 * path writes a decision on its own. Once the check is done, or a draw
 * snapshot is committed, no decision can be added. E8-03 builds the list to
 * check on these records.
 */
export function createActivityCheckService(
  database: DatabasePool,
  dependencies: {
    readonly flags: Pick<FlagService, 'isEnabled'>;
    readonly clock?: () => Date;
  },
) {
  const clock = dependencies.clock ?? (() => new Date());
  return {
    async complete(actor: string): Promise<ActivityCheckOutcome> {
      const person = requiredActor(actor);
      if (!(await dependencies.flags.isEnabled('giveaway.open')))
        return 'disabled';
      return withTransaction(database, async (connection) => {
        const repository = createGiveawayActivityCheckRepository(connection);
        await repository.lockLedger();
        if ((await repository.completed()) !== null) return 'conflict';
        const id = randomUUID();
        if (
          (await repository.complete({ id, actor: person, at: clock() })) !== 1
        )
          throw new Error('The activity check was not recorded.');
        await createAuditService(connection).record({
          action: 'giveaway.activity_check_completed',
          actor: person,
          subjectId: id,
          subjectType: 'giveaway_activity_check',
          detail: {},
        });
        return 'recorded';
      });
    },
    async reviewEntry(input: {
      readonly entryId: string;
      readonly decision: 'kept' | 'excluded';
      readonly ground: string | null;
      readonly reason: string | null;
      readonly actor: string;
    }): Promise<ActivityCheckOutcome> {
      const person = requiredActor(input.actor);
      const ground = requiredGround(input.decision, input.ground);
      // An exclusion needs a reason; a kept entry may carry one. Either is
      // one line of 1 to 200 characters with no e-mail or IP address, as a
      // referral void's reason is.
      const reason =
        input.decision === 'excluded' || input.reason !== null
          ? normaliseReferralVoidReason(input.reason)
          : null;
      if (!(await dependencies.flags.isEnabled('giveaway.open')))
        return 'disabled';
      return withTransaction(database, async (connection) => {
        const repository = createGiveawayActivityCheckRepository(connection);
        await repository.lockLedger();
        const entry = await repository.entryMethod(input.entryId);
        if (entry === null) return 'not_found';
        if (
          entry.method !== 'referral' ||
          (await repository.completed()) !== null ||
          (await repository.snapshotCommitted()) ||
          (await repository.review(input.entryId)) !== null
        )
          return 'conflict';
        await repository.insertReview({
          entryId: input.entryId,
          decision: input.decision,
          ground,
          actor: person,
          reason,
          at: clock(),
        });
        await createAuditService(connection).record({
          action:
            input.decision === 'kept'
              ? 'giveaway.entry_kept'
              : 'giveaway.entry_excluded',
          actor: person,
          subjectId: input.entryId,
          subjectType: 'giveaway_entry',
          // The audit row carries the ground as it carries the decision.
          detail:
            ground === null
              ? { decision: input.decision }
              : { decision: input.decision, ground },
        });
        return 'recorded';
      });
    },
  };
}
