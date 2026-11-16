import { describe, expect, it } from 'vitest';

import { validateEnvironment } from './environment';

const validEnvironment = {
  NODE_ENV: 'test',
  PORT: '3000',
  HOST: '127.0.0.1',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/fincore_test',
  SESSION_SECRET: 'test-session-secret-with-more-than-thirty-two-characters',
  CORS_ORIGINS: 'http://localhost:5173,https://app.example.com',
};

describe('environment configuration', () => {
  it('parses allowed origins and numeric port', () => {
    expect(validateEnvironment(validEnvironment)).toMatchObject({
      PORT: 3000,
      CORS_ORIGINS: ['http://localhost:5173', 'https://app.example.com'],
    });
  });

  it('rejects missing database and undersized session secrets', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        DATABASE_URL: undefined,
        SESSION_SECRET: 'too-short',
      }),
    ).toThrow();
  });

  it('rejects malformed or wildcard-like CORS origins', () => {
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        CORS_ORIGINS: '*',
      }),
    ).toThrow();
  });
});
