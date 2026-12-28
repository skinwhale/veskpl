import type { ExportSnapshot } from '../db/export.ts';
import { campaignFlagRegistry, type FlagKey } from '../flags/registry.ts';
import { isFrozen } from '../settings/index.ts';

// E6-03: the final export hands over a frozen site or nothing. The freeze is
// 24 hours before `launch.at` (PL-OQ-15); the server enforces it by the clock,
// and this check proves it held in the very data being exported.

/** The switches the procedure turns off at the freeze. */
export const freezeFlags = [
  'signup.enabled',
  'referral.enabled',
] as const satisfies readonly FlagKey[];

export class ExportNotFrozenError extends Error {
  public readonly problems: readonly string[];

  // Not a parameter property: the release image runs this file under native
  // Node, which only strips types (docs/ops/export-runbook.md).
  public constructor(problems: readonly string[]) {
    super(`The final export was refused. ${problems.join(' ')}`);
    this.problems = problems;
    this.name = 'ExportNotFrozenError';
  }
}

/** Throws, naming every problem at once, unless the snapshot is frozen. */
export async function assertExportFrozen(
  snapshot: Pick<ExportSnapshot, 'freezeFacts'>,
  freezeAt: Date | null,
  now: Date,
): Promise<void> {
  if (freezeAt === null)
    throw new ExportNotFrozenError([
      'launch.at is empty, so the site has no freeze.',
    ]);
  if (!isFrozen(now, freezeAt))
    throw new ExportNotFrozenError([
      `The freeze is at ${freezeAt.toISOString()}.`,
    ]);
  const facts = await snapshot.freezeFacts(freezeAt, freezeFlags);
  const problems = freezeFlags
    .filter(
      (key) =>
        facts.flags.find((flag) => flag.key === key)?.enabled ??
        campaignFlagRegistry[key],
    )
    .map((key) => `${key} is still on.`);
  if (facts.lateMembers > 0)
    problems.push(
      `${facts.lateMembers} member(s) joined or confirmed after the freeze.`,
    );
  if (facts.lateReferrals > 0)
    problems.push(
      `${facts.lateReferrals} referral(s) were made after the freeze.`,
    );
  if (problems.length > 0) throw new ExportNotFrozenError(problems);
}
