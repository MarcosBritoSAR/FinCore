import { randomInt } from 'node:crypto';
import { z } from 'zod';

export const BCRYPT_COST = 12;

export const passwordSchema = z
  .string()
  .min(12, 'A senha deve conter pelo menos 12 caracteres.')
  .max(72, 'A senha deve conter no máximo 72 caracteres.')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'A senha excede o limite seguro.')
  .refine((value) => new Set(value).size >= 5, 'A senha é muito repetitiva.');

/** Readable temporary password (no ambiguous characters), shown once to the administrator. */
export function generateTemporaryPassword(length = 16): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let output = '';
  for (let index = 0; index < length; index += 1) {
    output += alphabet[randomInt(alphabet.length)];
  }
  return output;
}
