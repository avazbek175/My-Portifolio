import { afterAll, beforeEach } from 'vitest';
import { ensureDatabase, resetDb } from '../server/db';
import { seedDefaultsOn } from '../server/services/seed.service';

beforeEach(async () => {
  await resetDb();
  await ensureDatabase(seedDefaultsOn);
});

afterAll(async () => {
  await resetDb();
});
