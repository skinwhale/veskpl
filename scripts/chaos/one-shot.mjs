import { createPool } from '../../src/server/db/pool.ts';
import { createSubscriberRepository } from '../../src/server/db/subscriber.ts';
import { createFlagService } from '../../src/server/flags/service.ts';
import { createMemberSessionService } from '../../src/server/session/index.ts';
import { getCampaignSettings } from '../../src/server/settings/index.ts';

// Drills 2, 4 and 5 run through the maintenance container (QA gate 7,
// G7-1-I3). The one-shots prepare the Steam fixtures and flags, and flip the
// leaderboard flag for drill 6.
const action = process.argv[2];
const clock = () => new Date(process.env.CHAOS_CLOCK);
if (Number.isNaN(clock().getTime())) throw new Error('Set CHAOS_CLOCK.');
const database = createPool(process.env.DATABASE_URL);

try {
  let result;
  switch (action) {
    case 'email-step-on':
      await createFlagService(database).set(
        'signup.enabled',
        true,
        'chaos-drill-operator',
      );
      result = { enabled: true };
      break;
    case 'member-session': {
      const steamId64 = process.argv[3];
      const subscribers = createSubscriberRepository(database);
      await subscribers.createSteamMember(steamId64, null, clock());
      const member = await subscribers.findSteamMember(steamId64);
      if (member?.status !== 'signed_in')
        throw new Error('The drill needs a new signed-in member.');
      const sessions = createMemberSessionService(
        database,
        getCampaignSettings().session,
        clock,
      );
      const { token } = await sessions.create(steamId64);
      const session = await sessions.resolve(token, false);
      if (session === null)
        throw new Error('The drill session did not resolve.');
      result = { id: member.id, token, csrf: session.csrf };
      break;
    }
    case 'flag':
      await createFlagService(database).set(
        'leaderboard.public',
        process.argv[3] === 'on',
        'chaos-drill-operator',
      );
      // Host and local Compose containers share the kernel's monotonic clock.
      result = {
        enabled: process.argv[3] === 'on',
        changedAtMs: Number(process.hrtime.bigint()) / 1_000_000,
      };
      break;
    default:
      throw new Error(`Unknown chaos one-shot action: ${action}`);
  }
  process.stdout.write(`${JSON.stringify(result)}\n`);
} finally {
  await database.close();
}
