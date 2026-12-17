import { randomUUID } from 'node:crypto';

import { getIpVelocityConfiguration } from '../config.ts';
import { createCampaignFlagRepository } from '../db/campaign-flags.ts';
import { createFraudFlagRepository } from '../db/fraud-flag.ts';
import type { DatabasePool } from '../db/pool.ts';
import { createFraudService } from '../fraud/service.ts';
import { emailTokenSecret } from '../verification/token-derivation.ts';

import { createPartnerApplicationProcessor } from './application.ts';
import { createPartnerRecoveryProcessor } from './dashboard-recovery.ts';
import { createPartnerIntakeJob } from './intake.ts';

export function partnerIntakeJob(
  pool: DatabasePool,
  clock: () => Date,
  reportFailure: () => Promise<void>,
) {
  const fraud = createFraudService(pool, { clock });
  const ipVelocity = getIpVelocityConfiguration();
  return createPartnerIntakeJob(pool, {
    clock,
    reportFailure,
    recovery: createPartnerRecoveryProcessor(pool, clock, emailTokenSecret()),
    application: createPartnerApplicationProcessor(pool, {
      clock,
      async agePolicy(connection) {
        const [flag] = await createCampaignFlagRepository(connection).list([
          'waitlist.age_13',
        ]);
        return flag?.enabled ? '13_plus' : '18_plus';
      },
      raiseFraudFlag: (subscriberId, kind, detail, connection) =>
        fraud.raise(subscriberId, kind, detail, connection),
      flagDuplicateIdentity: (subscriberId, connection) =>
        fraud.flagDuplicateIdentity(subscriberId, connection),
      flagIpVelocity: (subscriberId, prefixHash, connection) =>
        fraud.flagIpVelocity(subscriberId, prefixHash, ipVelocity, connection),
      async flagChallengeTimeout(subscriberId, connection) {
        await createFraudFlagRepository(connection).insertChallengeTimeoutFlag({
          id: randomUUID(),
          subscriberId,
        });
      },
    }),
  });
}
