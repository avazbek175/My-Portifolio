import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { getDb, withBootstrapRetry } from '../server/db';
import { seedDefaults, seedDefaultsOn } from '../server/services/seed.service';

describe('database bootstrap', () => {
  it('does not duplicate seeded content when run more than once', async () => {
    const db = await getDb();
    await seedDefaultsOn(db);
    await seedDefaults(db);

    const rows = await db.query<{ count: string }>(
      "select count(*)::text as count from nav_links where label = 'Home'",
    );
    expect(Number(rows[0]?.count)).toBe(1);
  });

  it('preserves administrator-created content', async () => {
    const db = await getDb();
    const id = randomUUID();
    await db.query(
      `insert into nav_links (id, label, href, location, external, sort_order, visible)
       values ($1, 'Custom', '/custom', 'header', false, 99, true)`,
      [id],
    );

    await seedDefaultsOn(db);

    const rows = await db.query<{ count: string }>(
      "select count(*)::text as count from nav_links where id = $1",
      [id],
    );
    expect(Number(rows[0]?.count)).toBe(1);
  });

  it('retries transient bootstrap failures', async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('temporary'))
      .mockResolvedValueOnce('ready');

    await expect(withBootstrapRetry(operation, [0, 0])).resolves.toBe('ready');
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it('stops after the configured attempts', async () => {
    const operation = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('down'));
    await expect(withBootstrapRetry(operation, [0, 0])).rejects.toThrow('down');
    expect(operation).toHaveBeenCalledTimes(2);
  });
});
