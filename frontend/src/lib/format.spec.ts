import { describe, expect, it } from 'vitest';

import { passwordProblems } from '@/account/password-form';
import { csvNumber, formatDate, parseMoneyInput, toneOf } from './format';

describe('format helpers', () => {
  it('parses Brazilian and dotted money input', () => {
    expect(parseMoneyInput('1.234,56')).toBe('1234.56');
    expect(parseMoneyInput('1234,5')).toBe('1234.50');
    expect(parseMoneyInput('1234.56')).toBe('1234.56');
    expect(parseMoneyInput('-10')).toBe('-10.00');
    expect(parseMoneyInput('12,345')).toBe('12345.00');
    expect(parseMoneyInput('abc')).toBeNull();
    expect(parseMoneyInput('')).toBeNull();
  });

  it('formats dates and CSV numbers without timezone shifts', () => {
    expect(formatDate('2026-01-01')).toBe('01/01/2026');
    expect(formatDate(null)).toBe('—');
    expect(csvNumber('1234.56')).toBe('1234,56');
  });

  it('derives tone from sign', () => {
    expect(toneOf('10')).toBe('positive');
    expect(toneOf('-0.01')).toBe('negative');
    expect(toneOf('0')).toBe('');
  });
});

describe('password form validation', () => {
  it('mirrors the server policy', () => {
    expect(passwordProblems('curta', 'curta')).toMatch(/12 caracteres/);
    expect(passwordProblems('aaaaaaaaaaaaaa', 'aaaaaaaaaaaaaa')).toMatch(/repetitiva/);
    expect(passwordProblems('frase-longa-segura', 'outra-frase-longa')).toMatch(/confirmação/);
    expect(passwordProblems('frase-longa-segura', 'frase-longa-segura')).toBeNull();
  });
});
