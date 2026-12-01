import { resolveTestDatabaseUrl } from './database-url';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = resolveTestDatabaseUrl();
process.env.SESSION_SECRET ??= 'integration-session-secret-with-more-than-32-characters';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.FINCORE_DISABLE_THROTTLE = '1';
