import {
  createCampaignFlagRepository,
  type CampaignFlagRepository,
} from '../db/campaign-flags.ts';
import { createPool, type DatabaseClient } from '../db/pool.ts';
import { campaignFlagKeys } from './registry.ts';

const deadlineMs = 5_000;
const limit = 100;
const reportableKey = /^[a-z][a-z0-9_]{0,30}(?:\.[a-z][a-z0-9_]{0,30})+$/u;

type StartDeadline = (expire: () => void, milliseconds: number) => () => void;

const startDeadline: StartDeadline = (expire, milliseconds) => {
  const timer = setTimeout(expire, milliseconds);
  return () => clearTimeout(timer);
};

interface ReportStore {
  repository: Pick<CampaignFlagRepository, 'listUnregistered'>;
  close(): Promise<void>;
}

function openStore(databaseUrl: string): ReportStore {
  const pool = createPool(databaseUrl, {
    statement_timeout: deadlineMs,
    query_timeout: deadlineMs,
  });
  let connection: DatabaseClient | undefined;
  let closed = false;
  return {
    repository: {
      async listUnregistered(registeredKeys, rowLimit) {
        const client = await pool.connect();
        if (closed) {
          client.release(true);
          return [];
        }
        connection = client;
        return createCampaignFlagRepository(client).listUnregistered(
          registeredKeys,
          rowLimit,
        );
      },
    },
    close() {
      closed = true;
      connection?.release(true);
      return pool.close();
    },
  };
}

export async function reportUnregisteredFlags(
  databaseUrl: string,
  {
    open = openStore,
    write = console.warn,
    startTimer = startDeadline,
  }: {
    open?: (databaseUrl: string) => ReportStore;
    write?: (line: string) => void;
    startTimer?: StartDeadline;
  } = {},
): Promise<void> {
  let stopTimer = () => {};
  let store: ReportStore | undefined;
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= Promise.resolve().then(() => store?.close()));
  try {
    const deadline = new Promise<never>((_, reject) => {
      stopTimer = startTimer(
        () => reject(new Error('Boot report expired')),
        deadlineMs,
      );
    });
    const read = async () => {
      store = open(databaseUrl);
      const rows = await store.repository.listUnregistered(
        campaignFlagKeys,
        limit,
      );
      await close();
      return rows;
    };
    const rows = await Promise.race([deadline, read()]);
    if (rows.length === 0) return;
    const keys = rows
      .map(({ key }) => key)
      .filter((key) => key.length <= 64 && reportableKey.test(key));
    const notShown = rows.length - keys.length;
    const parts = [];
    if (keys.length > 0) parts.push(keys.join(', '));
    if (notShown > 0) parts.push(`${notShown} not shown`);
    if (rows.length === limit) parts.push('list cut short');
    write(`Unregistered campaign flags: ${parts.join(' | ')}`);
  } catch {
    void close().catch(() => undefined);
    write('Could not check for unregistered campaign flags at boot.');
  } finally {
    stopTimer();
  }
}
