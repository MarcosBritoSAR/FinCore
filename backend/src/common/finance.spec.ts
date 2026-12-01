import { afterEach, describe, expect, it } from 'vitest';

import { addDays, todayIso } from './finance';

describe('business dates', () => {
  const original = process.env.APP_TIMEZONE;
  afterEach(() => {
    process.env.APP_TIMEZONE = original;
  });

  it('uses the business timezone, not UTC, for "today"', () => {
    // 02:30 UTC on Dec 1st is still Nov 30th in São Paulo (UTC-3).
    const instant = new Date('2026-12-01T02:30:00Z');
    process.env.APP_TIMEZONE = 'America/Sao_Paulo';
    expect(todayIso(instant)).toBe('2026-11-30');
    process.env.APP_TIMEZONE = 'UTC';
    expect(todayIso(instant)).toBe('2026-12-01');
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
  });
});
