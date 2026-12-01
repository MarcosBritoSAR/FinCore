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

  it('applies production guards for secrets, CORS and timezone', () => {
    const production = { ...validEnvironment, NODE_ENV: 'production', SESSION_SECRET: 'a'.repeat(16) + 'b'.repeat(16) + '0123456789', CORS_ORIGINS: 'https://erp.example.com' };
    expect(validateEnvironment(production)).toMatchObject({ NODE_ENV: 'production', APP_TIMEZONE: 'America/Sao_Paulo', TRUST_PROXY: 0 });
    expect(() => validateEnvironment({ ...production, SESSION_SECRET: 'replace-this-with-at-least-32-random-characters' })).toThrow(/SESSION_SECRET/);
    expect(() => validateEnvironment({ ...production, CORS_ORIGINS: 'http://erp.example.com' })).toThrow(/HTTPS/);
    expect(() => validateEnvironment({ ...validEnvironment, APP_TIMEZONE: 'Mars/Olympus' })).toThrow();
  });
});
