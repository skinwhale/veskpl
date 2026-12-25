// E7-04: queues the launch announcement. The founder decides when to run it;
// it refuses while email.launch_announcement or email.broadcast is off or
// site.marketplaceUrl is empty. Dispatch sends the queued rows.
import { createAuditService } from '../src/server/audit/service.ts';
import { getConfig } from '../src/server/config.ts';
import { createPool } from '../src/server/db/pool.ts';
import { createEmailQueue } from '../src/server/email/queue.ts';
import { createLaunchAnnouncementSend } from '../src/server/email/launch-announcement.ts';
import { createFlagService } from '../src/server/flags/service.ts';
import { getCampaignSettings } from '../src/server/settings/index.ts';

const actor = process.argv
  .find((arg) => arg.startsWith('--actor='))
  ?.slice('--actor='.length);
if (!actor?.trim()) throw new Error('A non-empty --actor is required.');
const config = getConfig();
const database = createPool(config.databaseUrl);
try {
  const clock = () => new Date();
  const result = await createLaunchAnnouncementSend({
    database,
    flags: createFlagService(database),
    email: createEmailQueue(database, clock),
    clock,
    tokenSecret: config.emailTokenSecret,
    marketplaceUrl: () => getCampaignSettings().site.marketplaceUrl,
  }).run();
  if (result.refused !== null)
    throw new Error(`Launch announcement refused: ${result.refused}.`);
  const { scanned, queued } = result;
  await createAuditService(database).record({
    action: 'email.launch_announcement_queued',
    actor,
    subjectType: 'email',
    subjectId: null,
    detail: { scanned, queued },
  });
  process.stdout.write(`${JSON.stringify({ scanned, queued })}\n`);
} finally {
  await database.close();
}
