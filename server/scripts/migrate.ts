/**
 * CLI: apply migrations and seed default content.
 *
 * Usage: npm run db:migrate
 */

import { ensureDatabase, resetDb } from '../db';
import { seedDefaultsOn } from '../services/seed.service';

const run = async () => {
  await ensureDatabase(seedDefaultsOn);
  console.log('Database is up to date.');
};

run()
  .then(async () => {
    await resetDb();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error(`[db:migrate] ${error instanceof Error ? error.message : error}`);
    try {
      await resetDb();
    } catch {
      // ignore
    }
    process.exit(1);
  });
