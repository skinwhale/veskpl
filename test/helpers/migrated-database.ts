// A migrated scratch database on the owner and app roles, with a flag service
// on the app role. Exports only; running this file does nothing.
import { randomUUID } from 'node:crypto';

import { runMigrations } from '../../src/server/db/migration.ts';
import { createPool, type DatabasePool } from '../../src/server/db/pool.ts';
import { createFlagService } from '../../src/server/flags/service.ts';
import type { FlagService } from '../../src/server/flags/types.ts';
import type { CurrentGiveawayRules } from '../../src/server/giveaway/accrue.ts';
import { sampleOpenCountries } from './giveaway-entry-country.ts';

const baseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';

/**
 * The published rules revision the flag service's reconciliation reads: a
 * sample, not the placeholder, with the entry start it derives (E4-09 item
 * 26 rule (e)).
 */
const testRules: CurrentGiveawayRules = {
  rulesVersion: 'VS-GW1-20260925-r1',
  sha256: 'ab'.repeat(32),
  placeholder: false,
  entriesFrom: '2026-10-01T00:00:00.000Z',
};
const testPeriodStart = new Date('2026-10-01T00:00:00.000Z');

export interface MigratedDatabase {
  readonly owner: DatabasePool;
  readonly app: DatabasePool;
  readonly databaseUrl: string;
  /** A flag service on the app role. */
  flags(): FlagService;
  dispose(): Promise<void>;
}

export async function migratedDatabase(
  label: string,
): Promise<MigratedDatabase> {
  const name = `velskins_scratch_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(baseUrl);
  const ownerUrl = new URL(adminUrl);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const admin = createPool(adminUrl.toString());
  await admin.execute({ text: `CREATE DATABASE "${name}"` });
  const owner = createPool(ownerUrl.toString());
  await runMigrations(owner, {
    applicationRolePassword: appPassword,
    release: label,
  });
  const app = createPool(appUrl.toString());
  return {
    owner,
    app,
    databaseUrl: appUrl.toString(),
    flags: () =>
      createFlagService(app, {
        emailQuota: {
          resend: { tier: 'paid', cap: 101 },
          brevo: { tier: 'paid', cap: 301 },
        },
        currentRules: async () => testRules,
        periodStart: testPeriodStart,
        // E4-14 (D-273 item 5): a sample open-country list.
        openCountries: sampleOpenCountries,
      }),
    async dispose() {
      await app.close();
      await owner.close();
      await admin.list(
        {
          text: 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
          values: [name],
        },
        10,
      );
      await admin.execute({ text: `DROP DATABASE "${name}"` });
      await admin.close();
    },
  };
}
