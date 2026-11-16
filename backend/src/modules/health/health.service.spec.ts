import { describe, expect, it, vi } from 'vitest';

import { HealthService } from './health.service';

describe('HealthService', () => {
  it('reports healthy only after the database query succeeds', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const service = new HealthService(prisma as never);

    await expect(service.check()).resolves.toMatchObject({
      status: 'ok',
      database: 'ok',
    });
    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
  });

  it('propagates database failures instead of returning a success-shaped response', async () => {
    const databaseError = new Error('Database is unavailable.');
    const prisma = { $queryRaw: vi.fn().mockRejectedValue(databaseError) };
    const service = new HealthService(prisma as never);

    await expect(service.check()).rejects.toBe(databaseError);
  });
});
