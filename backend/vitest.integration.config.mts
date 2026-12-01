import { defineConfig } from 'vitest/config';

/**
 * Integration tests run the real Nest application against a real PostgreSQL 16 database.
 * The target database is TEST_DATABASE_URL (or DATABASE_URL with the database renamed to "<name>_test").
 * The database is wiped and migrated from scratch before the run; its name must end with "_test".
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/integration/**/*.int-spec.ts'],
    globalSetup: ['./test/integration/global-setup.ts'],
    setupFiles: ['./test/integration/setup-env.ts'],
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
