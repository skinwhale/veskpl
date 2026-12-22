import { createSteamOpenIdOutageRepository } from '../db/steam-openid-outage.ts';
import type { DatabaseConnection } from '../db/pool.ts';
import type {
  AlertSeverity,
  AlertTransport,
} from '../verification-rate/p1-webhook.ts';
import { steamOutageEscalationMs } from './constants.ts';

export function createSteamOpenIdOutage(
  database: DatabaseConnection,
  alerts: AlertTransport,
) {
  const outages = createSteamOpenIdOutageRepository(database);
  async function send(
    severity: AlertSeverity,
    at: Date,
    release: (at: Date) => Promise<void>,
  ) {
    try {
      await alerts.send({
        severity,
        event: 'steam_openid_unavailable',
        occurredAt: at,
        detail: {},
      });
    } catch {
      await release(at);
      process.stderr.write(
        JSON.stringify({ event: 'steam_openid_alert_failed', severity }) + '\n',
      );
    }
  }

  return {
    async fail(at: Date) {
      await outages.fail(at);
      const escalation = new Date(at.getTime() - steamOutageEscalationMs);
      const p2 = await outages.claimP2(at);
      const p1 = await outages.claimP1(at, escalation);
      await Promise.all([
        p2 ? send('P2', at, outages.releaseP2) : undefined,
        p1 ? send('P1', at, outages.releaseP1) : undefined,
      ]);
    },
    recover: outages.recover,
  };
}
