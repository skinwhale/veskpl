import assert from 'node:assert/strict';
import test from 'node:test';

import { campaignFlagRegistry } from '../src/server/flags/registry.ts';
import { partnerMembershipLine } from '../src/server/partner/page-presentation.ts';
import { partnersCopy } from '../src/copy/partners.ts';

import { migratedDatabase } from './helpers/migrated-database.ts';

// E2-05 (PL-OQ-13): the site asks no age question. The flag and the age
// columns are gone, and the application line follows the giveaway alone.

test('the waitlist.age_13 flag and the age columns are gone', async (t) => {
  assert.equal(Object.hasOwn(campaignFlagRegistry, 'waitlist.age_13'), false);
  const f = await migratedDatabase('e2-05-age-columns');
  t.after(f.dispose);
  const columns = await f.owner.list<{
    table_name: string;
    column_name: string;
  }>(
    {
      text: `SELECT table_name, column_name FROM information_schema.columns
             WHERE table_schema = 'public'
               AND (column_name LIKE '%age_policy%'
                 OR column_name LIKE 'age\\_%'
                 OR column_name LIKE '%\\_age'
                 OR column_name LIKE '%giveaway_opt_in%')
             ORDER BY table_name, column_name`,
    },
    100,
  );
  assert.deepEqual(columns, []);
  // The tables that held them are still there.
  const tables = await f.owner.list<{ table_name: string }>(
    {
      text: `SELECT table_name FROM information_schema.tables
             WHERE table_schema = 'public'
               AND table_name IN ('subscriber', 'giveaway_award', 'partner')
             ORDER BY table_name`,
    },
    10,
  );
  assert.deepEqual(
    tables.map((row) => row.table_name),
    ['giveaway_award', 'partner', 'subscriber'],
  );
  const triggers = await f.owner.list<{ name: string }>(
    {
      text: `SELECT tgname AS name FROM pg_trigger
             WHERE tgname = 'subscriber_age_admission_write_once'
             UNION ALL
             SELECT proname FROM pg_proc
             WHERE proname = 'preserve_subscriber_age_admission'`,
    },
    10,
  );
  assert.deepEqual(triggers, []);
});

test('the application line explains contact and review independently of the giveaway', () => {
  const membership = partnerMembershipLine();
  assert.equal(membership, partnersCopy.apply.membership);
  assert.equal(
    membership,
    'The founder reviews your application and replies through your chosen contact method. If you choose e-mail, confirm your address first.',
  );
  assert.doesNotMatch(membership, /waitlist|giveaway/iu);
});
