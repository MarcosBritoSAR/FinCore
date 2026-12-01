import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import Decimal from 'decimal.js';
import { z } from 'zod';

/** Monetary string with up to 2 decimals, as transported by the API. */
export const moneySchema = z
  .string()
  .trim()
  .regex(/^-?(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/, 'Informe um valor monetário válido.');

export const positiveMoneySchema = moneySchema.refine(
  (value) => new Decimal(value).gt(0),
  'O valor deve ser maior que zero.',
);

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(120)
  .regex(/^[A-Za-z0-9._:-]+$/, 'Chave de idempotência inválida.');

export function asDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function addDays(value: string, days: number): string {
  const date = asDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return dateOnly(date);
}

/** Business timezone used for "today" (due dates, reversals, month boundaries). */
export function businessTimezone(): string {
  return process.env.APP_TIMEZONE || 'America/Sao_Paulo';
}

/** Calendar date in the business timezone; avoids UTC rollover after 21:00 in Brazil. */
export function todayIso(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: businessTimezone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function toDecimal(value: { toString(): string } | null | undefined): Decimal {
  return new Decimal(value?.toString() ?? '0');
}

export function formatAmount(value: Decimal.Value): string {
  return new Decimal(value).toFixed(2);
}

export function isPrismaError(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

/** Maps Prisma unique/serialization failures to API conflicts and rethrows HTTP errors untouched. */
export function rethrowFinancialConflict(error: unknown, duplicateMessage: string): never {
  if (
    error instanceof ConflictException ||
    error instanceof BadRequestException ||
    error instanceof NotFoundException
  ) {
    throw error;
  }
  if (isPrismaError(error, 'P2002')) {
    throw new ConflictException({ code: 'DUPLICATE_FINANCIAL_OPERATION', message: duplicateMessage });
  }
  if (isPrismaError(error, 'P2034')) {
    throw new ConflictException({
      code: 'CONCURRENT_FINANCIAL_OPERATION',
      message: 'Outra operação alterou estes dados simultaneamente. Atualize e tente novamente.',
    });
  }
  throw error;
}
