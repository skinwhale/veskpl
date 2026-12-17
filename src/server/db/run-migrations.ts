import { runMigrations } from './migration.ts';
import { createPool } from './pool.ts';

const databaseUrl = process.env.MIGRATION_DATABASE_URL;
const applicationRolePassword = process.env.VELSKINS_APP_DB_PASSWORD;
const release = process.argv[2] ?? 'local';

if (!databaseUrl) {
  throw new Error('MIGRATION_DATABASE_URL is required to run migrations.');
}

if (!applicationRolePassword) {
  throw new Error('VELSKINS_APP_DB_PASSWORD is required to run migrations.');
}

const database = createPool(databaseUrl);

try {
  const applied = await runMigrations(database, {
    applicationRolePassword,
    release,
  });
  process.stdout.write(`Applied migrations: ${applied.join(', ') || 'none'}\n`);
} finally {
  await database.close();
}
