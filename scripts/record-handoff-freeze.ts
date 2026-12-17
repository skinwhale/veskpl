import { assertCutoverEligible } from '../src/server/db/handoff.ts';
import { getDatabaseUrl } from '../src/server/config.ts';
import { createPool } from '../src/server/db/pool.ts';
import { recordHandoffFreeze } from '../src/server/subscriber/handoff-freeze.ts';

const actor = process.argv
  .find((arg) => arg.startsWith('--actor='))
  ?.slice('--actor='.length);
const checkOnly = process.argv.includes('--check-only');
if (
  !actor?.trim() ||
  (!checkOnly &&
    (!process.argv.includes('--proxy-blocked-confirmed') ||
      !process.argv.includes('--maintenance-paused-confirmed')))
)
  throw new Error(
    'Use --actor=<operator> --check-only before freeze, or use --proxy-blocked-confirmed --maintenance-paused-confirmed after both controls are verified.',
  );

const database = createPool(getDatabaseUrl());
try {
  if (checkOnly) {
    await assertCutoverEligible(database);
    process.stdout.write(
      'The published draw has a complete set of resolved awards.\n',
    );
  } else {
    await recordHandoffFreeze(database, actor, 'operational');
    process.stdout.write('The operational full freeze was audited.\n');
  }
} finally {
  await database.close();
}
