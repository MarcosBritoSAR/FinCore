import { Inject, Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';

import { PrismaService } from '../../prisma/prisma.service';

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
export const SESSION_RETENTION_DAYS = 30;

/**
 * Purges sessions that expired or were revoked more than SESSION_RETENTION_DAYS ago.
 * Login/logout history remains in AuditLog. Safe to run on several instances (idempotent delete).
 */
@Injectable()
export class SessionCleanupService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(SessionCleanupService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.purge(), CLEANUP_INTERVAL_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async purge(now = new Date()): Promise<number> {
    const threshold = new Date(now.getTime() - SESSION_RETENTION_DAYS * 86_400_000);
    try {
      const result = await this.prisma.session.deleteMany({
        where: { OR: [{ expiresAt: { lt: threshold } }, { revokedAt: { lt: threshold } }] },
      });
      if (result.count) this.logger.log(`Removed ${result.count} stale sessions.`);
      return result.count;
    } catch (error) {
      this.logger.error(`Session cleanup failed: ${error instanceof Error ? error.message : 'unknown error'}`);
      return 0;
    }
  }
}
