import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { LoginDto } from '../../modules/auth/login.dto';
import { ZodValidationPipe } from './zod-validation.pipe';

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe();

  it('returns parsed login data', () => {
    const result = pipe.transform(
      { email: 'admin@example.com', password: 'a sufficiently long password' },
      { type: 'body', metatype: LoginDto },
    );

    expect(result).toEqual({
      email: 'admin@example.com',
      password: 'a sufficiently long password',
    });
  });

  it('rejects invalid credentials at the request boundary', () => {
    expect(() =>
      pipe.transform(
        { email: 'not-an-email', password: 'short' },
        { type: 'body', metatype: LoginDto },
      ),
    ).toThrow(BadRequestException);
  });
});
