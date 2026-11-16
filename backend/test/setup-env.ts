process.env.NODE_ENV ??= 'test';
process.env.DATABASE_URL ??= 'postgresql://test:test@localhost:5432/fincore_test';
process.env.SESSION_SECRET ??= 'test-session-secret-with-more-than-thirty-two-characters';
process.env.CORS_ORIGINS ??= 'http://localhost:5173';
