import { Pool, type PoolConfig } from 'pg';

// The one way a test opens a raw pg Pool (G3-3-B1). pg-pool's end() resolves
// before its clients' sockets close, and an idle client keeps its error
// listener while it closes. A teardown that then terminates the database's
// backends (pg_terminate_backend, DROP DATABASE … WITH (FORCE)) can deliver
// FATAL 57P01 to that client; pg-pool re-emits it as 'error' on the pool, and
// a pool with no listener turns it into an uncaught exception that fails the
// file. Query errors still reject their own promises, so the listener hides
// nothing a test asserts on. test/test-pool.test.mjs fails on any raw Pool
// opened in test/ any other way, and on any Pool in scripts/ opened other
// than through this or createPool (src/server/db/pool.ts) (G3-3-I1).
export function testPool(config: PoolConfig): Pool {
  const pool = new Pool(config);
  pool.on('error', () => undefined);
  return pool;
}
