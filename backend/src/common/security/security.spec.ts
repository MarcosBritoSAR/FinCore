import { describe, expect, it } from 'vitest';

import { generateTemporaryPassword, passwordSchema } from './password-policy';
import { openSecret, sealSecret } from './secret-box';
import { base32Decode, base32Encode, generateHotp, generateTotp, generateTotpSecret, totpUri, verifyTotp } from './totp';

// RFC 4226 / RFC 6238 reference secret "12345678901234567890".
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP', () => {
  it('matches the RFC 4226 HOTP test vectors', () => {
    expect([0, 1, 2, 3, 9].map((counter) => generateHotp(RFC_SECRET, counter))).toEqual([
      '755224', '287082', '359152', '969429', '520489',
    ]);
  });

  it('matches RFC 6238 SHA-1 vectors (last 6 digits)', () => {
    expect(generateTotp(RFC_SECRET, 59_000)).toBe('287082');
    expect(generateTotp(RFC_SECRET, 1_111_111_109_000)).toBe('081804');
    expect(generateTotp(RFC_SECRET, 20_000_000_000_000)).toBe('353130');
  });

  it('accepts one step of drift and rejects older codes or garbage', () => {
    const now = 1_700_000_000_000;
    const secret = generateTotpSecret();
    expect(verifyTotp(secret, generateTotp(secret, now - 30_000), now)).toBe(true);
    expect(verifyTotp(secret, generateTotp(secret, now + 30_000), now)).toBe(true);
    expect(verifyTotp(secret, generateTotp(secret, now - 90_000), now)).toBe(false);
    expect(verifyTotp(secret, '12345', now)).toBe(false);
    expect(verifyTotp(secret, 'abcdef', now)).toBe(false);
  });

  it('round-trips base32 and builds an otpauth URI', () => {
    const bytes = Buffer.from([0, 1, 2, 250, 255]);
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
    expect(generateTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
    expect(totpUri('ABC', 'ana@example.com')).toBe(
      'otpauth://totp/FinCore%20ERP%3Aana%40example.com?secret=ABC&issuer=FinCore+ERP&algorithm=SHA1&digits=6&period=30',
    );
  });
});

describe('secret box', () => {
  const master = 'a-master-secret-with-more-than-32-characters';

  it('encrypts with a random IV and decrypts back', () => {
    const first = sealSecret('JBSWY3DPEHPK3PXP', master);
    const second = sealSecret('JBSWY3DPEHPK3PXP', master);
    expect(first).not.toBe(second);
    expect(first).not.toContain('JBSWY3DPEHPK3PXP');
    expect(openSecret(first, master)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('fails with the wrong key or tampered data', () => {
    const sealed = sealSecret('secret', master);
    expect(() => openSecret(sealed, `${master}-other`)).toThrow();
    const parts = sealed.split(':');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => openSecret(parts.join(':'), master)).toThrow();
  });
});

describe('password policy', () => {
  it('requires length and variety', () => {
    expect(passwordSchema.safeParse('short').success).toBe(false);
    expect(passwordSchema.safeParse('aaaaaaaaaaaaaaaa').success).toBe(false);
    expect(passwordSchema.safeParse('cavalo-bateria-grampo').success).toBe(true);
  });

  it('generates temporary passwords that satisfy the policy', () => {
    const password = generateTemporaryPassword();
    expect(password).toHaveLength(16);
    expect(passwordSchema.safeParse(password).success).toBe(true);
  });
});
